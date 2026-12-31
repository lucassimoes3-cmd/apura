-- apura. 1.31 — cliente que já tem login no apura. (por outro escritório): o acesso novo é só liberado, sem convite.
-- Rode uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.
-- Responde só "tem login" ou "não tem" para o e-mail de um acesso do próprio escritório (nada além disso).
create or replace function public.apura_cliente_tem_login(aid uuid) returns boolean
language plpgsql stable security definer set search_path = public, auth as $$
declare a public.cliente_acessos;
begin
  select * into a from public.cliente_acessos where id = aid;
  if a.id is null or not public.apura_no_escritorio(a.escritorio_id) then raise exception 'Sem permissão'; end if;
  if a.user_id is not null then return true; end if;
  return exists (select 1 from auth.users u where lower(u.email) = lower(a.email) and u.email_confirmed_at is not null);
end $$;
revoke all on function public.apura_cliente_tem_login(uuid) from public, anon;
grant execute on function public.apura_cliente_tem_login(uuid) to authenticated;
