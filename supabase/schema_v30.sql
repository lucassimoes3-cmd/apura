-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v30 (versão 1.29.2)
-- CNPJ do escritório, usado no cabeçalho dos relatórios (logo, nome e CNPJ).
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v29.sql.
-- =====================================================================
alter table public.escritorios add column if not exists cnpj text not null default '';
alter table public.escritorios drop constraint if exists escritorios_cnpj_check;
alter table public.escritorios add constraint escritorios_cnpj_check check (cnpj = '' or cnpj ~ '^[0-9]{14}$');
