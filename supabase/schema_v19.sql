-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v19 (versão 1.22.0)
-- Arquivo de notas (Controladoria): controle das notas de compra que
-- chegam para arquivar, com quem deu entrada e quando.
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado ou mudado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v18.sql.
-- =====================================================================

create table if not exists public.notas_arquivo (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  numero         text not null,
  fornecedor     text not null default '',
  emissao        date,
  entrada_em     timestamptz not null default now(),
  criado_por     uuid default auth.uid(),
  criado_nome    text not null default '',
  alterado_por   uuid,
  alterado_nome  text not null default '',
  alterado_em    timestamptz,
  excluida_em    timestamptz,
  excluida_nome  text not null default ''
);
create index if not exists notas_arquivo_emp on public.notas_arquivo (empresa_id, entrada_em desc);
create index if not exists notas_arquivo_num on public.notas_arquivo (empresa_id, numero);

-- quem deu entrada é sempre quem está logado; ao alterar, fica gravado quem alterou e quando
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
  end if;
  return new;
end $$;
drop trigger if exists notas_arquivo_quem on public.notas_arquivo;
create trigger notas_arquivo_quem before insert or update on public.notas_arquivo
  for each row execute function public.apura_notas_arquivo_quem();

alter table public.notas_arquivo enable row level security;
drop policy if exists notas_arquivo_ver on public.notas_arquivo;
drop policy if exists notas_arquivo_mudar on public.notas_arquivo;
create policy notas_arquivo_ver on public.notas_arquivo for select to authenticated
  using (public.apura_pode(empresa_id, 'compras', false));
create policy notas_arquivo_mudar on public.notas_arquivo for all to authenticated
  using (public.apura_pode(empresa_id, 'compras', true)) with check (public.apura_pode(empresa_id, 'compras', true));
revoke all on public.notas_arquivo from anon;
grant select, insert, update, delete on public.notas_arquivo to authenticated;
