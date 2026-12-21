-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v26 (versão 1.26.0)
-- Notificações no celular (cliente e contador), horário de atendimento
-- e as chaves das notificações (criadas sozinhas pela função apura-push).
-- Só ACRESCENTA. Pode rodar mais de uma vez. Rode DEPOIS do schema_v25.sql.
-- =====================================================================

-- horário de atendimento do escritório (o app avisa fora do horário)
alter table public.cliente_marca add column if not exists horario jsonb not null default '{}'::jsonb;
create or replace function public.apura_cliente_marca_horario(esc uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_gere_clientes(esc) then raise exception 'Só o dono do escritório ou quem convida pessoas muda a Área do Cliente'; end if;
  if length(coalesce(p::text, '')) > 500 then raise exception 'Horário inválido'; end if;
  insert into public.cliente_marca (escritorio_id, horario) values (esc, coalesce(p, '{}'::jsonb))
  on conflict (escritorio_id) do update set horario = excluded.horario, atualizado_em = now();
end $$;
create or replace function public.apura_cliente_marca(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.apura_no_escritorio(esc) or exists (select 1 from public.cliente_acessos where escritorio_id = esc and user_id = auth.uid() and ativo)) then
    raise exception 'Sem acesso a este escritório';
  end if;
  return (select json_build_object('logo', logo, 'paleta', paleta, 'nome', nome, 'endereco', endereco, 'pix', pix, 'horario', horario) from public.cliente_marca where escritorio_id = esc);
end $$;

-- o app do cliente recebe o horário junto com a marca
create or replace function public.apura_cliente_eu() returns json
language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(auth.email(), ''));
begin
  if auth.uid() is null then return '[]'::json; end if;
  if em <> '' then
    update public.cliente_acessos set user_id = auth.uid(), vinculado_em = now() where user_id is null and lower(email) = em and ativo;
  end if;
  return coalesce((select json_agg(json_build_object(
      'id', a.id, 'nome', a.nome, 'escritorio_id', a.escritorio_id, 'escritorio', coalesce(nullif(m.nome, ''), s.nome),
      'logo', coalesce(m.logo, ''), 'paleta', coalesce(m.paleta, 'azul'), 'endereco', m.endereco, 'horario', coalesce(m.horario, '{}'::jsonb),
      'empresas', coalesce((select json_agg(json_build_object('id', e.id, 'razao', e.razao, 'estabelecimento', e.estabelecimento, 'cnpj', e.cnpj) order by e.cnpj)
                             from public.empresas e where e.id = any(a.empresas) and e.juntada_com is null), '[]'::json)))
    from public.cliente_acessos a join public.escritorios s on s.id = a.escritorio_id left join public.cliente_marca m on m.escritorio_id = a.escritorio_id
   where a.user_id = auth.uid() and a.ativo), '[]'::json);
end $$;


-- aparelhos que recebem notificação (cada login registra o próprio celular/computador)
create table if not exists public.push_inscricoes (
  endpoint   text primary key check (length(endpoint) between 10 and 1000),
  user_id    uuid not null references auth.users(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  papel      text not null default 'cliente' check (papel in ('cliente', 'contador')),
  criado_em  timestamptz not null default now()
);
create index if not exists push_inscricoes_user on public.push_inscricoes (user_id);
alter table public.push_inscricoes enable row level security;
revoke all on public.push_inscricoes from anon, authenticated;
-- chaves das notificações (só a função do servidor lê e cria)
create table if not exists public.push_chaves (id int primary key default 1 check (id = 1), publica text not null, privada text not null, criado_em timestamptz not null default now());
alter table public.push_chaves enable row level security;
revoke all on public.push_chaves from anon, authenticated;

create or replace function public.apura_push_salvar(p_endpoint text, p_p256dh text, p_auth text, p_papel text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre para ativar as notificações'; end if;
  insert into public.push_inscricoes (endpoint, user_id, p256dh, auth, papel)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, case when p_papel = 'contador' then 'contador' else 'cliente' end)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, papel = excluded.papel;
end $$;
create or replace function public.apura_push_remover(p_endpoint text) returns void
language sql security definer set search_path = public as $$ delete from public.push_inscricoes where endpoint = p_endpoint and user_id = auth.uid(); $$;

-- para quem vai a notificação (com o login de quem pediu):
--  equipe do escritório → clientes com acesso à empresa (ou, num comunicado, todos/escolhidos do escritório)
--  cliente → equipe do escritório da empresa
create or replace function public.apura_push_destinos(p_emp uuid, p_esc uuid default null, p_destino uuid[] default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare esc uuid; users uuid[];
begin
  if p_emp is null then
    if p_esc is null or not public.apura_no_escritorio(p_esc) then raise exception 'Sem acesso'; end if;
    select array_agg(distinct a.user_id) into users from public.cliente_acessos a
     where a.escritorio_id = p_esc and a.ativo and a.user_id is not null and (p_destino is null or a.id = any(p_destino));
  elsif public.apura_cli_equipe(p_emp) is not null then
    select array_agg(distinct a.user_id) into users from public.cliente_acessos a
     where a.ativo and a.user_id is not null and p_emp = any(a.empresas);
  elsif public.apura_cli_acesso(p_emp) is not null then
    esc := public.apura_empresa_no_escritorio(p_emp);
    select array_agg(distinct u) into users from (
      select owner as u from public.escritorios where id = esc
      union select user_id from public.escritorio_membros where escritorio_id = esc) x;
  else raise exception 'Sem acesso a esta empresa';
  end if;
  return coalesce((select json_agg(json_build_object('endpoint', i.endpoint, 'p256dh', i.p256dh, 'auth', i.auth, 'papel', i.papel))
    from public.push_inscricoes i where i.user_id = any(coalesce(users, '{}')) and i.user_id <> auth.uid()), '[]'::json);
end $$;

revoke all on function public.apura_cliente_marca_horario(uuid, jsonb), public.apura_cliente_marca(uuid), public.apura_push_salvar(text, text, text, text),
  public.apura_push_remover(text), public.apura_push_destinos(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.apura_cliente_marca_horario(uuid, jsonb), public.apura_cliente_marca(uuid), public.apura_push_salvar(text, text, text, text),
  public.apura_push_remover(text), public.apura_push_destinos(uuid, uuid, uuid[]) to authenticated;
