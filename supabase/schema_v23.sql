-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v23 (versão 1.25.0)
-- Área do Cliente (etapa 3): pedidos do cliente (pedido, emissão de nota,
-- certidão), agenda de guias previstas, avisos para o escritório
-- (pagas, respostas e pedidos novos) e convite do cliente pelo apura.
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v22.sql.
-- =====================================================================

-- tipos novos (pedido, nota, certidão) e a situação "em andamento"
alter table public.cliente_itens drop constraint if exists cliente_itens_tipo_check;
alter table public.cliente_itens add constraint cliente_itens_tipo_check
  check (tipo in ('guia', 'honorario', 'comunicado', 'solicitacao', 'recebido', 'arquivo', 'parcelamento', 'pedido', 'nota', 'certidao'));
alter table public.cliente_itens drop constraint if exists cliente_itens_status_check;
alter table public.cliente_itens add constraint cliente_itens_status_check
  check (status in ('aberto', 'andamento', 'pago', 'respondido', 'concluido'));
alter table public.cliente_itens add column if not exists do_cliente boolean not null default false;   -- o cliente que abriu (pedido, nota, certidão)
alter table public.cliente_itens add column if not exists novidade_em timestamptz;                      -- última ação do cliente (pagou, respondeu, pediu)
alter table public.cliente_itens add column if not exists esc_visto_em timestamptz;                     -- quando a equipe viu essa novidade
create index if not exists cliente_itens_novid on public.cliente_itens (escritorio_id, novidade_em);

-- guias previstas de cada empresa: o cliente vê "aguardando envio" até a guia chegar
create table if not exists public.cliente_agenda (
  id            uuid primary key default gen_random_uuid(),
  escritorio_id uuid not null references public.escritorios(id) on delete cascade,
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  chave         text not null check (chave ~ '^[A-Z0-9-]{2,20}$'),
  titulo        text not null check (length(trim(titulo)) between 1 and 80),
  dia           int not null check (dia between 1 and 31),
  criado_em     timestamptz not null default now(),
  unique (empresa_id, chave)
);
alter table public.cliente_agenda enable row level security;
revoke all on public.cliente_agenda from anon, authenticated;

-- ------------------------------------------------------------------ escritório
-- lista de um tipo (agora com quem abriu e as novidades)
create or replace function public.apura_cli_itens(esc uuid, p_tipo text, p_comp text default null) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return coalesce((select json_agg(x order by x.ordem desc) from (
    select i.id, i.tipo, i.titulo, i.texto, i.comp, i.venc, i.valor, i.dados, i.arquivo, i.arquivo_nome, i.destino, i.status,
           i.resposta_arquivo, i.resposta_nome, i.resposta_texto, i.respondido_em, i.pago_em, i.criado_em, i.empresa_id,
           i.do_cliente, i.novidade_em, i.esc_visto_em,
           (i.novidade_em is not null and (i.esc_visto_em is null or i.esc_visto_em < i.novidade_em)) as novo,
           e.razao, e.estabelecimento, e.cnpj,
           (select min(v.visto_em) from public.cliente_vistos v where v.item_id = i.id) as visto_em,
           (select count(*) from public.cliente_vistos v where v.item_id = i.id) as vistos,
           coalesce(case when i.do_cliente then i.criado_em end, i.venc::timestamptz, i.criado_em) as ordem
      from public.cliente_itens i left join public.empresas e on e.id = i.empresa_id
     where i.escritorio_id = esc and i.tipo = p_tipo and (p_comp is null or i.comp = p_comp)) x), '[]'::json);
end $$;

-- tudo de uma empresa (página do cliente)
create or replace function public.apura_cli_itens_emp(emp uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare esc uuid := public.apura_cli_equipe(emp);
begin
  if esc is null then raise exception 'Sem acesso a esta empresa'; end if;
  return coalesce((select json_agg(x order by x.ordem desc) from (
    select i.id, i.tipo, i.titulo, i.texto, i.comp, i.venc, i.valor, i.dados, i.arquivo, i.arquivo_nome, i.status,
           i.resposta_arquivo, i.resposta_nome, i.resposta_texto, i.respondido_em, i.pago_em, i.criado_em, i.empresa_id,
           i.do_cliente, i.novidade_em, (i.novidade_em is not null and (i.esc_visto_em is null or i.esc_visto_em < i.novidade_em)) as novo,
           (select min(v.visto_em) from public.cliente_vistos v where v.item_id = i.id) as visto_em,
           (select count(*) from public.cliente_vistos v where v.item_id = i.id) as vistos,
           coalesce(i.venc::timestamptz, i.criado_em) as ordem
      from public.cliente_itens i where i.empresa_id = emp and i.escritorio_id = esc) x), '[]'::json);
end $$;

-- salvar (novo ou alterar). Mudou a situação de algo do cliente: volta como "novo" no app dele
create or replace function public.apura_cli_item_salvar(esc uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare t text := p->>'tipo'; emp uuid := public.apura_uuid_ou_nulo(p->>'empresa_id'); aid uuid := public.apura_uuid_ou_nulo(p->>'id'); d uuid[]; x uuid; novo uuid; st_ant text;
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  if t = 'comunicado' then
    emp := null;
    d := case when jsonb_typeof(p->'destino') = 'array' and jsonb_array_length(p->'destino') > 0 then array(select public.apura_uuid_ou_nulo(v) from jsonb_array_elements_text(p->'destino') v) end;
    if d is not null then foreach x in array d loop
      if x is null or not exists (select 1 from public.cliente_acessos where id = x and escritorio_id = esc) then raise exception 'Um dos clientes escolhidos não é deste escritório'; end if;
    end loop; end if;
  elsif emp is null or public.apura_empresa_no_escritorio(emp) is distinct from esc then raise exception 'Escolha uma empresa deste escritório';
  end if;
  if coalesce(p->>'arquivo', '') <> '' and split_part(p->>'arquivo', '/', 1) <> esc::text then raise exception 'Arquivo inválido'; end if;
  if length(coalesce(p->>'dados', '')) > 60000 then raise exception 'Dados grandes demais'; end if;
  if aid is null then
    insert into public.cliente_itens (escritorio_id, empresa_id, tipo, titulo, texto, comp, venc, valor, dados, arquivo, arquivo_nome, destino, status)
    values (esc, emp, t, trim(p->>'titulo'), coalesce(p->>'texto', ''), coalesce(p->>'comp', ''), nullif(p->>'venc', '')::date, nullif(p->>'valor', '')::numeric,
            coalesce(p->'dados', '{}'::jsonb), coalesce(p->>'arquivo', ''), coalesce(p->>'arquivo_nome', ''), d,
            case when p->>'status' in ('aberto', 'concluido') then p->>'status' else 'aberto' end)
    returning id into novo;
    return novo;
  end if;
  select status into st_ant from public.cliente_itens where id = aid and escritorio_id = esc and tipo = t;
  if not found then raise exception 'Item não encontrado'; end if;
  update public.cliente_itens set empresa_id = emp, titulo = trim(p->>'titulo'), texto = coalesce(p->>'texto', ''), comp = coalesce(p->>'comp', ''),
         venc = nullif(p->>'venc', '')::date, valor = nullif(p->>'valor', '')::numeric, dados = coalesce(p->'dados', '{}'::jsonb),
         arquivo = coalesce(p->>'arquivo', ''), arquivo_nome = coalesce(p->>'arquivo_nome', ''), destino = d,
         status = case when p ? 'status' and p->>'status' in ('aberto', 'andamento', 'pago', 'respondido', 'concluido') then p->>'status' else status end,
         pago_em = case when p->>'status' = 'pago' then coalesce(pago_em, now()) when p->>'status' = 'aberto' then null else pago_em end,
         esc_visto_em = now()
   where id = aid and escritorio_id = esc and tipo = t;
  if p ? 'status' and p->>'status' is distinct from st_ant and t in ('pedido', 'nota', 'certidao', 'solicitacao') then
    delete from public.cliente_vistos where item_id = aid;   -- o cliente vê de novo como "novo"
  end if;
  return aid;
end $$;

-- a equipe abriu a lista: as novidades desses tipos deixam de contar
create or replace function public.apura_cli_esc_ver(esc uuid, p_tipos text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  update public.cliente_itens set esc_visto_em = now()
   where escritorio_id = esc and tipo = any(p_tipos) and novidade_em is not null and (esc_visto_em is null or esc_visto_em < novidade_em);
end $$;

-- avisos do escritório (menu e tela inicial)
create or replace function public.apura_cli_resumo(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return json_build_object(
    'nao_vistas', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo in ('guia', 'honorario') and i.status = 'aberto' and not exists (select 1 from public.cliente_vistos v where v.item_id = i.id)),
    'vencendo', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo in ('guia', 'honorario') and i.status = 'aberto' and i.venc between current_date and current_date + 3),
    'vencidas', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo in ('guia', 'honorario') and i.status = 'aberto' and i.venc < current_date),
    'solicitacoes', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo = 'solicitacao' and i.status = 'aberto'),
    'respondidas', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo = 'solicitacao' and i.status = 'respondido'),
    'mensagens', (select count(*) from public.cliente_msgs m where m.escritorio_id = esc and m.do_cliente and m.lido_em is null),
    'novas', coalesce((select json_object_agg(t, n) from (select i.tipo as t, count(*) as n from public.cliente_itens i
        where i.escritorio_id = esc and i.novidade_em is not null and (i.esc_visto_em is null or i.esc_visto_em < i.novidade_em) group by i.tipo) q), '{}'::json),
    'pedidos', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.do_cliente and i.status in ('aberto', 'andamento')));
end $$;

-- agenda de guias previstas
create or replace function public.apura_cli_agenda(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return coalesce((select json_agg(json_build_object('id', a.id, 'empresa_id', a.empresa_id, 'chave', a.chave, 'titulo', a.titulo, 'dia', a.dia) order by a.dia, a.titulo)
    from public.cliente_agenda a where a.escritorio_id = esc), '[]'::json);
end $$;
create or replace function public.apura_cli_agenda_salvar(esc uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare emp uuid := public.apura_uuid_ou_nulo(p->>'empresa_id'); novo uuid;
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  if emp is null or public.apura_empresa_no_escritorio(emp) is distinct from esc then raise exception 'Escolha uma empresa deste escritório'; end if;
  insert into public.cliente_agenda (escritorio_id, empresa_id, chave, titulo, dia)
  values (esc, emp, upper(p->>'chave'), trim(p->>'titulo'), (p->>'dia')::int)
  on conflict (empresa_id, chave) do update set titulo = excluded.titulo, dia = excluded.dia
  returning id into novo;
  return novo;
end $$;
create or replace function public.apura_cli_agenda_excluir(aid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare esc uuid;
begin
  select escritorio_id into esc from public.cliente_agenda where id = aid;
  if esc is null or not public.apura_no_escritorio(esc) then raise exception 'Sem permissão'; end if;
  delete from public.cliente_agenda where id = aid;
end $$;

-- ------------------------------------------------------------------ cliente
-- os itens da empresa + a agenda prevista
create or replace function public.apura_cli_meus(emp uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare ac uuid := public.apura_cli_acesso(emp); esc uuid;
begin
  if ac is null then raise exception 'Sem acesso a esta empresa'; end if;
  select escritorio_id into esc from public.cliente_acessos where id = ac;
  return json_build_object(
    'itens', coalesce((select json_agg(json_build_object('id', i.id, 'tipo', i.tipo, 'titulo', i.titulo, 'texto', i.texto, 'comp', i.comp, 'venc', i.venc, 'valor', i.valor,
        'dados', i.dados, 'arquivo', i.arquivo, 'arquivo_nome', i.arquivo_nome, 'status', i.status, 'pago_em', i.pago_em, 'resposta_nome', i.resposta_nome,
        'resposta_arquivo', case when i.do_cliente or i.tipo in ('guia', 'honorario', 'solicitacao') then i.resposta_arquivo else '' end,
        'respondido_em', i.respondido_em, 'criado_em', i.criado_em, 'do_cliente', i.do_cliente,
        'visto', exists (select 1 from public.cliente_vistos v where v.item_id = i.id and v.user_id = auth.uid()))
        order by coalesce(i.venc::timestamptz, i.criado_em) desc)
      from public.cliente_itens i
     where i.escritorio_id = esc and (i.empresa_id = emp or (i.tipo = 'comunicado' and (i.destino is null or ac = any(i.destino))))), '[]'::json),
    'agenda', coalesce((select json_agg(json_build_object('chave', a.chave, 'titulo', a.titulo, 'dia', a.dia) order by a.dia) from public.cliente_agenda a where a.empresa_id = emp), '[]'::json),
    'empresa', (select json_build_object('uf', e.uf, 'cidade', coalesce(e.perfil_fiscal->>'cidade', ''), 'alvara', e.perfil_fiscal->'alvara') from public.empresas e where e.id = emp),
    'msgs_nao_lidas', (select count(*) from public.cliente_msgs m where m.empresa_id = emp and not m.do_cliente and m.lido_em is null));
end $$;

-- o cliente abre um pedido: pedido ao escritório, emissão de nota ou certidão
create or replace function public.apura_cli_pedir(emp uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare ac uuid := public.apura_cli_acesso(emp); esc uuid; t text := p->>'tipo'; an jsonb; novo uuid;
begin
  if ac is null then raise exception 'Sem acesso a esta empresa'; end if;
  if t not in ('pedido', 'nota', 'certidao') then raise exception 'Tipo de pedido inválido'; end if;
  if length(coalesce(p->>'dados', '')) > 30000 then raise exception 'Pedido grande demais'; end if;
  esc := public.apura_empresa_no_escritorio(emp);
  -- anexos: só da pasta do cliente desta empresa
  for an in select * from jsonb_array_elements(case when jsonb_typeof(p->'dados'->'anexos') = 'array' then p->'dados'->'anexos' else '[]'::jsonb end) loop
    if coalesce(an->>'a', '') not like esc::text || '/' || emp::text || '/cli/%' then raise exception 'Anexo inválido'; end if;
  end loop;
  insert into public.cliente_itens (escritorio_id, empresa_id, tipo, titulo, texto, dados, do_cliente, novidade_em, criado_por)
  values (esc, emp, t, left(trim(coalesce(p->>'titulo', '')), 160), left(coalesce(p->>'texto', ''), 4000), coalesce(p->'dados', '{}'::jsonb), true, now(), auth.uid())
  returning id into novo;
  insert into public.cliente_vistos (item_id, user_id) values (novo, auth.uid()) on conflict do nothing;
  return novo;
end $$;

-- pagar e responder agora avisam o escritório (novidade)
create or replace function public.apura_cli_pagar(aid uuid, p_arquivo text default '', p_nome text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens;
begin
  select * into r from public.cliente_itens where id = aid;
  if r.id is null or r.tipo not in ('guia', 'honorario') or public.apura_cli_acesso(r.empresa_id) is null then raise exception 'Sem acesso a esta guia'; end if;
  if coalesce(p_arquivo, '') <> '' and p_arquivo not like r.escritorio_id::text || '/' || r.empresa_id::text || '/cli/%' then raise exception 'Arquivo inválido'; end if;
  update public.cliente_itens set status = 'pago', pago_em = now(), resposta_arquivo = coalesce(p_arquivo, ''), resposta_nome = coalesce(p_nome, ''), novidade_em = now() where id = aid;
end $$;
create or replace function public.apura_cli_responder(aid uuid, p_texto text, p_arquivo text default '', p_nome text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens;
begin
  select * into r from public.cliente_itens where id = aid;
  if r.id is null or r.tipo <> 'solicitacao' or public.apura_cli_acesso(r.empresa_id) is null then raise exception 'Sem acesso a esta solicitação'; end if;
  if coalesce(p_arquivo, '') <> '' and p_arquivo not like r.escritorio_id::text || '/' || r.empresa_id::text || '/cli/%' then raise exception 'Arquivo inválido'; end if;
  if length(trim(coalesce(p_texto, ''))) = 0 and coalesce(p_arquivo, '') = '' then raise exception 'Envie um arquivo ou escreva uma resposta'; end if;
  update public.cliente_itens set status = 'respondido', respondido_em = now(), resposta_texto = coalesce(p_texto, ''), resposta_arquivo = coalesce(p_arquivo, ''), resposta_nome = coalesce(p_nome, ''), novidade_em = now() where id = aid;
end $$;

-- ------------------------------------------------------------------ convite pelo apura.
-- a função do servidor (apura-convite) pergunta, com o login de quem pediu, se ele pode convidar este acesso
create or replace function public.apura_cliente_convite_dados(aid uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare a public.cliente_acessos; m public.cliente_marca; s public.escritorios;
begin
  select * into a from public.cliente_acessos where id = aid;
  if a.id is null or not public.apura_gere_clientes(a.escritorio_id) then raise exception 'Só o dono do escritório ou quem convida pessoas envia o convite'; end if;
  if not a.ativo then raise exception 'Este acesso está pausado'; end if;
  select * into m from public.cliente_marca where escritorio_id = a.escritorio_id;
  select * into s from public.escritorios where id = a.escritorio_id;
  return json_build_object('email', lower(a.email), 'nome', a.nome, 'endereco', coalesce(m.endereco, ''), 'escritorio', coalesce(nullif(m.nome, ''), s.nome), 'vinculado', a.user_id is not null);
end $$;

revoke all on function public.apura_cli_itens(uuid, text, text), public.apura_cli_itens_emp(uuid), public.apura_cli_item_salvar(uuid, jsonb), public.apura_cli_esc_ver(uuid, text[]),
  public.apura_cli_resumo(uuid), public.apura_cli_agenda(uuid), public.apura_cli_agenda_salvar(uuid, jsonb), public.apura_cli_agenda_excluir(uuid),
  public.apura_cli_meus(uuid), public.apura_cli_pedir(uuid, jsonb), public.apura_cli_pagar(uuid, text, text), public.apura_cli_responder(uuid, text, text, text),
  public.apura_cliente_convite_dados(uuid) from public, anon;
grant execute on function public.apura_cli_itens(uuid, text, text), public.apura_cli_itens_emp(uuid), public.apura_cli_item_salvar(uuid, jsonb), public.apura_cli_esc_ver(uuid, text[]),
  public.apura_cli_resumo(uuid), public.apura_cli_agenda(uuid), public.apura_cli_agenda_salvar(uuid, jsonb), public.apura_cli_agenda_excluir(uuid),
  public.apura_cli_meus(uuid), public.apura_cli_pedir(uuid, jsonb), public.apura_cli_pagar(uuid, text, text), public.apura_cli_responder(uuid, text, text, text),
  public.apura_cliente_convite_dados(uuid) to authenticated;
