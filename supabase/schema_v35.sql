-- apura. 1.31 — notas de serviço emitidas pela empresa (histórico permanente) e faturamento no app do cliente.
-- Rode uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.
--
-- nfse_emitidas guarda cada NFS-e em que a empresa é a PRESTADORA, venha de onde vier:
--   'apura'     emitida pelo apura. (aprovada pelo escritório ou automática)
--   'captura'   baixada do Ambiente de Dados Nacional pela captura (emitidas fora do apura.)
--   'importada' XML enviado pelo escritório (notas antigas)
-- A captura apaga as notas dela depois de 40 dias; aqui elas ficam (com o XML) para o cliente ver e para o faturamento.

create table if not exists public.nfse_emitidas (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references public.empresas(id) on delete cascade,
  chave        text not null,
  numero       text,
  emissao      date,
  competencia  text,                    -- AAAA-MM
  tomador_doc  text,
  tomador_nome text,
  valor        numeric not null default 0,
  situacao     text not null default 'ok' check (situacao in ('ok', 'cancelada')),
  origem       text not null default 'importada' check (origem in ('apura', 'captura', 'importada')),
  item_id      uuid,
  xml_gz       text,
  xml_path     text,
  criado_em    timestamptz not null default now(),
  unique (empresa_id, chave)
);
create index if not exists nfse_emitidas_comp on public.nfse_emitidas (empresa_id, competencia);
alter table public.nfse_emitidas enable row level security;
revoke all on public.nfse_emitidas from anon;
drop policy if exists nfse_emitidas_escritorio on public.nfse_emitidas;
create policy nfse_emitidas_escritorio on public.nfse_emitidas for all to authenticated
  using (public.apura_acesso_empresa(empresa_id)) with check (public.apura_acesso_empresa(empresa_id));

-- notas emitidas pelo apura.: o pedido do app com a NFS-e autorizada entra sozinho (e sai do faturamento ao cancelar)
create or replace function public.apura_nfse_emitidas_do_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare d jsonb := new.dados; v_ch text := new.dados->'nf'->>'chave';
begin
  if new.tipo <> 'nota' or coalesce(v_ch, '') = '' or coalesce((d->'nf'->>'amb'), '1') = '2' then return new; end if;
  insert into public.nfse_emitidas (empresa_id, chave, numero, emissao, competencia, tomador_doc, tomador_nome, valor, situacao, origem, item_id, xml_path)
  values (new.empresa_id, v_ch, d->'nf'->>'num',
    coalesce(nullif(d->'nf'->>'emissao', '')::date, current_date),
    left(coalesce(nullif(d->>'data', ''), d->'nf'->>'emissao', current_date::text), 7),
    regexp_replace(coalesce(d->'tomador'->>'doc', ''), '\D', '', 'g'), d->'tomador'->>'nome',
    coalesce(nullif(d->'nf'->>'total', '')::numeric, nullif(d->>'total', '')::numeric, 0),
    case when d->'cancelada' is not null then 'cancelada' else 'ok' end, 'apura', new.id, d->'xml'->>'a')
  on conflict (empresa_id, chave) do update set
    situacao = case when excluded.situacao = 'cancelada' then 'cancelada' else public.nfse_emitidas.situacao end,
    item_id = coalesce(public.nfse_emitidas.item_id, excluded.item_id),
    xml_path = coalesce(public.nfse_emitidas.xml_path, excluded.xml_path),
    tomador_nome = coalesce(public.nfse_emitidas.tomador_nome, excluded.tomador_nome);
  return new;
exception when others then
  return new; -- o faturamento nunca impede salvar o pedido
end $$;
drop trigger if exists nfse_emitidas_do_item on public.cliente_itens;
create trigger nfse_emitidas_do_item after insert or update of dados on public.cliente_itens
  for each row execute function public.apura_nfse_emitidas_do_item();

-- notas emitidas fora do apura.: a captura do Ambiente Nacional (tipo nfse_prest) copia para cá; o evento de cancelamento marca a nota
create or replace function public.apura_nfse_emitidas_da_captura() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tipo <> 'nfse_prest' or coalesce(new.chave, '') = '' then return new; end if;
  if new.situacao = 'cancelada' then
    update public.nfse_emitidas set situacao = 'cancelada' where empresa_id = new.empresa_id and chave = new.chave;
    return new;
  end if;
  insert into public.nfse_emitidas (empresa_id, chave, numero, emissao, competencia, tomador_doc, valor, origem, xml_gz)
  values (new.empresa_id, new.chave, new.numero, new.emissao, coalesce(new.competencia, to_char(new.emissao, 'YYYY-MM')), new.dest_cnpj, coalesce(new.valor, 0), 'captura', new.xml_gz)
  on conflict (empresa_id, chave) do update set xml_gz = coalesce(public.nfse_emitidas.xml_gz, excluded.xml_gz), numero = coalesce(public.nfse_emitidas.numero, excluded.numero);
  return new;
exception when others then
  return new; -- o faturamento nunca impede a captura
end $$;
drop trigger if exists nfse_emitidas_da_captura on public.notas_capturadas;
create trigger nfse_emitidas_da_captura after insert or update of situacao, xml_gz on public.notas_capturadas
  for each row execute function public.apura_nfse_emitidas_da_captura();

-- o que a captura já trouxe (ainda guardado) entra agora
insert into public.nfse_emitidas (empresa_id, chave, numero, emissao, competencia, tomador_doc, valor, origem, xml_gz)
select n.empresa_id, n.chave, n.numero, n.emissao, coalesce(n.competencia, to_char(n.emissao, 'YYYY-MM')), n.dest_cnpj, coalesce(n.valor, 0), 'captura', n.xml_gz
  from public.notas_capturadas n where n.tipo = 'nfse_prest' and coalesce(n.chave, '') <> '' and coalesce(n.situacao, '') <> 'cancelada'
on conflict (empresa_id, chave) do nothing;
-- e as emitidas pelo apura. (produção) que já existem
insert into public.nfse_emitidas (empresa_id, chave, numero, emissao, competencia, tomador_doc, tomador_nome, valor, situacao, origem, item_id, xml_path)
select i.empresa_id, i.dados->'nf'->>'chave', i.dados->'nf'->>'num', coalesce(case when i.dados->'nf'->>'emissao' ~ '^\d{4}-\d{2}-\d{2}' then left(i.dados->'nf'->>'emissao', 10)::date end, i.criado_em::date),
  left(coalesce(nullif(i.dados->>'data', ''), i.dados->'nf'->>'emissao', i.criado_em::date::text), 7),
  regexp_replace(coalesce(i.dados->'tomador'->>'doc', ''), '\D', '', 'g'), i.dados->'tomador'->>'nome',
  coalesce(case when i.dados->'nf'->>'total' ~ '^[0-9.]+$' then (i.dados->'nf'->>'total')::numeric end, case when i.dados->>'total' ~ '^[0-9.]+$' then (i.dados->>'total')::numeric end, 0),
  case when i.dados->'cancelada' is not null then 'cancelada' else 'ok' end, 'apura', i.id, i.dados->'xml'->>'a'
  from public.cliente_itens i where i.tipo = 'nota' and coalesce(i.dados->'nf'->>'chave', '') <> '' and coalesce(i.dados->'nf'->>'amb', '1') <> '2'
on conflict (empresa_id, chave) do nothing;

-- notas antigas enviadas pelo escritório (XML lido no navegador): só da própria empresa como prestadora
create or replace function public.apura_nfse_importar(p_empresa uuid, p_notas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n jsonb; v_cnpj text; novas int := 0; repetidas int := 0; outras int := 0;
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  if jsonb_typeof(p_notas) <> 'array' or jsonb_array_length(p_notas) > 500 then raise exception 'Envie até 500 notas por vez'; end if;
  select regexp_replace(coalesce(cnpj, ''), '\D', '', 'g') into v_cnpj from public.empresas where id = p_empresa;
  for n in select * from jsonb_array_elements(p_notas) loop
    if regexp_replace(coalesce(n->>'prest', ''), '\D', '', 'g') <> v_cnpj or coalesce(n->>'chave', '') = '' then outras := outras + 1; continue; end if;
    insert into public.nfse_emitidas (empresa_id, chave, numero, emissao, competencia, tomador_doc, tomador_nome, valor, situacao, origem, xml_gz)
    values (p_empresa, n->>'chave', n->>'numero', nullif(n->>'emissao', '')::date, left(coalesce(nullif(n->>'competencia', ''), n->>'emissao'), 7),
      regexp_replace(coalesce(n->>'tomador_doc', ''), '\D', '', 'g'), left(n->>'tomador_nome', 160), coalesce(nullif(n->>'valor', '')::numeric, 0),
      case when n->>'situacao' = 'cancelada' then 'cancelada' else 'ok' end, 'importada', left(n->>'xml_gz', 400000))
    on conflict (empresa_id, chave) do nothing;
    if found then novas := novas + 1; else repetidas := repetidas + 1; end if;
  end loop;
  return jsonb_build_object('novas', novas, 'repetidas', repetidas, 'outras', outras);
end $$;

-- faturamento do mês e dos 12 meses: a receita da apuração do Simples (quando o escritório já fechou o mês) ou a soma das NFS-e emitidas
create or replace function public.apura_faturamento_dados(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb; ap jsonb; nf jsonb; e record;
begin
  select id, regime, perfil_fiscal into e from public.empresas where id = p_empresa;
  select a.dados into cfg from public.apuracoes a where a.empresa_id = p_empresa and a.dados->>'modulo' = 'simples_config' order by a.atualizado_em desc nulls last limit 1;
  select coalesce(jsonb_object_agg(to_char(a.competencia, 'YYYY-MM'), (a.resultado->>'receitaMes')::numeric), '{}'::jsonb) into ap
    from public.apuracoes a where a.empresa_id = p_empresa and a.dados->>'modulo' = 'simples' and a.status = 'concluida' and jsonb_typeof(a.resultado->'receitaMes') = 'number';
  select coalesce(jsonb_object_agg(x.competencia, jsonb_build_object('total', x.total, 'notas', x.n)), '{}'::jsonb) into nf
    from (select competencia, sum(valor) as total, count(*) as n from public.nfse_emitidas where empresa_id = p_empresa and situacao = 'ok' and competencia is not null group by competencia) x;
  return jsonb_build_object('regime', e.regime, 'anexo', coalesce(cfg->>'anexoServico', 'III'), 'inicio', coalesce(cfg->>'inicio', ''),
    'historico', coalesce(cfg->'historico', '{}'::jsonb), 'apurado', ap, 'nfse', nf);
end $$;

-- cliente: faturamento e a lista de notas emitidas (sem o XML)
create or replace function public.apura_cli_faturamento(emp uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.apura_cli_acesso(emp) is null then raise exception 'Sem acesso a esta empresa'; end if;
  return public.apura_faturamento_dados(emp) || jsonb_build_object('notas', coalesce((select jsonb_agg(jsonb_build_object('chave', n.chave, 'numero', n.numero, 'emissao', n.emissao, 'competencia', n.competencia,
      'tomador_doc', n.tomador_doc, 'tomador_nome', n.tomador_nome, 'valor', n.valor, 'situacao', n.situacao, 'origem', n.origem, 'item_id', n.item_id, 'tem_xml', (n.xml_gz is not null or n.xml_path is not null))
      order by n.emissao desc nulls last, n.numero desc) from (select * from public.nfse_emitidas where empresa_id = emp order by emissao desc nulls last limit 600) n), '[]'::jsonb));
end $$;
create or replace function public.apura_faturamento(p_empresa uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  return public.apura_faturamento_dados(p_empresa);
end $$;
-- cliente: XML de uma nota emitida (o PDF é montado no app a partir dele)
create or replace function public.apura_cli_nfse_xml(emp uuid, p_chave text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.apura_cli_acesso(emp) is null then raise exception 'Sem acesso a esta empresa'; end if;
  return (select jsonb_build_object('xml_gz', n.xml_gz, 'xml_path', n.xml_path) from public.nfse_emitidas n where n.empresa_id = emp and n.chave = p_chave);
end $$;

revoke all on function public.apura_nfse_emitidas_do_item(), public.apura_nfse_emitidas_da_captura(), public.apura_faturamento_dados(uuid) from public, anon, authenticated;
revoke all on function public.apura_nfse_importar(uuid, jsonb), public.apura_cli_faturamento(uuid), public.apura_faturamento(uuid), public.apura_cli_nfse_xml(uuid, text) from public, anon;
grant execute on function public.apura_nfse_importar(uuid, jsonb), public.apura_cli_faturamento(uuid), public.apura_faturamento(uuid), public.apura_cli_nfse_xml(uuid, text) to authenticated;
