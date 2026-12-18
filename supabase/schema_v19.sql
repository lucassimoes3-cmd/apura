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
  excluida_nome  text not null default '',
  excluida_por   uuid
);
alter table public.notas_arquivo add column if not exists excluida_por uuid;
create index if not exists notas_arquivo_emp on public.notas_arquivo (empresa_id, entrada_em desc);
create index if not exists notas_arquivo_num on public.notas_arquivo (empresa_id, numero);

-- gestor do departamento nesta empresa: o responsável pelo departamento no escritório;
-- sem responsável, o dono do escritório; fora de escritório compartilhado, o dono da empresa
create or replace function public.apura_gestor_depto(e uuid, dep text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare esc uuid; resp uuid; s_owner uuid;
begin
  if auth.uid() is null or not public.apura_acesso_empresa(e) then return false; end if;
  esc := public.apura_empresa_no_escritorio(e);
  if esc is null or not exists (select 1 from public.escritorio_membros where escritorio_id = esc) then
    return exists (select 1 from public.empresas where id = e and owner = auth.uid());
  end if;
  select responsavel into resp from public.escritorio_deptos where escritorio_id = esc and depto = dep;
  if resp is not null then return resp = auth.uid(); end if;
  select owner into s_owner from public.escritorios where id = esc;
  return s_owner = auth.uid();
end $$;

-- posso excluir esta entrada? só quem deu entrada ou o gestor da Controladoria
create or replace function public.apura_pode_excluir_nota(nid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare n public.notas_arquivo;
begin
  select * into n from public.notas_arquivo where id = nid;
  if not found or not public.apura_pode(n.empresa_id, 'compras', true) then return false; end if;
  return n.criado_por = auth.uid() or public.apura_gestor_depto(n.empresa_id, 'compras');
end $$;
revoke all on function public.apura_gestor_depto(uuid, text), public.apura_pode_excluir_nota(uuid) from public, anon;
grant execute on function public.apura_gestor_depto(uuid, text), public.apura_pode_excluir_nota(uuid) to authenticated;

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
    -- excluir (ou desfazer a exclusão) só quem deu entrada ou o gestor do departamento
    if new.excluida_em is distinct from old.excluida_em and auth.uid() is not null then
      if not (old.criado_por = auth.uid() or public.apura_gestor_depto(old.empresa_id, 'compras')) then
        raise exception 'Esse lançamento só pode ser excluído pelo usuário que deu entrada ou pelo gestor do departamento.';
      end if;
      new.excluida_por := case when new.excluida_em is null then null else auth.uid() end;
    else
      new.excluida_por := old.excluida_por;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists notas_arquivo_quem on public.notas_arquivo;
create trigger notas_arquivo_quem before insert or update on public.notas_arquivo
  for each row execute function public.apura_notas_arquivo_quem();

alter table public.notas_arquivo enable row level security;
drop policy if exists notas_arquivo_ver on public.notas_arquivo;
drop policy if exists notas_arquivo_mudar on public.notas_arquivo;
drop policy if exists notas_arquivo_incluir on public.notas_arquivo;
drop policy if exists notas_arquivo_alterar on public.notas_arquivo;
drop policy if exists notas_arquivo_apagar on public.notas_arquivo;
create policy notas_arquivo_ver on public.notas_arquivo for select to authenticated
  using (public.apura_pode(empresa_id, 'compras', false));
create policy notas_arquivo_incluir on public.notas_arquivo for insert to authenticated
  with check (public.apura_pode(empresa_id, 'compras', true));
create policy notas_arquivo_alterar on public.notas_arquivo for update to authenticated
  using (public.apura_pode(empresa_id, 'compras', true)) with check (public.apura_pode(empresa_id, 'compras', true));
-- apagar de vez: as mesmas regras da exclusão
create policy notas_arquivo_apagar on public.notas_arquivo for delete to authenticated
  using (public.apura_pode(empresa_id, 'compras', true) and (criado_por = auth.uid() or public.apura_gestor_depto(empresa_id, 'compras')));
revoke all on public.notas_arquivo from anon;
grant select, insert, update, delete on public.notas_arquivo to authenticated;
