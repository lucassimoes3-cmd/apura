-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v24 (versão 1.25.1)
-- Convite do cliente com link curto (apuraweb.com.br/c/XXXXXXXX).
-- Só ACRESCENTA. Pode rodar mais de uma vez. Rode DEPOIS do schema_v23.sql.
-- =====================================================================

-- link curto → convite (gravado só pela função apura-convite, no servidor)
create table if not exists public.cliente_convites (
  codigo     text primary key check (codigo ~ '^[A-Za-z0-9]{8,16}$'),
  token_hash text not null,
  tipo       text not null check (tipo in ('c', 's')),
  endereco   text not null default '',
  criado_em  timestamptz not null default now(),
  expira_em  timestamptz not null default now() + interval '1 day'
);
alter table public.cliente_convites enable row level security;
revoke all on public.cliente_convites from anon, authenticated;

-- o cliente abre o link curto: devolve o convite (só enquanto vale)
create or replace function public.apura_convite_resgatar(p_codigo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare c public.cliente_convites;
begin
  select * into c from public.cliente_convites where codigo = p_codigo and expira_em > now();
  if c.codigo is null then return null; end if;
  return json_build_object('token', c.token_hash, 'tipo', c.tipo, 'endereco', c.endereco);
end $$;
revoke all on function public.apura_convite_resgatar(text) from public;
grant execute on function public.apura_convite_resgatar(text) to anon, authenticated;

-- limpeza: convites vencidos há mais de 7 dias
delete from public.cliente_convites where expira_em < now() - interval '7 days';
