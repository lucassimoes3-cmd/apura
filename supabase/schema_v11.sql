-- apura. 1.9.0 — Ferramentas rápidas (trabalhos avulsos, sem cadastrar empresa)
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.
-- (Matriz/filial e escolhas do "Consertar erros" ficam no perfil da empresa: não precisam de coluna nova.)

-- 1) Trabalhos avulsos: cada usuário vê só os seus
create table if not exists public.avulsos (
  id           uuid primary key default gen_random_uuid(),
  owner        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ferramenta   text not null,                 -- conserto_fiscal, conserto_contrib, auditoria, nfse, simulador
  titulo       text not null default '',
  razao        text not null default '',
  cnpj         text not null default '',
  competencia  date,
  resultado    jsonb not null default '{}'::jsonb,
  criado_em    timestamptz not null default now()
);
create index if not exists avulsos_owner_idx on public.avulsos (owner, criado_em desc);
alter table public.avulsos enable row level security;
drop policy if exists avulsos_dono on public.avulsos;
create policy avulsos_dono on public.avulsos for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
grant select, insert, update, delete on public.avulsos to authenticated;

-- 2) Arquivos dos avulsos no mesmo bucket 'arquivos', na pasta av_<usuário>
drop policy if exists arquivos_av_ler on storage.objects;
drop policy if exists arquivos_av_enviar on storage.objects;
drop policy if exists arquivos_av_atualizar on storage.objects;
drop policy if exists arquivos_av_apagar on storage.objects;
create policy arquivos_av_ler on storage.objects for select to authenticated
  using (bucket_id = 'arquivos' and (storage.foldername(name))[1] = 'av_' || auth.uid()::text);
create policy arquivos_av_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'arquivos' and (storage.foldername(name))[1] = 'av_' || auth.uid()::text);
create policy arquivos_av_atualizar on storage.objects for update to authenticated
  using (bucket_id = 'arquivos' and (storage.foldername(name))[1] = 'av_' || auth.uid()::text);
create policy arquivos_av_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'arquivos' and (storage.foldername(name))[1] = 'av_' || auth.uid()::text);

notify pgrst, 'reload schema';
