-- apura. 1.15.0 — Departamento Pessoal: cadastro de funcionários (férias e rescisão ficam no próprio funcionário)
-- Rodar uma vez no Supabase: SQL Editor › New query › colar tudo › Run.
create table if not exists public.funcionarios (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  nome          text not null default '',
  cpf           text not null default '',
  folha         text not null default '',
  cargo         text not null default '',
  depto         text not null default '',
  admissao      date,
  salario       numeric not null default 0,
  jornada       text not null default '',
  funcionaria   boolean,                                  -- regra dos domingos (Auditoria de ponto)
  situacao      text not null default 'ativo' check (situacao in ('ativo', 'afastado', 'demitido')),
  demissao      date,
  ferias        jsonb not null default '[]'::jsonb,       -- férias registradas: [{ini, dias, abono, periodo}]
  rescisao      jsonb,                                    -- dados e resultado do cálculo da rescisão
  dados         jsonb not null default '{}'::jsonb,
  criado_por    uuid default auth.uid(),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists funcionarios_empresa on public.funcionarios (empresa_id);
create unique index if not exists funcionarios_cpf on public.funcionarios (empresa_id, cpf) where cpf <> '';
alter table public.funcionarios enable row level security;
drop policy if exists funcionarios_acesso on public.funcionarios;
create policy funcionarios_acesso on public.funcionarios for all to authenticated
  using (public.apura_acesso_empresa(empresa_id)) with check (public.apura_acesso_empresa(empresa_id));
drop trigger if exists funcionarios_atualizado on public.funcionarios;
create trigger funcionarios_atualizado before update on public.funcionarios for each row execute function public.apura_atualizado_em();
revoke all on public.funcionarios from anon;
grant select, insert, update, delete on public.funcionarios to authenticated;
