-- apura. 1.10.2 — captura automática de madrugada roda no servidor de São Paulo
-- Rode uma vez no SQL Editor do Supabase. Só troca o agendamento (mesmo nome, mesmo horário).
select cron.schedule('apura-captura-auto', '*/10 5-7 * * *', $cron$
  select net.http_post(
    url := 'https://pwtwbhizfgkxmiwzjjgc.supabase.co/functions/v1/apura-captura',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-region', 'sa-east-1', 'x-apura-cron', (select valor from public.apura_priv where chave = 'cron')),
    body := '{"acao":"auto"}'::jsonb)
$cron$);
