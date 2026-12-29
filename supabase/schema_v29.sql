-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v29 (versão 1.29.0)
-- Departamento Monitoramento: certidões (PDF com vencimento), cadastro de
-- fornecedores do escritório e notas capturadas integradas ao Fiscal.
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v28.sql.
-- =====================================================================

-- 1) o novo departamento nos acessos do escritório
alter table public.escritorio_deptos drop constraint if exists escritorio_deptos_depto_check;
alter table public.escritorio_deptos add constraint escritorio_deptos_depto_check check (depto in ('fiscal', 'compras', 'dp', 'financeiro', 'monit'));
alter table public.escritorio_acessos drop constraint if exists escritorio_acessos_depto_check;
alter table public.escritorio_acessos add constraint escritorio_acessos_depto_check check (depto in ('fiscal', 'compras', 'dp', 'financeiro', 'monit'));

-- 2) Controle de entradas: passa para o Monitoramento (quem já usava pela Controladoria continua podendo)
--    e o Fiscal pode ler (as entradas aparecem no Fiscal como informação e no relatório de notas faltantes)
drop policy if exists notas_arquivo_ver on public.notas_arquivo;
drop policy if exists notas_arquivo_incluir on public.notas_arquivo;
drop policy if exists notas_arquivo_alterar on public.notas_arquivo;
drop policy if exists notas_arquivo_apagar on public.notas_arquivo;
create policy notas_arquivo_ver on public.notas_arquivo for select to authenticated
  using (public.apura_pode(empresa_id, 'monit', false) or public.apura_pode(empresa_id, 'compras', false) or public.apura_pode(empresa_id, 'fiscal', false));
create policy notas_arquivo_incluir on public.notas_arquivo for insert to authenticated
  with check (public.apura_pode(empresa_id, 'monit', true) or public.apura_pode(empresa_id, 'compras', true));
create policy notas_arquivo_alterar on public.notas_arquivo for update to authenticated
  using (public.apura_pode(empresa_id, 'monit', true) or public.apura_pode(empresa_id, 'compras', true))
  with check (public.apura_pode(empresa_id, 'monit', true) or public.apura_pode(empresa_id, 'compras', true));
create policy notas_arquivo_apagar on public.notas_arquivo for delete to authenticated
  using ((public.apura_pode(empresa_id, 'monit', true) or public.apura_pode(empresa_id, 'compras', true))
         and (criado_por = auth.uid() or public.apura_gestor_depto(empresa_id, 'monit') or public.apura_gestor_depto(empresa_id, 'compras')));

create or replace function public.apura_pode_excluir_nota(nid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare n public.notas_arquivo;
begin
  select * into n from public.notas_arquivo where id = nid;
  if not found or not (public.apura_pode(n.empresa_id, 'monit', true) or public.apura_pode(n.empresa_id, 'compras', true)) then return false; end if;
  return n.criado_por = auth.uid() or public.apura_gestor_depto(n.empresa_id, 'monit') or public.apura_gestor_depto(n.empresa_id, 'compras');
end $$;

create or replace function public.apura_notas_arquivo_quem() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.criado_por := auth.uid();
    new.entrada_em := coalesce(new.entrada_em, now());
  else
    new.criado_por := old.criado_por;
    new.criado_nome := old.criado_nome;
    new.entrada_em := old.entrada_em;
    new.empresa_id := old.empresa_id;
    new.alterado_por := auth.uid();
    new.alterado_em := now();
    if new.excluida_em is distinct from old.excluida_em and auth.uid() is not null then
      if not (old.criado_por = auth.uid() or public.apura_gestor_depto(old.empresa_id, 'monit') or public.apura_gestor_depto(old.empresa_id, 'compras')) then
        raise exception 'Esse lançamento só pode ser excluído pelo usuário que deu entrada ou pelo gestor do departamento.';
      end if;
      new.excluida_por := case when new.excluida_em is null then null else auth.uid() end;
    else
      new.excluida_por := old.excluida_por;
    end if;
  end if;
  return new;
end $$;

-- 3) notas capturadas: só chegam ao Fiscal depois do "Integrar com o Fiscal"
--    (as que já estavam no apura. ficam integradas, para nada mudar no que já foi feito)
alter table public.notas_capturadas add column if not exists integrado_em timestamptz;
update public.notas_capturadas set integrado_em = criado_em
  where integrado_em is null and criado_em < timestamptz '2026-12-30 03:00:00+00';

-- 4) certidões (PDF): o apura. guarda o arquivo e acompanha o vencimento
create table if not exists public.certidoes (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  tipo        text not null default 'outra',
  orgao       text not null default '',
  situacao    text not null default '',
  numero      text not null default '',
  emissao     date,
  validade    date,
  arquivo     text not null default '',
  nome_arquivo text not null default '',
  criado_por  uuid default auth.uid(),
  criado_nome text not null default '',
  criado_em   timestamptz not null default now()
);
create index if not exists certidoes_emp on public.certidoes (empresa_id, validade desc);
alter table public.certidoes enable row level security;
drop policy if exists certidoes_ver on public.certidoes;
drop policy if exists certidoes_incluir on public.certidoes;
drop policy if exists certidoes_alterar on public.certidoes;
drop policy if exists certidoes_apagar on public.certidoes;
create policy certidoes_ver on public.certidoes for select to authenticated using (public.apura_pode(empresa_id, 'monit', false));
create policy certidoes_incluir on public.certidoes for insert to authenticated with check (public.apura_pode(empresa_id, 'monit', true));
create policy certidoes_alterar on public.certidoes for update to authenticated using (public.apura_pode(empresa_id, 'monit', true)) with check (public.apura_pode(empresa_id, 'monit', true));
create policy certidoes_apagar on public.certidoes for delete to authenticated using (public.apura_pode(empresa_id, 'monit', true));
revoke all on public.certidoes from anon;
grant select, insert, update, delete on public.certidoes to authenticated;

-- 5) fornecedores: um cadastro só para o escritório inteiro (nome + CNPJ e os nomes já usados nas entradas)
create table if not exists public.fornecedores (
  id            uuid primary key default gen_random_uuid(),
  escritorio_id uuid references public.escritorios(id) on delete cascade,
  owner         uuid not null default auth.uid(),
  nome          text not null,
  cnpj          text not null default '',
  apelidos      text[] not null default '{}',
  criado_em     timestamptz not null default now(),
  alterado_em   timestamptz
);
create index if not exists fornecedores_esc on public.fornecedores (escritorio_id);
create unique index if not exists fornecedores_cnpj_unico on public.fornecedores (coalesce(escritorio_id, owner), cnpj) where cnpj <> '';
alter table public.fornecedores enable row level security;
drop policy if exists fornecedores_todos on public.fornecedores;
create policy fornecedores_todos on public.fornecedores for all to authenticated
  using ((escritorio_id is null and owner = auth.uid()) or (escritorio_id is not null and public.apura_no_escritorio(escritorio_id)))
  with check ((escritorio_id is null and owner = auth.uid()) or (escritorio_id is not null and public.apura_no_escritorio(escritorio_id)));
revoke all on public.fornecedores from anon;
grant select, insert, update, delete on public.fornecedores to authenticated;
