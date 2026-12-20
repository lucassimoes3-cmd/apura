-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v20 (versão 1.23.5)
-- Área do Cliente (etapa 1): marca do escritório (logo e paleta) e os
-- acessos dos clientes (quem entra e quais empresas vê).
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado ou mudado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v19.sql.
-- =====================================================================

-- marca do escritório na Área do Cliente
create table if not exists public.cliente_marca (
  escritorio_id  uuid primary key references public.escritorios(id) on delete cascade,
  logo           text not null default '' check (length(logo) <= 400000),
  paleta         text not null default 'azul' check (paleta in ('azul', 'preto', 'amarelo')),
  atualizado_em  timestamptz not null default now()
);
-- acesso de cada cliente: e-mail, nome e as empresas do escritório que ele vê
create table if not exists public.cliente_acessos (
  id             uuid primary key default gen_random_uuid(),
  escritorio_id  uuid not null references public.escritorios(id) on delete cascade,
  nome           text not null check (length(trim(nome)) > 0),
  email          text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  empresas       uuid[] not null default '{}',
  user_id        uuid references auth.users(id) on delete set null,
  ativo          boolean not null default true,
  criado_por     uuid default auth.uid() references auth.users(id) on delete set null,
  criado_em      timestamptz not null default now(),
  vinculado_em   timestamptz
);
create unique index if not exists cliente_acessos_email_esc on public.cliente_acessos (escritorio_id, lower(email));
create index if not exists cliente_acessos_user on public.cliente_acessos (user_id);

alter table public.cliente_marca enable row level security;
alter table public.cliente_acessos enable row level security;
revoke all on public.cliente_marca, public.cliente_acessos from anon;
-- ninguém lê ou grava direto: tudo passa pelas funções abaixo, que conferem quem pode
revoke all on public.cliente_marca, public.cliente_acessos from authenticated;

-- quem cuida da Área do Cliente: o dono do escritório ou quem pode convidar pessoas
create or replace function public.apura_gere_clientes(esc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select esc is not null and public.apura_ativo() and (
    exists (select 1 from public.escritorios where id = esc and owner = auth.uid())
    or exists (select 1 from public.escritorio_membros where escritorio_id = esc and user_id = auth.uid() and pode_convidar));
$$;

-- marca: lê quem está no escritório ou é cliente dele
create or replace function public.apura_cliente_marca(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.apura_no_escritorio(esc) or exists (select 1 from public.cliente_acessos where escritorio_id = esc and user_id = auth.uid() and ativo)) then
    raise exception 'Sem acesso a este escritório';
  end if;
  return (select json_build_object('logo', logo, 'paleta', paleta) from public.cliente_marca where escritorio_id = esc);
end $$;

create or replace function public.apura_cliente_marca_salvar(esc uuid, logo text, paleta text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_gere_clientes(esc) then raise exception 'Só o dono do escritório ou quem convida pessoas muda a Área do Cliente'; end if;
  if coalesce(logo, '') <> '' and logo !~ '^data:image/(png|jpeg|webp);base64,' then raise exception 'Logo inválida'; end if;
  insert into public.cliente_marca (escritorio_id, logo, paleta, atualizado_em) values (esc, coalesce(logo, ''), coalesce(paleta, 'azul'), now())
  on conflict (escritorio_id) do update set logo = excluded.logo, paleta = excluded.paleta, atualizado_em = now();
end $$;

-- lista de acessos do escritório
create or replace function public.apura_cliente_acessos(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return coalesce((select json_agg(json_build_object('id', a.id, 'nome', a.nome, 'email', a.email, 'empresas', a.empresas, 'ativo', a.ativo,
    'vinculado', a.user_id is not null, 'vinculado_em', a.vinculado_em, 'criado_em', a.criado_em) order by lower(a.nome))
    from public.cliente_acessos a where a.escritorio_id = esc), '[]'::json);
end $$;

-- criar ou alterar um acesso (as empresas precisam ser do próprio escritório)
create or replace function public.apura_cliente_salvar(esc uuid, aid uuid, p_nome text, p_email text, p_empresas uuid[], p_ativo boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare e uuid; novo uuid;
begin
  if not public.apura_gere_clientes(esc) then raise exception 'Só o dono do escritório ou quem convida pessoas cria acessos de cliente'; end if;
  if coalesce(array_length(p_empresas, 1), 0) = 0 then raise exception 'Escolha pelo menos uma empresa'; end if;
  foreach e in array p_empresas loop
    if public.apura_empresa_no_escritorio(e) is distinct from esc then raise exception 'Uma das empresas não é deste escritório'; end if;
  end loop;
  if aid is null then
    insert into public.cliente_acessos (escritorio_id, nome, email, empresas, ativo) values (esc, trim(p_nome), lower(trim(p_email)), p_empresas, coalesce(p_ativo, true)) returning id into novo;
    return novo;
  end if;
  update public.cliente_acessos a set nome = trim(p_nome), email = lower(trim(p_email)), empresas = p_empresas, ativo = coalesce(p_ativo, true),
    user_id = case when lower(a.email) = lower(trim(p_email)) then a.user_id else null end
   where a.id = aid and a.escritorio_id = esc;
  if not found then raise exception 'Acesso não encontrado'; end if;
  return aid;
exception when unique_violation then raise exception 'Este e-mail já tem acesso neste escritório';
end $$;

create or replace function public.apura_cliente_remover(aid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare esc uuid;
begin
  select escritorio_id into esc from public.cliente_acessos where id = aid;
  if esc is null or not public.apura_gere_clientes(esc) then raise exception 'Sem permissão para remover este acesso'; end if;
  delete from public.cliente_acessos where id = aid;
end $$;

-- o cliente logado: liga o login ao acesso pelo e-mail (só no 1º login) e devolve escritórios, marca e empresas
create or replace function public.apura_cliente_eu() returns json
language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(auth.email(), ''));
begin
  if auth.uid() is null then return '[]'::json; end if;
  if em <> '' then
    update public.cliente_acessos set user_id = auth.uid(), vinculado_em = now() where user_id is null and lower(email) = em and ativo;
  end if;
  return coalesce((select json_agg(json_build_object(
      'id', a.id, 'nome', a.nome, 'escritorio_id', a.escritorio_id, 'escritorio', s.nome,
      'logo', coalesce(m.logo, ''), 'paleta', coalesce(m.paleta, 'azul'),
      'empresas', coalesce((select json_agg(json_build_object('id', e.id, 'razao', e.razao, 'estabelecimento', e.estabelecimento, 'cnpj', e.cnpj) order by e.cnpj)
                             from public.empresas e where e.id = any(a.empresas) and e.juntada_com is null), '[]'::json)))
    from public.cliente_acessos a join public.escritorios s on s.id = a.escritorio_id left join public.cliente_marca m on m.escritorio_id = a.escritorio_id
   where a.user_id = auth.uid() and a.ativo), '[]'::json);
end $$;

revoke all on function public.apura_gere_clientes(uuid), public.apura_cliente_marca(uuid), public.apura_cliente_marca_salvar(uuid, text, text),
  public.apura_cliente_acessos(uuid), public.apura_cliente_salvar(uuid, uuid, text, text, uuid[], boolean), public.apura_cliente_remover(uuid), public.apura_cliente_eu() from public, anon;
grant execute on function public.apura_gere_clientes(uuid), public.apura_cliente_marca(uuid), public.apura_cliente_marca_salvar(uuid, text, text),
  public.apura_cliente_acessos(uuid), public.apura_cliente_salvar(uuid, uuid, text, text, uuid[], boolean), public.apura_cliente_remover(uuid), public.apura_cliente_eu() to authenticated;
