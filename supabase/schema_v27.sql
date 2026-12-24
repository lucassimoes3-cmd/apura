-- apura. 1.28.0 · Área do Cliente: holerites, processos, boas-vindas, leitura dos comunicados e lembrete de guia não paga
-- Rode no Supabase (SQL Editor) uma vez. Pode rodar de novo sem problema.

-- 1) novos tipos de item: holerite (DP) e processo (acompanhamento com etapas)
alter table public.cliente_itens drop constraint if exists cliente_itens_tipo_check;
alter table public.cliente_itens add constraint cliente_itens_tipo_check
  check (tipo in ('guia', 'honorario', 'comunicado', 'solicitacao', 'recebido', 'arquivo', 'parcelamento', 'pedido', 'nota', 'certidao', 'holerite', 'processo'));

-- 2) mensagem de boas-vindas do escritório (aparece no primeiro acesso e em "Sobre o escritório")
alter table public.cliente_marca add column if not exists boas_vindas text not null default '' check (length(boas_vindas) <= 1500);
create or replace function public.apura_cliente_marca_boasvindas(esc uuid, p_txt text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  insert into public.cliente_marca (escritorio_id, boas_vindas) values (esc, left(coalesce(p_txt, ''), 1500))
  on conflict (escritorio_id) do update set boas_vindas = excluded.boas_vindas, atualizado_em = now();
end $$;

create or replace function public.apura_cliente_marca(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.apura_no_escritorio(esc) or exists (select 1 from public.cliente_acessos where escritorio_id = esc and user_id = auth.uid() and ativo)) then
    raise exception 'Sem acesso a este escritório';
  end if;
  return (select json_build_object('logo', logo, 'paleta', paleta, 'nome', nome, 'endereco', endereco, 'pix', pix, 'horario', horario, 'boas_vindas', boas_vindas) from public.cliente_marca where escritorio_id = esc);
end $$;

create or replace function public.apura_cliente_eu() returns json
language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(auth.email(), ''));
begin
  if auth.uid() is null then return '[]'::json; end if;
  if em <> '' then
    update public.cliente_acessos set user_id = auth.uid(), vinculado_em = now() where user_id is null and lower(email) = em and ativo;
  end if;
  return coalesce((select json_agg(json_build_object(
      'id', a.id, 'nome', a.nome, 'escritorio_id', a.escritorio_id, 'escritorio', coalesce(nullif(m.nome, ''), s.nome),
      'logo', coalesce(m.logo, ''), 'paleta', coalesce(m.paleta, 'azul'), 'endereco', m.endereco, 'horario', coalesce(m.horario, '{}'::jsonb), 'boas_vindas', coalesce(m.boas_vindas, ''),
      'empresas', coalesce((select json_agg(json_build_object('id', e.id, 'razao', e.razao, 'estabelecimento', e.estabelecimento, 'cnpj', e.cnpj, 'regime', e.regime) order by e.cnpj)
                             from public.empresas e where e.id = any(a.empresas) and e.juntada_com is null), '[]'::json)))
    from public.cliente_acessos a join public.escritorios s on s.id = a.escritorio_id left join public.cliente_marca m on m.escritorio_id = a.escritorio_id
   where a.user_id = auth.uid() and a.ativo), '[]'::json);
end $$;

-- 3) o app do cliente recebe também o regime da empresa (o Simulador do Simples só aparece para quem é do Simples)
create or replace function public.apura_cli_meus(emp uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare ac uuid := public.apura_cli_acesso(emp); esc uuid;
begin
  if ac is null then raise exception 'Sem acesso a esta empresa'; end if;
  select escritorio_id into esc from public.cliente_acessos where id = ac;
  return json_build_object(
    'itens', coalesce((select json_agg(json_build_object('id', i.id, 'tipo', i.tipo, 'titulo', i.titulo, 'texto', i.texto, 'comp', i.comp, 'venc', i.venc, 'valor', i.valor,
        'dados', i.dados, 'arquivo', i.arquivo, 'arquivo_nome', i.arquivo_nome, 'status', i.status, 'pago_em', i.pago_em, 'resposta_nome', i.resposta_nome,
        'resposta_arquivo', case when i.do_cliente or i.tipo in ('guia', 'honorario', 'solicitacao') then i.resposta_arquivo else '' end,
        'respondido_em', i.respondido_em, 'criado_em', i.criado_em, 'do_cliente', i.do_cliente,
        'visto', exists (select 1 from public.cliente_vistos v where v.item_id = i.id and v.user_id = auth.uid()))
        order by coalesce(i.venc::timestamptz, i.criado_em) desc)
      from public.cliente_itens i
     where i.escritorio_id = esc and (i.empresa_id = emp or (i.tipo = 'comunicado' and (i.destino is null or ac = any(i.destino))))), '[]'::json),
    'agenda', coalesce((select json_agg(json_build_object('chave', a.chave, 'titulo', a.titulo, 'dia', a.dia) order by a.dia) from public.cliente_agenda a where a.empresa_id = emp), '[]'::json),
    'empresa', (select json_build_object('uf', e.uf, 'cidade', coalesce(e.perfil_fiscal->>'cidade', ''), 'alvara', e.perfil_fiscal->'alvara', 'regime', e.regime) from public.empresas e where e.id = emp),
    'pix', (select m.pix from public.cliente_marca m where m.escritorio_id = esc),
    'certificado', (select json_build_object('validade', c.validade) from public.cliente_certificados c where c.empresa_id = emp),
    'msgs_nao_lidas', (select count(*) from public.cliente_msgs m where m.empresa_id = emp and not m.do_cliente and m.lido_em is null));
end $$;

-- 4) leitura dos comunicados: quantos clientes leram e quem ainda não leu
create or replace function public.apura_cli_com_leitura(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return coalesce((select json_agg(json_build_object('id', i.id,
      'total', (select count(*) from public.cliente_acessos a where a.escritorio_id = esc and a.ativo and a.user_id is not null and (i.destino is null or a.id = any(i.destino))),
      'lidos', (select count(*) from public.cliente_acessos a where a.escritorio_id = esc and a.ativo and a.user_id is not null and (i.destino is null or a.id = any(i.destino))
                  and exists (select 1 from public.cliente_vistos v where v.item_id = i.id and v.user_id = a.user_id)),
      'nao_leram', coalesce((select json_agg(json_build_object('id', a.id, 'nome', a.nome) order by a.nome) from public.cliente_acessos a
                  where a.escritorio_id = esc and a.ativo and a.user_id is not null and (i.destino is null or a.id = any(i.destino))
                    and not exists (select 1 from public.cliente_vistos v where v.item_id = i.id and v.user_id = a.user_id)), '[]'::json)))
    from public.cliente_itens i where i.escritorio_id = esc and i.tipo = 'comunicado'), '[]'::json);
end $$;

-- 5) lembrete de guia não paga: todo dia às 9h (Brasília) a função "apura-lembrete" avisa no celular
--    as guias que vencem amanhã e as que vencem hoje e ainda não foram marcadas como pagas.
--    O segredo abaixo é criado aqui mesmo e só o banco e a função conhecem (ninguém copia nada).
create table if not exists public.push_lembretes (item_id uuid not null references public.cliente_itens(id) on delete cascade, dia date not null, primary key (item_id, dia));
alter table public.push_lembretes enable row level security;
revoke all on public.push_lembretes from anon, authenticated;
create table if not exists public.push_cron (id int primary key default 1 check (id = 1), segredo text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));
alter table public.push_cron enable row level security;
revoke all on public.push_cron from anon, authenticated;
insert into public.push_cron (id) values (1) on conflict do nothing;

create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ begin
  perform cron.unschedule('apura-lembrete-guias') where exists (select 1 from cron.job where jobname = 'apura-lembrete-guias');
  perform cron.schedule('apura-lembrete-guias', '0 12 * * *', $c$
    select net.http_post(url := 'https://pwtwbhizfgkxmiwzjjgc.supabase.co/functions/v1/apura-lembrete',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := json_build_object('segredo', (select segredo from public.push_cron where id = 1))::jsonb)
  $c$);
end $$;

revoke all on function public.apura_cliente_marca_boasvindas(uuid, text), public.apura_cliente_marca(uuid), public.apura_cliente_eu(), public.apura_cli_meus(uuid), public.apura_cli_com_leitura(uuid) from public, anon;
grant execute on function public.apura_cliente_marca_boasvindas(uuid, text), public.apura_cliente_marca(uuid), public.apura_cliente_eu(), public.apura_cli_meus(uuid), public.apura_cli_com_leitura(uuid) to authenticated;


-- =====================================================================================================
-- 6) Departamento Financeiro e Escala de trabalho: departamentos e módulos novos nas permissões
do $$ declare c record; begin
  for c in select conname, conrelid::regclass as t from pg_constraint where contype = 'c' and conrelid in ('public.escritorio_deptos'::regclass, 'public.escritorio_acessos'::regclass) and pg_get_constraintdef(oid) ilike '%depto%' loop
    execute format('alter table %s drop constraint %I', c.t, c.conname);
  end loop;
end $$;
alter table public.escritorio_deptos add constraint escritorio_deptos_depto_check check (depto in ('fiscal', 'compras', 'dp', 'financeiro'));
alter table public.escritorio_acessos add constraint escritorio_acessos_depto_check check (depto in ('fiscal', 'compras', 'dp', 'financeiro'));

create or replace function public.apura_depto_modulo(m text) returns text
language sql immutable as $$
  select case when m in ('ponto','ponto_cadastro','folha_config','folha','ferias','rescisao','convencao','escala','escala_config') then 'dp'
              when m in ('simulador','precos','precovenda','compras') then 'compras'
              when m like 'fin%' then 'financeiro'
              else 'fiscal' end;
$$;

-- 7) Escala: link avulso para o gerente montar (sem login e sem acesso a mais nada) e devolver ao escritório
create table if not exists public.escala_links (
  codigo      text primary key check (codigo ~ '^[A-Za-z0-9]{10,24}$'),
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  dados       jsonb not null check (length(dados::text) < 400000),     -- período, setores, turnos, funcionários desta unidade
  proposta    jsonb check (proposta is null or length(proposta::text) < 400000),
  status      text not null default 'aberto' check (status in ('aberto', 'enviado', 'aprovado', 'devolvido')),
  comentario  text not null default '' check (length(comentario) <= 1000),
  criado_por  uuid default auth.uid() references auth.users(id) on delete set null,
  criado_em   timestamptz not null default now(),
  enviado_em  timestamptz,
  expira_em   timestamptz not null default now() + interval '7 days'
);
create index if not exists escala_links_emp on public.escala_links (empresa_id, criado_em desc);
alter table public.escala_links enable row level security;
drop policy if exists escala_links_ver on public.escala_links;
drop policy if exists escala_links_incluir on public.escala_links;
drop policy if exists escala_links_alterar on public.escala_links;
drop policy if exists escala_links_apagar on public.escala_links;
create policy escala_links_ver on public.escala_links for select to authenticated using (public.apura_pode(empresa_id, 'dp', false));
create policy escala_links_incluir on public.escala_links for insert to authenticated with check (public.apura_pode(empresa_id, 'dp', true));
create policy escala_links_alterar on public.escala_links for update to authenticated using (public.apura_pode(empresa_id, 'dp', true)) with check (public.apura_pode(empresa_id, 'dp', true));
create policy escala_links_apagar on public.escala_links for delete to authenticated using (public.apura_pode(empresa_id, 'dp', true));
revoke all on public.escala_links from anon;
grant select, insert, update, delete on public.escala_links to authenticated;
-- o gerente (sem login) só lê o próprio link enquanto vale, e só envia uma proposta
create or replace function public.apura_escala_link_ler(p_codigo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare l public.escala_links;
begin
  select * into l from public.escala_links where codigo = p_codigo and expira_em > now();
  if l.codigo is null then return null; end if;
  return json_build_object('dados', l.dados, 'status', l.status, 'comentario', l.comentario, 'proposta', l.proposta);
end $$;
create or replace function public.apura_escala_link_enviar(p_codigo text, p_proposta jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_proposta is null or length(p_proposta::text) > 400000 then raise exception 'Escala grande demais'; end if;
  update public.escala_links set proposta = p_proposta, status = 'enviado', enviado_em = now()
   where codigo = p_codigo and expira_em > now() and status in ('aberto', 'devolvido');
  if not found then raise exception 'Este link expirou ou a escala já foi aprovada.'; end if;
end $$;
revoke all on function public.apura_escala_link_ler(text), public.apura_escala_link_enviar(text, jsonb) from public;
grant execute on function public.apura_escala_link_ler(text), public.apura_escala_link_enviar(text, jsonb) to anon, authenticated;

-- 8) Financeiro: contas (banco, caixa, cartão, empréstimo, aplicação), lançamentos e o cadastro de cada empresa
create table if not exists public.fin_contas (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  tipo          text not null check (tipo in ('banco', 'caixa', 'cartao', 'emprestimo', 'aplicacao')),
  nome          text not null check (length(trim(nome)) between 1 and 80),
  saldo_inicial numeric(14, 2) not null default 0,
  saldo_data    date,
  dados         jsonb not null default '{}'::jsonb check (length(dados::text) < 20000),  -- banco/agência/conta, fechamento e vencimento do cartão, parcelas do empréstimo…
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now()
);
create index if not exists fin_contas_emp on public.fin_contas (empresa_id);
create table if not exists public.fin_lanc (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  tipo           text not null check (tipo in ('pagar', 'receber', 'transferencia')),
  descricao      text not null check (length(trim(descricao)) between 1 and 160),
  parceiro       text not null default '' check (length(parceiro) <= 160),
  parceiro_doc   text not null default '' check (parceiro_doc ~ '^[0-9]{0,14}$'),
  categoria      text not null default '' check (length(categoria) <= 80),
  centro         text not null default '' check (length(centro) <= 80),
  conta_id       uuid references public.fin_contas(id) on delete set null,
  conta_destino  uuid references public.fin_contas(id) on delete set null,
  valor          numeric(14, 2) not null check (valor >= 0),
  venc           date not null,
  competencia    text not null default '' check (competencia ~ '^([0-9]{4}-[0-9]{2})?$'),
  status         text not null default 'aberto' check (status in ('aberto', 'pago', 'cancelado')),
  pago_em        date,
  valor_pago     numeric(14, 2),
  juros          numeric(14, 2) not null default 0,
  multa          numeric(14, 2) not null default 0,
  desconto       numeric(14, 2) not null default 0,
  forma          text not null default '' check (length(forma) <= 40),
  codigo_barras  text not null default '' check (length(codigo_barras) <= 60),
  pix            text not null default '' check (length(pix) <= 600),
  anexo          text not null default '', anexo_nome text not null default '',
  comprovante    text not null default '', comprovante_nome text not null default '',
  serie          uuid,                          -- recorrência ou parcelamento: todos os lançamentos da série
  parcela        int, parcelas int,
  recorrencia    jsonb,                         -- { freq: mensal|semanal|quinzenal|anual, dia, regra: venc|fixo, util: antecipa|adia|mantem, ate }
  origem         text not null default '' check (length(origem) <= 40),   -- guia, folha, honorario, nota, ofx, cartao…
  origem_id      text not null default '' check (length(origem_id) <= 80),
  aprovacao      text not null default 'livre' check (aprovacao in ('livre', 'pendente', 'aprovado')),
  aprovado_por   uuid references auth.users(id) on delete set null,
  aprovado_em    timestamptz,
  socio          text not null default '' check (length(socio) <= 80),
  ofx_id         text not null default '' check (length(ofx_id) <= 120),
  obs            text not null default '' check (length(obs) <= 2000),
  criado_por     uuid default auth.uid() references auth.users(id) on delete set null,
  pago_por       uuid references auth.users(id) on delete set null,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create index if not exists fin_lanc_emp_venc on public.fin_lanc (empresa_id, venc);
create index if not exists fin_lanc_serie on public.fin_lanc (serie);
create unique index if not exists fin_lanc_origem on public.fin_lanc (empresa_id, origem, origem_id) where origem <> '' and origem_id <> '';
create table if not exists public.fin_config (
  empresa_id    uuid primary key references public.empresas(id) on delete cascade,
  dados         jsonb not null default '{}'::jsonb check (length(dados::text) < 200000),  -- categorias, centros de custo, orçamento, sócios, aprovação
  atualizado_em timestamptz not null default now()
);
drop trigger if exists fin_lanc_atualizado on public.fin_lanc;
create trigger fin_lanc_atualizado before update on public.fin_lanc for each row execute function public.apura_atualizado_em();
do $$ declare t text; begin
  foreach t in array array['fin_contas', 'fin_lanc', 'fin_config'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_ver on public.%I', t, t);
    execute format('drop policy if exists %I_incluir on public.%I', t, t);
    execute format('drop policy if exists %I_alterar on public.%I', t, t);
    execute format('drop policy if exists %I_apagar on public.%I', t, t);
    execute format('create policy %I_ver on public.%I for select to authenticated using (public.apura_pode(empresa_id, %L, false))', t, t, 'financeiro');
    execute format('create policy %I_incluir on public.%I for insert to authenticated with check (public.apura_pode(empresa_id, %L, true))', t, t, 'financeiro');
    execute format('create policy %I_alterar on public.%I for update to authenticated using (public.apura_pode(empresa_id, %L, true)) with check (public.apura_pode(empresa_id, %L, true))', t, t, 'financeiro', 'financeiro');
    execute format('create policy %I_apagar on public.%I for delete to authenticated using (public.apura_pode(empresa_id, %L, true))', t, t, 'financeiro');
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
-- boletos e comprovantes: pasta da própria empresa no cofre "financeiro" (privado)
insert into storage.buckets (id, name, public, file_size_limit) values ('financeiro', 'financeiro', false, 10485760) on conflict (id) do nothing;
drop policy if exists financeiro_ler on storage.objects;
drop policy if exists financeiro_enviar on storage.objects;
drop policy if exists financeiro_apagar on storage.objects;
create policy financeiro_ler on storage.objects for select to authenticated using (bucket_id = 'financeiro' and public.apura_pode(public.apura_uuid_ou_nulo(split_part(name, '/', 1)), 'financeiro', false));
create policy financeiro_enviar on storage.objects for insert to authenticated with check (bucket_id = 'financeiro' and public.apura_pode(public.apura_uuid_ou_nulo(split_part(name, '/', 1)), 'financeiro', true));
create policy financeiro_apagar on storage.objects for delete to authenticated using (bucket_id = 'financeiro' and public.apura_pode(public.apura_uuid_ou_nulo(split_part(name, '/', 1)), 'financeiro', true));
