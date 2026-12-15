-- =====================================================================
-- apura. — Banco de dados (Supabase / PostgreSQL)
-- Entrega 1 — Fundação
--
-- Como usar: Supabase > SQL Editor > New query > cole TODO este arquivo
-- e clique em "Run". Pode rodar de novo sem problema (é idempotente).
--
-- Regra principal: CADA USUÁRIO SÓ VÊ E ALTERA OS PRÓPRIOS DADOS.
-- Isso é garantido pelo próprio banco (Row Level Security), não pelo site.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Perfil do usuário (nome exibido no sistema)
-- ---------------------------------------------------------------------
create table if not exists public.perfis (
  id          uuid primary key references auth.users(id) on delete cascade,
  nome        text not null default '',
  criado_em   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Empresas (cada uma pertence a um único usuário)
-- ---------------------------------------------------------------------
create table if not exists public.empresas (
  id                    uuid primary key default gen_random_uuid(),
  owner                 uuid not null default auth.uid() references auth.users(id) on delete cascade,
  razao                 text not null check (length(trim(razao)) > 0),
  estabelecimento       text not null default '',
  cnpj                  text not null check (cnpj ~ '^[0-9]{14}$'),
  ie                    text not null default '',
  uf                    text not null default 'PB' check (uf ~ '^[A-Z]{2}$'),
  regime                text not null default 'Lucro Real'
                          check (regime in ('Lucro Real','Lucro Presumido','Simples Nacional','Outro')),
  tipos                 text[] not null default '{}',
  sobre                 text not null default '',
  insumos               text not null default '',
  embalagens            text not null default '',
  revenda               text not null default '',
  regime_especial       boolean not null default false,
  regime_especial_obs   text not null default '',
  credito_imobilizado   text not null default 'integral' check (credito_imobilizado in ('integral','ciap')),
  criado_em             timestamptz not null default now(),
  atualizado_em         timestamptz not null default now(),
  unique (owner, cnpj)
);
create index if not exists empresas_owner_idx on public.empresas(owner);

-- ---------------------------------------------------------------------
-- Guias (base do prazo de contestação e das pendências)
-- ---------------------------------------------------------------------
create table if not exists public.guias (
  id                 uuid primary key default gen_random_uuid(),
  owner              uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id         uuid not null references public.empresas(id) on delete cascade,
  modulo             text not null default 'fronteira' check (modulo in ('fronteira','sped','nfse')),
  receita            text not null,
  receita_descricao  text not null default '',
  competencia        date not null,               -- sempre o dia 1 do mês
  numero             text not null default '',
  vencimento         date,
  valor_cobrado      numeric(14,2) not null default 0,
  valor_calculado    numeric(14,2) not null default 0,
  valor_contestavel  numeric(14,2) not null default 0,
  status             text not null default 'aberta' check (status in ('aberta','contestada','concluida')),
  criado_em          timestamptz not null default now()
);
create index if not exists guias_empresa_idx on public.guias(empresa_id, competencia);

-- ---------------------------------------------------------------------
-- Notas transferidas para o período seguinte ("Apurar no período seguinte")
-- ---------------------------------------------------------------------
create table if not exists public.notas_transferidas (
  id                   uuid primary key default gen_random_uuid(),
  owner                uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id           uuid not null references public.empresas(id) on delete cascade,
  modulo               text not null default 'sped' check (modulo in ('fronteira','sped','nfse')),
  chave                text not null default '',
  numero               text not null default '',
  emitente             text not null default '',
  valor                numeric(14,2) not null default 0,
  competencia_origem   date not null,
  competencia_destino  date not null,
  status               text not null default 'pendente' check (status in ('pendente','incluida','descartada')),
  dados                jsonb not null default '{}'::jsonb,
  criado_em            timestamptz not null default now()
);
create index if not exists transf_empresa_idx on public.notas_transferidas(empresa_id, competencia_destino);

-- ---------------------------------------------------------------------
-- Produtos aprendidos (decisões de classificação reaproveitadas)
-- ---------------------------------------------------------------------
create table if not exists public.produtos_aprendidos (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id      uuid not null references public.empresas(id) on delete cascade,
  chave           text not null,           -- ex.: CNPJ do fornecedor + código do produto
  descricao       text not null default '',
  ncm             text not null default '',
  classificacao   text not null,           -- insumo, uso_consumo, imobilizado, revenda, ...
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  unique (empresa_id, chave)
);

-- ---------------------------------------------------------------------
-- Histórico de decisões (somente inclusão: ninguém altera nem apaga)
-- ---------------------------------------------------------------------
create table if not exists public.historico (
  id          bigserial primary key,
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id  uuid references public.empresas(id) on delete set null,
  modulo      text not null default 'geral',
  acao        text not null,
  detalhe     jsonb not null default '{}'::jsonb,
  criado_em   timestamptz not null default now()
);
create index if not exists historico_owner_idx on public.historico(owner, criado_em desc);

-- ---------------------------------------------------------------------
-- Gatilhos: dono sempre = usuário logado; data de atualização
-- ---------------------------------------------------------------------
create or replace function public.apura_forca_dono() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Usuário não autenticado';
  end if;
  new.owner := auth.uid();
  return new;
end $$;

create or replace function public.apura_atualizado_em() returns trigger
language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['empresas','guias','notas_transferidas','produtos_aprendidos','historico'] loop
    execute format('drop trigger if exists %I_dono on public.%I', t, t);
    execute format('create trigger %I_dono before insert or update on public.%I
                    for each row execute function public.apura_forca_dono()', t, t);
  end loop;
end $$;

drop trigger if exists empresas_atualizado on public.empresas;
create trigger empresas_atualizado before update on public.empresas
  for each row execute function public.apura_atualizado_em();
drop trigger if exists produtos_atualizado on public.produtos_aprendidos;
create trigger produtos_atualizado before update on public.produtos_aprendidos
  for each row execute function public.apura_atualizado_em();

-- Perfil criado automaticamente quando o usuário aceita o convite
create or replace function public.apura_novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, nome)
  values (new.id, coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists apura_on_auth_user_created on auth.users;
create trigger apura_on_auth_user_created after insert on auth.users
  for each row execute function public.apura_novo_usuario();

-- ---------------------------------------------------------------------
-- Função auxiliar: a empresa pertence ao usuário logado?
-- ---------------------------------------------------------------------
create or replace function public.apura_minha_empresa(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.empresas where id = e and owner = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- Row Level Security: isolamento total por usuário
-- ---------------------------------------------------------------------
alter table public.perfis              enable row level security;
alter table public.empresas            enable row level security;
alter table public.guias               enable row level security;
alter table public.notas_transferidas  enable row level security;
alter table public.produtos_aprendidos enable row level security;
alter table public.historico           enable row level security;

-- perfis
drop policy if exists perfis_select on public.perfis;
drop policy if exists perfis_update on public.perfis;
create policy perfis_select on public.perfis for select to authenticated using (id = auth.uid());
create policy perfis_update on public.perfis for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- empresas
drop policy if exists empresas_all on public.empresas;
create policy empresas_all on public.empresas for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

-- tabelas ligadas a uma empresa
do $$
declare t text;
begin
  foreach t in array array['guias','notas_transferidas','produtos_aprendidos'] loop
    execute format('drop policy if exists %I_all on public.%I', t, t);
    execute format('create policy %I_all on public.%I for all to authenticated
                    using (owner = auth.uid())
                    with check (owner = auth.uid() and public.apura_minha_empresa(empresa_id))', t, t);
  end loop;
end $$;

-- histórico: só ler e incluir (sem update/delete)
drop policy if exists historico_select on public.historico;
drop policy if exists historico_insert on public.historico;
create policy historico_select on public.historico for select to authenticated using (owner = auth.uid());
create policy historico_insert on public.historico for insert to authenticated
  with check (owner = auth.uid() and (empresa_id is null or public.apura_minha_empresa(empresa_id)));

-- Visitantes não logados não acessam nada
revoke all on public.perfis, public.empresas, public.guias, public.notas_transferidas,
              public.produtos_aprendidos, public.historico from anon;
grant select, insert, update, delete on public.empresas, public.guias, public.notas_transferidas,
              public.produtos_aprendidos to authenticated;
grant select, update on public.perfis to authenticated;
grant select, insert on public.historico to authenticated;
grant usage, select on sequence public.historico_id_seq to authenticated;
