-- apura. 1.31 — NFS-e automática: o escritório liga por empresa e o servidor emite quando o cliente pede.
-- Rode uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.
--
-- Como fica seguro:
--  * só o servidor (função apura-nfse, no Netlify) sabe o segredo da emissão automática; o banco guarda só o hash dele
--    (apura_priv 'nfse_auto'), cadastrado pelo administrador do apura. uma única vez;
--  * o cliente só consegue "travar" o próprio pedido (apura_cli_nfse_auto_iniciar) e só se a empresa estiver no automático;
--  * certificado, numeração e o resultado da emissão só saem/entram com o segredo, e só para pedido travado.

-- segredo do servidor: o administrador cadastra o hash (a função apura-nfse calcula e manda)
create or replace function public.apura_nfse_auto_registrar(p_hash text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.apura_is_admin(), false) then raise exception 'Somente o administrador'; end if;
  if coalesce(p_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'Hash inválido'; end if;
  insert into public.apura_priv (chave, valor) values ('nfse_auto', p_hash) on conflict (chave) do update set valor = excluded.valor;
end $$;

create or replace function public.apura_nfse_auto_pronto() returns boolean
language sql stable security definer set search_path = public as $$ select exists (select 1 from public.apura_priv where chave = 'nfse_auto'); $$;

create or replace function public.apura_nfse_auto_seg_ok(p_seg text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(length(p_seg), 0) >= 32 and exists (select 1 from public.apura_priv where chave = 'nfse_auto' and valor = encode(sha256(convert_to(p_seg, 'UTF8')), 'hex'));
$$;

-- 1) o cliente acabou de pedir: confere tudo e trava o pedido (chamado pelo servidor com o login do cliente)
create or replace function public.apura_cli_nfse_auto_iniciar(p_item uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens; v_auto boolean;
begin
  select * into r from public.cliente_itens where id = p_item for update;
  if r.id is null or r.tipo <> 'nota' or not coalesce(r.do_cliente, false) or public.apura_cli_acesso(r.empresa_id) is null then raise exception 'Pedido não encontrado'; end if;
  select coalesce((e.perfil_fiscal->'nfse'->>'auto')::boolean, false) into v_auto from public.empresas e where e.id = r.empresa_id;
  if not v_auto then raise exception 'Emissão automática desligada para esta empresa'; end if;
  if r.status <> 'aberto' or coalesce(r.dados->>'v', '') <> '2' or r.dados->'nf'->>'chave' is not null or r.dados->>'acao' is not null then raise exception 'Este pedido não pode ser emitido automaticamente'; end if;
  if r.criado_em < now() - interval '30 minutes' then raise exception 'Pedido antigo: o escritório vai conferir'; end if;
  if r.dados->'auto' is not null then raise exception 'Este pedido já passou pela emissão automática'; end if;
  update public.cliente_itens set dados = jsonb_set(dados, '{auto}', jsonb_build_object('estado', 'emitindo', 'ini', now())) where id = p_item;
  return jsonb_build_object('ok', true, 'empresa', r.empresa_id, 'escritorio', r.escritorio_id);
end $$;

-- 2) o servidor carrega certificado, empresa e pedido (só com o segredo e só pedido travado há pouco)
create or replace function public.apura_nfse_auto_carregar(p_item uuid, p_seg text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens; v_dado text;
begin
  if not public.apura_nfse_auto_seg_ok(p_seg) then raise exception 'Segredo inválido'; end if;
  select * into r from public.cliente_itens where id = p_item;
  if r.id is null or r.dados->'auto'->>'estado' is distinct from 'emitindo' or (r.dados->'auto'->>'ini')::timestamptz < now() - interval '5 minutes' then raise exception 'Pedido fora da emissão automática'; end if;
  select c.dado into v_dado from public.apura_cert_de(r.empresa_id) c limit 1;
  return jsonb_build_object('dado', v_dado,
    'emp', (select jsonb_build_object('id', e.id, 'cnpj', e.cnpj, 'razao', e.razao, 'uf', e.uf, 'regime', e.regime, 'perfil_fiscal', e.perfil_fiscal) from public.empresas e where e.id = r.empresa_id),
    'item', jsonb_build_object('id', r.id, 'tipo', r.tipo, 'titulo', r.titulo, 'dados', r.dados, 'escritorio_id', r.escritorio_id, 'empresa_id', r.empresa_id));
end $$;

-- 3) número da DPS
create or replace function public.apura_nfse_auto_proximo(p_item uuid, p_seg text, p_serie text, p_amb int) returns bigint
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens; n bigint;
begin
  if not public.apura_nfse_auto_seg_ok(p_seg) then raise exception 'Segredo inválido'; end if;
  select * into r from public.cliente_itens where id = p_item;
  if r.id is null or r.dados->'auto'->>'estado' is distinct from 'emitindo' then raise exception 'Pedido fora da emissão automática'; end if;
  if p_serie !~ '^[0-9]{1,5}$' or p_amb not in (1, 2) then raise exception 'Série ou ambiente inválido'; end if;
  insert into public.nfse_numeracao (empresa_id, serie, amb, ultimo) values (r.empresa_id, p_serie, p_amb, 1)
  on conflict (empresa_id, serie, amb) do update set ultimo = public.nfse_numeracao.ultimo + 1
  returning ultimo into n;
  return n;
end $$;

-- 4) resultado: emitida (pedido concluído) ou recusada (o pedido volta para o escritório autorizar)
create or replace function public.apura_nfse_auto_concluir(p_item uuid, p_seg text, p_res jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens; v_xml text := coalesce(p_res->'xml'->>'a', '');
begin
  if not public.apura_nfse_auto_seg_ok(p_seg) then raise exception 'Segredo inválido'; end if;
  select * into r from public.cliente_itens where id = p_item for update;
  if r.id is null or r.dados->'auto'->>'estado' is distinct from 'emitindo' then raise exception 'Pedido fora da emissão automática'; end if;
  if coalesce((p_res->>'ok')::boolean, false) then
    if v_xml <> '' and v_xml not like r.escritorio_id::text || '/' || r.empresa_id::text || '/%' then raise exception 'Arquivo inválido'; end if;
    update public.cliente_itens set status = 'concluido', respondido_em = now(), novidade_em = now(),
      dados = dados || jsonb_build_object('nf', p_res->'nf', 'teste', (p_res->'nf'->>'amb') = '2', 'ultimaRecusa', null,
        'autorizado', jsonb_build_object('quem', 'Emissão automática', 'quando', now(), 'auto', true),
        'auto', jsonb_build_object('estado', 'emitida', 'ini', r.dados->'auto'->'ini', 'fim', now()))
        || case when v_xml <> '' then jsonb_build_object('xml', p_res->'xml') else '{}'::jsonb end
    where id = p_item;
  else
    update public.cliente_itens set novidade_em = now(),
      dados = dados || jsonb_build_object('ultimaRecusa', jsonb_build_object('motivo', left(coalesce(p_res->>'motivo', 'sem motivo'), 600), 'quando', now(), 'amb', p_res->'amb', 'auto', true),
        'auto', jsonb_build_object('estado', 'erro', 'motivo', left(coalesce(p_res->>'motivo', ''), 600), 'ini', r.dados->'auto'->'ini', 'fim', now()))
    where id = p_item;
  end if;
end $$;

revoke all on function public.apura_nfse_auto_registrar(text), public.apura_nfse_auto_pronto(), public.apura_nfse_auto_seg_ok(text),
  public.apura_cli_nfse_auto_iniciar(uuid), public.apura_nfse_auto_carregar(uuid, text), public.apura_nfse_auto_proximo(uuid, text, text, int),
  public.apura_nfse_auto_concluir(uuid, text, jsonb) from public, anon;
revoke all on function public.apura_nfse_auto_seg_ok(text) from authenticated;
grant execute on function public.apura_nfse_auto_registrar(text), public.apura_nfse_auto_pronto(), public.apura_cli_nfse_auto_iniciar(uuid),
  public.apura_nfse_auto_carregar(uuid, text), public.apura_nfse_auto_proximo(uuid, text, text, int), public.apura_nfse_auto_concluir(uuid, text, jsonb) to authenticated;
