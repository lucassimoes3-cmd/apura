-- apura. — schema v9 (versão 1.7.0): departamentos e perfil fiscal da empresa
-- Rode uma vez no SQL Editor do Supabase.

-- em quais departamentos a empresa aparece (vazio = nos dois)
alter table public.empresas add column if not exists departamentos text[] not null default '{}';
-- perfil fiscal para as análises (Auditoria e SPED): CNAEs, regimes, o que compra e vende, transferências etc.
alter table public.empresas add column if not exists perfil_fiscal jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
