-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v33 (versão 1.30.0)
-- Certificado digital enviado pelo próprio cliente, pelo app (sem passar a senha ao escritório):
--  * o escritório libera por empresa (Clientes e acessos › empresa › Certificado digital);
--  * o cliente envia o .pfx e a senha; o servidor confere e guarda CRIPTOGRAFADO, como hoje;
--  * o certificado fica "aguardando aprovação" e só passa a emitir depois que o escritório aprova;
--  * o cliente pode remover o certificado que ele mesmo enviou.
-- Ninguém (cliente ou escritório) consegue baixar o certificado nem ver a senha.
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v32.sql.
-- =====================================================================

-- de onde veio o certificado em uso (escritório ou cliente)
alter table public.certificados add column if not exists origem text not null default 'escritorio';

-- certificado enviado pelo cliente, aguardando o escritório aprovar (o arquivo vai criptografado; nada é lido pelo navegador)
create table if not exists public.certificados_pendentes (
  empresa_id  uuid primary key references public.empresas(id) on delete cascade,
  titular     text not null default '',
  cnpj        text not null default '',
  validade    date,
  dado        text not null,
  enviado_em  timestamptz not null default now(),
  enviado_por uuid default auth.uid()
);
alter table public.certificados_pendentes enable row level security;
revoke all on public.certificados_pendentes from anon, authenticated;

-- cliente: enviar (chamado pelo servidor do apura., que confere o certificado e criptografa antes)
create or replace function public.apura_cli_cert_enviar(p_empresa uuid, p_meta jsonb, p_dado text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.apura_cli_acesso(p_empresa) is null then raise exception 'Sem acesso a esta empresa'; end if;
  if not coalesce((select (e.perfil_fiscal->>'cert_cliente')::boolean from public.empresas e where e.id = p_empresa), false) then
    raise exception 'O escritório ainda não liberou o envio do certificado por aqui.'; end if;
  if coalesce(p_dado, '') = '' then raise exception 'Certificado vazio.'; end if;
  insert into public.certificados_pendentes (empresa_id, titular, cnpj, validade, dado, enviado_em, enviado_por)
    values (p_empresa, coalesce(p_meta->>'titular', ''), coalesce(p_meta->>'cnpj', ''), (p_meta->>'validade')::date, p_dado, now(), auth.uid())
    on conflict (empresa_id) do update set titular = excluded.titular, cnpj = excluded.cnpj, validade = excluded.validade, dado = excluded.dado, enviado_em = now(), enviado_por = auth.uid();
end $$;

-- cliente: remover o que ele mesmo enviou (o pendente e, se estiver em uso, o certificado que veio dele)
create or replace function public.apura_cli_cert_remover(p_empresa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.apura_cli_acesso(p_empresa) is null then raise exception 'Sem acesso a esta empresa'; end if;
  delete from public.certificados_pendentes where empresa_id = p_empresa;
  if exists (select 1 from public.certificados where empresa_id = p_empresa and origem = 'cliente') then
    delete from public.certificados_dado where empresa_id = p_empresa;
    delete from public.certificados where empresa_id = p_empresa;
  end if;
end $$;

-- escritório: ver o pendente (sem o arquivo)
create or replace function public.apura_cert_pendente(p_empresa uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  return (select json_build_object('titular', p.titular, 'cnpj', p.cnpj, 'validade', p.validade, 'enviado_em', p.enviado_em) from public.certificados_pendentes p where p.empresa_id = p_empresa);
end $$;

-- escritório: o arquivo criptografado do pendente, para o servidor do apura. conferir antes de aprovar
create or replace function public.apura_cert_pendente_dado(p_empresa uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  return (select p.dado from public.certificados_pendentes p where p.empresa_id = p_empresa);
end $$;

-- escritório: aprovar (o pendente passa a ser o certificado em uso) ou recusar
create or replace function public.apura_cert_aprovar(p_empresa uuid, p_meta jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d text;
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  select dado into d from public.certificados_pendentes where empresa_id = p_empresa;
  if d is null then raise exception 'Não há certificado aguardando aprovação.'; end if;
  insert into public.certificados (empresa_id, titular, cnpj, validade, enviado_em, enviado_por, origem)
    values (p_empresa, coalesce(p_meta->>'titular', ''), coalesce(p_meta->>'cnpj', ''), (p_meta->>'validade')::date, now(), auth.uid(), 'cliente')
    on conflict (empresa_id) do update set titular = excluded.titular, cnpj = excluded.cnpj, validade = excluded.validade, enviado_em = now(), enviado_por = auth.uid(), origem = 'cliente';
  insert into public.certificados_dado (empresa_id, dado) values (p_empresa, d) on conflict (empresa_id) do update set dado = excluded.dado;
  delete from public.certificados_pendentes where empresa_id = p_empresa;
end $$;
create or replace function public.apura_cert_recusar(p_empresa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  delete from public.certificados_pendentes where empresa_id = p_empresa;
end $$;

-- o certificado enviado pelo escritório volta a ser "do escritório"
create or replace function public.apura_cert_salvar(p_empresa uuid, p_meta jsonb, p_dado text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  insert into public.certificados (empresa_id, titular, cnpj, validade, enviado_em, enviado_por, origem)
    values (p_empresa, coalesce(p_meta->>'titular',''), coalesce(p_meta->>'cnpj',''), (p_meta->>'validade')::date, now(), auth.uid(), 'escritorio')
    on conflict (empresa_id) do update set titular = excluded.titular, cnpj = excluded.cnpj, validade = excluded.validade, enviado_em = now(), enviado_por = auth.uid(), origem = 'escritorio';
  insert into public.certificados_dado (empresa_id, dado) values (p_empresa, p_dado)
    on conflict (empresa_id) do update set dado = excluded.dado;
end $$;

revoke all on function public.apura_cli_cert_enviar(uuid, jsonb, text), public.apura_cli_cert_remover(uuid), public.apura_cert_pendente(uuid),
  public.apura_cert_pendente_dado(uuid), public.apura_cert_aprovar(uuid, jsonb), public.apura_cert_recusar(uuid), public.apura_cert_salvar(uuid, jsonb, text) from public, anon;
grant execute on function public.apura_cli_cert_enviar(uuid, jsonb, text), public.apura_cli_cert_remover(uuid), public.apura_cert_pendente(uuid),
  public.apura_cert_pendente_dado(uuid), public.apura_cert_aprovar(uuid, jsonb), public.apura_cert_recusar(uuid), public.apura_cert_salvar(uuid, jsonb, text) to authenticated;

-- app do cliente: passa a receber a situação do certificado enviado por ele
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
    'empresa', (select json_build_object('uf', e.uf, 'cidade', coalesce(e.perfil_fiscal->>'cidade', ''), 'alvara', e.perfil_fiscal->'alvara', 'regime', e.regime, 'nfse', e.perfil_fiscal->'nfse', 'razao', e.razao, 'cnpj', e.cnpj, 'estabelecimento', e.estabelecimento) from public.empresas e where e.id = emp),
    'pix', (select m.pix from public.cliente_marca m where m.escritorio_id = esc),
    -- validade do certificado: a do cofre; se o cofre estiver vazio, a do certificado do cadastro (o arquivo e a senha nunca saem)
    'certificado', (select json_build_object('validade', x.v) from (select coalesce((select c.validade from public.cliente_certificados c where c.empresa_id = emp),
        (select k.validade from public.certificados k where k.empresa_id = emp)) as v) x where x.v is not null),
    -- certificado enviado pelo próprio cliente (só se o escritório liberou): situação, nunca o arquivo
    'cert_cliente', json_build_object(
      'permitir', coalesce((select (e.perfil_fiscal->>'cert_cliente')::boolean from public.empresas e where e.id = emp), false),
      'pendente', (select json_build_object('titular', p.titular, 'validade', p.validade, 'enviado_em', p.enviado_em) from public.certificados_pendentes p where p.empresa_id = emp),
      'ativo', (select json_build_object('titular', k.titular, 'validade', k.validade, 'do_cliente', k.origem = 'cliente') from public.certificados k where k.empresa_id = emp)),
    'msgs_nao_lidas', (select count(*) from public.cliente_msgs m where m.empresa_id = emp and not m.do_cliente and m.lido_em is null));
end $$;

revoke all on function public.apura_cli_meus(uuid) from public, anon;
grant execute on function public.apura_cli_meus(uuid) to authenticated;
