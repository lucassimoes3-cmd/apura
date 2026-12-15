-- apura. 1.8.0 — Compras (histórico de preços), arquivos TXT guardados (3 competências) e departamento Compras
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.

-- 1) Histórico de preços (alimentado pelos XMLs e SPEDs importados nos módulos)
create table if not exists public.precos (
  id            uuid primary key default gen_random_uuid(),
  owner         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  competencia   date not null,
  data          date,
  chave_prod    text not null,            -- GTIN ou NCM + nome limpo
  descricao     text not null default '', -- descrição limpa
  original      text not null default '', -- descrição como veio na nota
  ncm           text not null default '',
  gtin          text not null default '',
  unidade       text not null default '',
  fornecedor    text not null default '',
  fornecedor_cnpj text not null default '',
  uf            text not null default '',
  quantidade    numeric not null default 0,
  valor_unit    numeric not null default 0,
  origem        text not null default '',  -- fronteira, sped, auditoria, compras
  chave_nota    text not null default '',
  criado_em     timestamptz not null default now()
);
create unique index if not exists precos_unico on public.precos (empresa_id, chave_nota, chave_prod);
create index if not exists precos_emp_prod on public.precos (empresa_id, chave_prod, data);
alter table public.precos enable row level security;
drop policy if exists precos_all on public.precos;
create policy precos_all on public.precos for all to authenticated
  using (public.apura_acesso_empresa(empresa_id)) with check (public.apura_acesso_empresa(empresa_id));
grant select, insert, update, delete on public.precos to authenticated;

-- 2) Arquivos TXT guardados (SPED Fiscal e Contribuições, compactados, últimas 3 competências)
insert into storage.buckets (id, name, public, file_size_limit)
  values ('arquivos', 'arquivos', false, 52428800)
  on conflict (id) do nothing;
drop policy if exists arquivos_ler on storage.objects;
drop policy if exists arquivos_enviar on storage.objects;
drop policy if exists arquivos_atualizar on storage.objects;
drop policy if exists arquivos_apagar on storage.objects;
create policy arquivos_ler on storage.objects for select to authenticated
  using (bucket_id = 'arquivos' and public.apura_acesso_empresa_txt((storage.foldername(name))[1]));
create policy arquivos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'arquivos' and public.apura_acesso_empresa_txt((storage.foldername(name))[1]));
create policy arquivos_atualizar on storage.objects for update to authenticated
  using (bucket_id = 'arquivos' and public.apura_acesso_empresa_txt((storage.foldername(name))[1]));
create policy arquivos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'arquivos' and public.apura_acesso_empresa_txt((storage.foldername(name))[1]));

-- 3) Regras da Biblioteca fiscal aprovadas pelo Mestre (viram automáticas)
insert into public.parametros (chave, valor, descricao)
  values ('biblioteca_aprovadas', '[]'::jsonb, 'Regras da Biblioteca fiscal aprovadas pelo Mestre (passam a ser automáticas)')
  on conflict (chave) do nothing;

notify pgrst, 'reload schema';
