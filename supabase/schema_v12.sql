-- apura. 1.10.0 — Certificado digital por empresa e Captura de notas (download pelo certificado)
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.
-- Segurança: o certificado fica criptografado (a chave de criptografia fica só no servidor, em
-- Edge Functions › Secrets: APURA_CERT_KEY). Nenhuma tabela de certificado é lida pelo navegador.

-- 1) Certificado: dados visíveis (titular, CNPJ, validade) e o arquivo criptografado (separado, sem acesso do navegador)
create table if not exists public.certificados (
  empresa_id  uuid primary key references public.empresas(id) on delete cascade,
  titular     text not null default '',
  cnpj        text not null default '',
  validade    date,
  enviado_em  timestamptz not null default now(),
  enviado_por uuid default auth.uid()
);
alter table public.certificados enable row level security;
drop policy if exists certificados_ler on public.certificados;
drop policy if exists certificados_apagar on public.certificados;
create policy certificados_ler on public.certificados for select to authenticated using (public.apura_acesso_empresa(empresa_id));
create policy certificados_apagar on public.certificados for delete to authenticated using (public.apura_acesso_empresa(empresa_id));
grant select, delete on public.certificados to authenticated;

create table if not exists public.certificados_dado (
  empresa_id uuid primary key references public.empresas(id) on delete cascade,
  dado       text not null
);
alter table public.certificados_dado enable row level security;
revoke all on public.certificados_dado from anon, authenticated;

-- 2) Notas capturadas (XML compactado, guardado por 40 dias)
create table if not exists public.notas_capturadas (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references public.empresas(id) on delete cascade,
  tipo         text not null,                 -- nfe, cte, nfse_prest, nfse_tom, saida
  chave        text not null,
  numero       text not null default '',
  emit_cnpj    text not null default '',
  emit_nome    text not null default '',
  emit_uf      text not null default '',
  dest_cnpj    text not null default '',
  emissao      date,
  competencia  text not null default '',       -- AAAA-MM
  valor        numeric not null default 0,
  situacao     text not null default 'completa', -- resumo, completa, cancelada, denegada
  manifestada  boolean not null default false,
  nao_reconhecida boolean not null default false,
  origem       text not null default 'sefaz',  -- sefaz, adn, zip
  nsu          text not null default '',
  xml_gz       text,                            -- base64 do XML compactado
  criado_em    timestamptz not null default now(),
  expira_em    date not null default (current_date + 40),
  unique (empresa_id, tipo, chave)
);
create index if not exists notas_capturadas_comp on public.notas_capturadas (empresa_id, competencia);
alter table public.notas_capturadas enable row level security;
drop policy if exists notas_cap_ler on public.notas_capturadas;
drop policy if exists notas_cap_apagar on public.notas_capturadas;
drop policy if exists notas_cap_marcar on public.notas_capturadas;
drop policy if exists notas_cap_incluir on public.notas_capturadas;
create policy notas_cap_ler on public.notas_capturadas for select to authenticated using (public.apura_acesso_empresa(empresa_id));
create policy notas_cap_apagar on public.notas_capturadas for delete to authenticated using (public.apura_acesso_empresa(empresa_id));
create policy notas_cap_marcar on public.notas_capturadas for update to authenticated using (public.apura_acesso_empresa(empresa_id)) with check (public.apura_acesso_empresa(empresa_id));
create policy notas_cap_incluir on public.notas_capturadas for insert to authenticated with check (public.apura_acesso_empresa(empresa_id)); -- .zip das saídas anexado pelo usuário
grant select, insert, update, delete on public.notas_capturadas to authenticated;

-- 3) Estado da captura (último NSU de cada serviço) e captura automática por empresa
create table if not exists public.captura_estado (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  servico    text not null,                  -- nfe, cte, nfse
  ult_nsu    text not null default '0',
  prox       timestamptz,
  ultima     timestamptz,
  resultado  text not null default '',
  primary key (empresa_id, servico)
);
alter table public.captura_estado enable row level security;
drop policy if exists captura_estado_ler on public.captura_estado;
create policy captura_estado_ler on public.captura_estado for select to authenticated using (public.apura_acesso_empresa(empresa_id));
grant select on public.captura_estado to authenticated;

create table if not exists public.captura_config (
  empresa_id  uuid primary key references public.empresas(id) on delete cascade,
  auto        boolean not null default false,
  ultima_auto date
);
alter table public.captura_config enable row level security;
drop policy if exists captura_config_todos on public.captura_config;
create policy captura_config_todos on public.captura_config for all to authenticated using (public.apura_acesso_empresa(empresa_id)) with check (public.apura_acesso_empresa(empresa_id));
grant select, insert, update, delete on public.captura_config to authenticated;

-- 4) Segredo do agendamento (gerado aqui; nunca sai do banco)
create table if not exists public.apura_priv (chave text primary key, valor text not null);
alter table public.apura_priv enable row level security;
revoke all on public.apura_priv from anon, authenticated;
insert into public.apura_priv (chave, valor) values ('cron', md5(random()::text || clock_timestamp()::text) || md5(random()::text || clock_timestamp()::text))
  on conflict (chave) do nothing;

create or replace function public.apura_cap_ok(p_segredo text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_segredo is not null and exists (select 1 from public.apura_priv where chave = 'cron' and valor = p_segredo);
$$;

-- salvar o certificado (chamado pelo servidor com o login do usuário)
create or replace function public.apura_cert_salvar(p_empresa uuid, p_meta jsonb, p_dado text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  insert into public.certificados (empresa_id, titular, cnpj, validade, enviado_em, enviado_por)
    values (p_empresa, coalesce(p_meta->>'titular',''), coalesce(p_meta->>'cnpj',''), (p_meta->>'validade')::date, now(), auth.uid())
    on conflict (empresa_id) do update set titular = excluded.titular, cnpj = excluded.cnpj, validade = excluded.validade, enviado_em = now(), enviado_por = auth.uid();
  insert into public.certificados_dado (empresa_id, dado) values (p_empresa, p_dado)
    on conflict (empresa_id) do update set dado = excluded.dado;
end $$;

create or replace function public.apura_cert_remover(p_empresa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  delete from public.certificados_dado where empresa_id = p_empresa;
  delete from public.certificados where empresa_id = p_empresa;
end $$;

-- carregar o necessário para capturar (usuário com acesso à empresa, ou o agendamento com o segredo)
create or replace function public.apura_cap_carregar(p_empresa uuid, p_segredo text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.apura_cap_ok(p_segredo) or public.apura_acesso_empresa(p_empresa)) then raise exception 'Sem acesso a esta empresa'; end if;
  select jsonb_build_object(
    'cnpj', e.cnpj, 'uf', e.uf, 'razao', e.razao,
    'dado', (select dado from public.certificados_dado where empresa_id = e.id),
    'estado', coalesce((select jsonb_object_agg(servico, jsonb_build_object('ult_nsu', ult_nsu, 'prox', prox)) from public.captura_estado where empresa_id = e.id), '{}'::jsonb),
    'pendentes', coalesce((select jsonb_agg(chave) from (select chave from public.notas_capturadas where empresa_id = e.id and tipo = 'nfe' and situacao = 'resumo' and not manifestada order by criado_em limit 20) x), '[]'::jsonb),
    'semXml', coalesce((select jsonb_agg(chave) from (select chave from public.notas_capturadas where empresa_id = e.id and tipo = 'nfe' and situacao = 'resumo' and manifestada order by criado_em limit 20) y), '[]'::jsonb))
  into r from public.empresas e where e.id = p_empresa;
  return r;
end $$;

-- gravar o resultado da captura
create or replace function public.apura_cap_gravar(p_empresa uuid, p_notas jsonb, p_estado jsonb, p_segredo text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.apura_cap_ok(p_segredo) or public.apura_acesso_empresa(p_empresa)) then raise exception 'Sem acesso a esta empresa'; end if;
  insert into public.notas_capturadas as n (empresa_id, tipo, chave, numero, emit_cnpj, emit_nome, emit_uf, dest_cnpj, emissao, competencia, valor, situacao, manifestada, origem, nsu, xml_gz)
    select p_empresa, x.tipo, x.chave, coalesce(x.numero,''), coalesce(x.emit_cnpj,''), coalesce(x.emit_nome,''), coalesce(x.emit_uf,''), coalesce(x.dest_cnpj,''),
           x.emissao, coalesce(x.competencia,''), coalesce(x.valor,0), coalesce(x.situacao,'completa'), coalesce(x.manifestada,false), coalesce(x.origem,'sefaz'), coalesce(x.nsu,''), x.xml_gz
    from jsonb_to_recordset(coalesce(p_notas,'[]'::jsonb)) as x(tipo text, chave text, numero text, emit_cnpj text, emit_nome text, emit_uf text, dest_cnpj text, emissao date, competencia text, valor numeric, situacao text, manifestada boolean, origem text, nsu text, xml_gz text)
    where x.chave is not null and x.chave <> ''
  on conflict (empresa_id, tipo, chave) do update set
    numero = case when excluded.numero <> '' then excluded.numero else n.numero end,
    emit_cnpj = case when excluded.emit_cnpj <> '' then excluded.emit_cnpj else n.emit_cnpj end,
    emit_nome = case when excluded.emit_nome <> '' then excluded.emit_nome else n.emit_nome end,
    emit_uf = case when excluded.emit_uf <> '' then excluded.emit_uf else n.emit_uf end,
    dest_cnpj = case when excluded.dest_cnpj <> '' then excluded.dest_cnpj else n.dest_cnpj end,
    emissao = coalesce(excluded.emissao, n.emissao),
    competencia = case when excluded.competencia <> '' then excluded.competencia else n.competencia end,
    valor = case when excluded.valor <> 0 then excluded.valor else n.valor end,
    situacao = case when n.situacao in ('cancelada','denegada') then n.situacao when excluded.situacao in ('cancelada','denegada') then excluded.situacao
                    when excluded.situacao = 'completa' or n.situacao = 'completa' then 'completa' else excluded.situacao end,
    manifestada = n.manifestada or excluded.manifestada,
    xml_gz = coalesce(excluded.xml_gz, n.xml_gz);
  insert into public.captura_estado as s (empresa_id, servico, ult_nsu, prox, ultima, resultado)
    select p_empresa, k, coalesce(v->>'ult_nsu','0'), nullif(v->>'prox','')::timestamptz, now(), coalesce(v->>'resultado','')
    from jsonb_each(coalesce(p_estado,'{}'::jsonb)) as t(k, v)
  on conflict (empresa_id, servico) do update set ult_nsu = excluded.ult_nsu, prox = excluded.prox, ultima = now(), resultado = excluded.resultado;
end $$;

-- marcar manifestação (ciência) feita
create or replace function public.apura_cap_manifestadas(p_empresa uuid, p_chaves jsonb, p_segredo text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.apura_cap_ok(p_segredo) or public.apura_acesso_empresa(p_empresa)) then raise exception 'Sem acesso a esta empresa'; end if;
  update public.notas_capturadas set manifestada = true where empresa_id = p_empresa and tipo = 'nfe' and chave in (select jsonb_array_elements_text(p_chaves));
end $$;

-- fila da captura automática (cada empresa uma vez por dia)
create or replace function public.apura_cap_fila(p_segredo text, p_limite int default 5) returns setof uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_cap_ok(p_segredo) then raise exception 'Segredo inválido'; end if;
  return query
    update public.captura_config c set ultima_auto = current_date
    where c.empresa_id in (select c2.empresa_id from public.captura_config c2 join public.certificados_dado d on d.empresa_id = c2.empresa_id
                           where c2.auto and (c2.ultima_auto is null or c2.ultima_auto < current_date) limit p_limite)
    returning c.empresa_id;
end $$;

-- espaço usado (Área Mestre)
create or replace function public.apura_uso_captura() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_is_admin() then raise exception 'Somente o administrador'; end if;
  return jsonb_build_object('notas', (select count(*) from public.notas_capturadas), 'bytes', pg_total_relation_size('public.notas_capturadas'), 'banco', pg_database_size(current_database()));
end $$;

grant execute on function public.apura_cert_salvar(uuid, jsonb, text) to authenticated;
grant execute on function public.apura_cert_remover(uuid) to authenticated;
grant execute on function public.apura_cap_carregar(uuid, text) to anon, authenticated;
grant execute on function public.apura_cap_gravar(uuid, jsonb, jsonb, text) to anon, authenticated;
grant execute on function public.apura_cap_manifestadas(uuid, jsonb, text) to anon, authenticated;
grant execute on function public.apura_cap_fila(text, int) to anon, authenticated;
grant execute on function public.apura_uso_captura() to authenticated;

-- 5) Agendamentos: captura automática de madrugada (2h às 4h50, horário de Brasília) e limpeza dos XMLs vencidos
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('apura-captura-auto', '*/10 5-7 * * *', $cron$
  select net.http_post(
    url := 'https://pwtwbhizfgkxmiwzjjgc.supabase.co/functions/v1/apura-captura',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-apura-cron', (select valor from public.apura_priv where chave = 'cron')),
    body := '{"acao":"auto"}'::jsonb)
$cron$);
select cron.schedule('apura-captura-limpeza', '30 8 * * *', $cron$ delete from public.notas_capturadas where expira_em < current_date $cron$);

notify pgrst, 'reload schema';
