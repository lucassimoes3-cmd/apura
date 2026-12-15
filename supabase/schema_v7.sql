-- apura. versão 1.7 — Preenchimento para geração de declarações e Auditoria
-- Pode rodar mais de uma vez: não apaga nada.

-- dados de preenchimento: contador (um por usuário) e dados de EFD por empresa
create table if not exists public.preenchimentos (
  id             uuid primary key default gen_random_uuid(),
  owner          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  chave          text not null,                 -- 'contador' ou 'empresa:<id>'
  empresa_id     uuid references public.empresas(id) on delete cascade,
  dados          jsonb not null default '{}'::jsonb,
  atualizado_em  timestamptz not null default now(),
  unique (owner, chave)
);
alter table public.preenchimentos enable row level security;
drop policy if exists preenchimentos_ler on public.preenchimentos;
drop policy if exists preenchimentos_gravar on public.preenchimentos;
create policy preenchimentos_ler on public.preenchimentos for select to authenticated
  using (owner = auth.uid() or (empresa_id is not null and public.apura_acesso_empresa(empresa_id)));
create policy preenchimentos_gravar on public.preenchimentos for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid() and (empresa_id is null or public.apura_acesso_empresa(empresa_id)));

-- auditorias: resumo de cada auditoria feita (para o histórico mês a mês)
create table if not exists public.auditorias (
  id             uuid primary key default gen_random_uuid(),
  owner          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  competencia    date not null,
  fontes         text not null default '',      -- ex.: 'xml+txt'
  resumo         jsonb not null default '{}'::jsonb,
  achados        jsonb not null default '[]'::jsonb,
  criado_em      timestamptz not null default now()
);
create index if not exists auditorias_emp_comp on public.auditorias (empresa_id, competencia);
alter table public.auditorias enable row level security;
drop policy if exists auditorias_all on public.auditorias;
create policy auditorias_all on public.auditorias for all to authenticated
  using (public.apura_acesso_empresa(empresa_id)) with check (public.apura_acesso_empresa(empresa_id));

notify pgrst, 'reload schema';
