-- apura. 1.11.0 — NF-e e CT-e pela função do Netlify (a SEFAZ não aceita o servidor do Supabase)
-- Rode uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.

-- 1) controle da captura automática da SEFAZ (em partes, de madrugada)
alter table public.captura_config add column if not exists sefaz_dia date;
alter table public.captura_config add column if not exists sefaz_trava timestamptz;

-- próxima empresa da madrugada para NF-e/CT-e (uma por vez; a trava evita duas chamadas na mesma empresa)
create or replace function public.apura_sefaz_fila(p_segredo text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.apura_cap_ok(p_segredo) then raise exception 'Segredo inválido'; end if;
  update public.captura_config c set sefaz_trava = now()
  where c.empresa_id = (select c2.empresa_id from public.captura_config c2 join public.certificados_dado d on d.empresa_id = c2.empresa_id
                        where c2.auto and (c2.sefaz_dia is null or c2.sefaz_dia < current_date)
                          and (c2.sefaz_trava is null or c2.sefaz_trava < now() - interval '2 minutes')
                        order by c2.sefaz_trava nulls first limit 1)
  returning c.empresa_id into v;
  return v;
end $$;

-- fim de uma parte: se terminou, a empresa só volta amanhã
create or replace function public.apura_sefaz_fim(p_segredo text, p_empresa uuid, p_terminou boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_cap_ok(p_segredo) then raise exception 'Segredo inválido'; end if;
  update public.captura_config set sefaz_trava = null, sefaz_dia = case when p_terminou then current_date else sefaz_dia end where empresa_id = p_empresa;
end $$;

-- 2) contador de uso da função do Netlify (Área Mestre)
create table if not exists public.sefaz_uso (dia date primary key, chamadas int not null default 0, ms bigint not null default 0);
alter table public.sefaz_uso enable row level security;

create or replace function public.apura_sefaz_conta(p_ms int, p_segredo text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.apura_cap_ok(p_segredo) or auth.uid() is not null) then return; end if;
  insert into public.sefaz_uso as u (dia, chamadas, ms) values ((now() at time zone 'America/Sao_Paulo')::date, 1, greatest(coalesce(p_ms, 0), 0))
  on conflict (dia) do update set chamadas = u.chamadas + 1, ms = u.ms + excluded.ms;
end $$;

create or replace function public.apura_uso_captura() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_is_admin() then raise exception 'Somente o administrador'; end if;
  return jsonb_build_object('notas', (select count(*) from public.notas_capturadas), 'bytes', pg_total_relation_size('public.notas_capturadas'), 'banco', pg_database_size(current_database()),
    'sefaz_chamadas', (select coalesce(sum(chamadas), 0) from public.sefaz_uso where dia >= date_trunc('month', now() at time zone 'America/Sao_Paulo')::date),
    'sefaz_ms', (select coalesce(sum(ms), 0) from public.sefaz_uso where dia >= date_trunc('month', now() at time zone 'America/Sao_Paulo')::date));
end $$;

grant execute on function public.apura_sefaz_fila(text) to anon, authenticated;
grant execute on function public.apura_sefaz_fim(text, uuid, boolean) to anon, authenticated;
grant execute on function public.apura_sefaz_conta(int, text) to anon, authenticated;

-- 3) madrugada (2h às 4h59, horário de Brasília): NF-e e CT-e pelo Netlify a cada minuto; NFS-e continua pelo Supabase
select cron.schedule('apura-sefaz-auto', '* 5-7 * * *', $cron$
  select net.http_post(
    url := 'https://apuraweb.com.br/.netlify/functions/apura-sefaz',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-apura-cron', (select valor from public.apura_priv where chave = 'cron')),
    body := '{"acao":"auto"}'::jsonb,
    timeout_milliseconds := 15000)
$cron$);

notify pgrst, 'reload schema';
