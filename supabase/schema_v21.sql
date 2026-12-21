-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v21 (versão 1.24.0)
-- Área do Cliente (etapa 2): guias, honorários, comunicados, solicitações,
-- recebidos, arquivo permanente, parcelamentos, mensagens e os arquivos
-- (PDFs) num cofre próprio. WhatsApp do cliente e nome do escritório no app.
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado ou mudado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v20.sql.
-- =====================================================================

alter table public.cliente_marca add column if not exists nome text not null default '';
alter table public.cliente_acessos add column if not exists whatsapp text not null default '';
do $$ begin
  alter table public.cliente_marca add constraint cliente_marca_nome_tam check (length(nome) <= 80);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.cliente_acessos add constraint cliente_acessos_whats check (whatsapp ~ '^[0-9]{0,13}$');
exception when duplicate_object then null; end $$;

-- tudo o que o escritório entrega ou pede ao cliente
create table if not exists public.cliente_itens (
  id               uuid primary key default gen_random_uuid(),
  escritorio_id    uuid not null references public.escritorios(id) on delete cascade,
  empresa_id       uuid references public.empresas(id) on delete cascade,   -- vazio só em comunicado
  tipo             text not null check (tipo in ('guia', 'honorario', 'comunicado', 'solicitacao', 'recebido', 'arquivo', 'parcelamento')),
  titulo           text not null check (length(trim(titulo)) between 1 and 160),
  texto            text not null default '' check (length(texto) <= 4000),
  comp             text not null default '' check (comp ~ '^([0-9]{4}-[0-9]{2})?$'),
  venc             date,
  valor            numeric(14, 2),
  dados            jsonb not null default '{}'::jsonb,
  arquivo          text not null default '',
  arquivo_nome     text not null default '',
  destino          uuid[],                     -- comunicado: acessos escolhidos (vazio = todos os clientes)
  status           text not null default 'aberto' check (status in ('aberto', 'pago', 'respondido', 'concluido')),
  resposta_arquivo text not null default '',
  resposta_nome    text not null default '',
  resposta_texto   text not null default '' check (length(resposta_texto) <= 4000),
  respondido_em    timestamptz,
  pago_em          timestamptz,
  criado_por       uuid default auth.uid() references auth.users(id) on delete set null,
  criado_em        timestamptz not null default now(),
  check ((tipo = 'comunicado') = (empresa_id is null))
);
create index if not exists cliente_itens_esc on public.cliente_itens (escritorio_id, tipo, comp);
create index if not exists cliente_itens_emp on public.cliente_itens (empresa_id, tipo);

-- quem do lado do cliente já viu cada item
create table if not exists public.cliente_vistos (
  item_id   uuid not null references public.cliente_itens(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  visto_em  timestamptz not null default now(),
  primary key (item_id, user_id)
);
-- mensagens entre escritório e cliente (por empresa)
create table if not exists public.cliente_msgs (
  id            uuid primary key default gen_random_uuid(),
  escritorio_id uuid not null references public.escritorios(id) on delete cascade,
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  do_cliente    boolean not null,
  autor         uuid default auth.uid() references auth.users(id) on delete set null,
  autor_nome    text not null default '',
  texto         text not null default '' check (length(texto) <= 4000),
  arquivo       text not null default '',
  arquivo_nome  text not null default '',
  criado_em     timestamptz not null default now(),
  lido_em       timestamptz,
  check (length(trim(texto)) > 0 or arquivo <> '')
);
create index if not exists cliente_msgs_emp on public.cliente_msgs (empresa_id, criado_em);

alter table public.cliente_itens enable row level security;
alter table public.cliente_vistos enable row level security;
alter table public.cliente_msgs enable row level security;
revoke all on public.cliente_itens, public.cliente_vistos, public.cliente_msgs from anon, authenticated;

-- texto → uuid sem erro (nulo quando não é uuid)
create or replace function public.apura_uuid_ou_nulo(t text) returns uuid language plpgsql immutable as $$ begin return t::uuid; exception when others then return null; end $$;
-- o cliente logado enxerga esta empresa? devolve o acesso dele
create or replace function public.apura_cli_acesso(emp uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select a.id from public.cliente_acessos a where a.user_id = auth.uid() and a.ativo and emp = any(a.empresas) limit 1;
$$;
-- equipe do escritório desta empresa
create or replace function public.apura_cli_equipe(emp uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when public.apura_no_escritorio(public.apura_empresa_no_escritorio(emp)) then public.apura_empresa_no_escritorio(emp) end;
$$;

-- arquivos: cofre 'cliente', caminho <escritório>/<empresa ou geral>/<...>
insert into storage.buckets (id, name, public, file_size_limit)
  values ('cliente', 'cliente', false, 20971520)
  on conflict (id) do nothing;
create or replace function public.apura_cli_arquivo(nome text, escrever boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare p text[] := string_to_array(nome, '/'); esc uuid; emp uuid;
begin
  if array_length(p, 1) < 3 then return false; end if;
  begin esc := p[1]::uuid; exception when others then return false; end;
  if public.apura_no_escritorio(esc) then return true; end if;           -- equipe do escritório: lê e grava
  if p[2] = 'geral' then                                                  -- anexo de comunicado: só lê
    return not escrever and exists (select 1 from public.cliente_acessos where escritorio_id = esc and user_id = auth.uid() and ativo);
  end if;
  begin emp := p[2]::uuid; exception when others then return false; end;
  if public.apura_empresa_no_escritorio(emp) is distinct from esc or public.apura_cli_acesso(emp) is null then return false; end if;
  return not escrever or p[3] = 'cli';                                    -- o cliente só grava na pasta dele (comprovantes e respostas)
end $$;
drop policy if exists cliente_ler on storage.objects;
drop policy if exists cliente_enviar on storage.objects;
drop policy if exists cliente_apagar on storage.objects;
create policy cliente_ler on storage.objects for select to authenticated using (bucket_id = 'cliente' and public.apura_cli_arquivo(name, false));
create policy cliente_enviar on storage.objects for insert to authenticated with check (bucket_id = 'cliente' and public.apura_cli_arquivo(name, true));
create policy cliente_apagar on storage.objects for delete to authenticated using (bucket_id = 'cliente' and public.apura_no_escritorio(public.apura_uuid_ou_nulo(split_part(name, '/', 1))));

-- ------------------------------------------------------------------ escritório
create or replace function public.apura_cli_itens(esc uuid, p_tipo text, p_comp text default null) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return coalesce((select json_agg(x order by x.ordem desc) from (
    select i.id, i.tipo, i.titulo, i.texto, i.comp, i.venc, i.valor, i.dados, i.arquivo, i.arquivo_nome, i.destino, i.status,
           i.resposta_arquivo, i.resposta_nome, i.resposta_texto, i.respondido_em, i.pago_em, i.criado_em, i.empresa_id,
           e.razao, e.estabelecimento, e.cnpj,
           (select min(v.visto_em) from public.cliente_vistos v where v.item_id = i.id) as visto_em,
           (select count(*) from public.cliente_vistos v where v.item_id = i.id) as vistos,
           coalesce(i.venc::timestamptz, i.criado_em) as ordem
      from public.cliente_itens i left join public.empresas e on e.id = i.empresa_id
     where i.escritorio_id = esc and i.tipo = p_tipo and (p_comp is null or i.comp = p_comp)) x), '[]'::json);
end $$;

create or replace function public.apura_cli_item_salvar(esc uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare t text := p->>'tipo'; emp uuid := public.apura_uuid_ou_nulo(p->>'empresa_id'); aid uuid := public.apura_uuid_ou_nulo(p->>'id'); d uuid[]; x uuid; novo uuid;
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  if t = 'comunicado' then
    emp := null;
    d := case when jsonb_typeof(p->'destino') = 'array' and jsonb_array_length(p->'destino') > 0 then array(select public.apura_uuid_ou_nulo(v) from jsonb_array_elements_text(p->'destino') v) end;
    if d is not null then foreach x in array d loop
      if x is null or not exists (select 1 from public.cliente_acessos where id = x and escritorio_id = esc) then raise exception 'Um dos clientes escolhidos não é deste escritório'; end if;
    end loop; end if;
  elsif emp is null or public.apura_empresa_no_escritorio(emp) is distinct from esc then raise exception 'Escolha uma empresa deste escritório';
  end if;
  if coalesce(p->>'arquivo', '') <> '' and split_part(p->>'arquivo', '/', 1) <> esc::text then raise exception 'Arquivo inválido'; end if;
  if aid is null then
    insert into public.cliente_itens (escritorio_id, empresa_id, tipo, titulo, texto, comp, venc, valor, dados, arquivo, arquivo_nome, destino)
    values (esc, emp, t, trim(p->>'titulo'), coalesce(p->>'texto', ''), coalesce(p->>'comp', ''), nullif(p->>'venc', '')::date, nullif(p->>'valor', '')::numeric,
            coalesce(p->'dados', '{}'::jsonb), coalesce(p->>'arquivo', ''), coalesce(p->>'arquivo_nome', ''), d)
    returning id into novo;
    return novo;
  end if;
  update public.cliente_itens set empresa_id = emp, titulo = trim(p->>'titulo'), texto = coalesce(p->>'texto', ''), comp = coalesce(p->>'comp', ''),
         venc = nullif(p->>'venc', '')::date, valor = nullif(p->>'valor', '')::numeric, dados = coalesce(p->'dados', '{}'::jsonb),
         arquivo = coalesce(p->>'arquivo', ''), arquivo_nome = coalesce(p->>'arquivo_nome', ''), destino = d,
         status = case when p ? 'status' and p->>'status' in ('aberto', 'pago', 'respondido', 'concluido') then p->>'status' else status end,
         pago_em = case when p->>'status' = 'pago' then coalesce(pago_em, now()) when p->>'status' = 'aberto' then null else pago_em end
   where id = aid and escritorio_id = esc and tipo = t;
  if not found then raise exception 'Item não encontrado'; end if;
  return aid;
end $$;

create or replace function public.apura_cli_item_excluir(aid uuid) returns json
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens;
begin
  select * into r from public.cliente_itens where id = aid;
  if r.id is null or not public.apura_no_escritorio(r.escritorio_id) then raise exception 'Sem permissão para excluir'; end if;
  delete from public.cliente_itens where id = aid;
  return json_build_object('arquivos', array_remove(array[nullif(r.arquivo, ''), nullif(r.resposta_arquivo, '')], null));
end $$;

-- pendências da Área do Cliente (visão geral do escritório)
create or replace function public.apura_cli_resumo(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return json_build_object(
    'nao_vistas', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo in ('guia', 'honorario') and i.status = 'aberto' and not exists (select 1 from public.cliente_vistos v where v.item_id = i.id)),
    'vencendo', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo in ('guia', 'honorario') and i.status = 'aberto' and i.venc between current_date and current_date + 3),
    'vencidas', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo in ('guia', 'honorario') and i.status = 'aberto' and i.venc < current_date),
    'solicitacoes', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo = 'solicitacao' and i.status = 'aberto'),
    'respondidas', (select count(*) from public.cliente_itens i where i.escritorio_id = esc and i.tipo = 'solicitacao' and i.status = 'respondido'),
    'mensagens', (select count(*) from public.cliente_msgs m where m.escritorio_id = esc and m.do_cliente and m.lido_em is null));
end $$;

-- ------------------------------------------------------------------ mensagens (os dois lados)
create or replace function public.apura_cli_msgs(emp uuid) returns json
language plpgsql security definer set search_path = public as $$
declare esc uuid := public.apura_cli_equipe(emp); cli boolean := false;
begin
  if esc is null then
    if public.apura_cli_acesso(emp) is null then raise exception 'Sem acesso a esta empresa'; end if;
    cli := true;
  end if;
  update public.cliente_msgs set lido_em = now() where empresa_id = emp and lido_em is null and do_cliente <> cli;
  return coalesce((select json_agg(json_build_object('id', m.id, 'do_cliente', m.do_cliente, 'autor_nome', m.autor_nome, 'texto', m.texto, 'arquivo', m.arquivo, 'arquivo_nome', m.arquivo_nome, 'criado_em', m.criado_em, 'lido_em', m.lido_em) order by m.criado_em)
    from public.cliente_msgs m where m.empresa_id = emp), '[]'::json);
end $$;

create or replace function public.apura_cli_msg_enviar(emp uuid, p_texto text, p_arquivo text default '', p_nome text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare esc uuid := public.apura_cli_equipe(emp); cli boolean := false; nm text; novo uuid;
begin
  if esc is null then
    if public.apura_cli_acesso(emp) is null then raise exception 'Sem acesso a esta empresa'; end if;
    cli := true; esc := public.apura_empresa_no_escritorio(emp);
    select nome into nm from public.cliente_acessos where id = public.apura_cli_acesso(emp);
  else
    select coalesce(nullif(nome, ''), 'Escritório') into nm from public.perfis where id = auth.uid();
  end if;
  if coalesce(p_arquivo, '') <> '' and (split_part(p_arquivo, '/', 1) <> esc::text or split_part(p_arquivo, '/', 2) <> emp::text) then raise exception 'Arquivo inválido'; end if;
  insert into public.cliente_msgs (escritorio_id, empresa_id, do_cliente, autor_nome, texto, arquivo, arquivo_nome)
  values (esc, emp, cli, coalesce(nm, ''), coalesce(p_texto, ''), coalesce(p_arquivo, ''), coalesce(p_nome, '')) returning id into novo;
  return novo;
end $$;

-- conversas do escritório: última mensagem e não lidas por empresa
create or replace function public.apura_cli_conversas(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return coalesce((select json_agg(x order by x.ultima desc) from (
    select m.empresa_id, e.razao, e.estabelecimento, e.cnpj, max(m.criado_em) as ultima,
           count(*) filter (where m.do_cliente and m.lido_em is null) as nao_lidas,
           (select m2.texto from public.cliente_msgs m2 where m2.empresa_id = m.empresa_id order by m2.criado_em desc limit 1) as texto
      from public.cliente_msgs m join public.empresas e on e.id = m.empresa_id
     where m.escritorio_id = esc group by m.empresa_id, e.razao, e.estabelecimento, e.cnpj) x), '[]'::json);
end $$;

-- ------------------------------------------------------------------ cliente
create or replace function public.apura_cli_meus(emp uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare ac uuid := public.apura_cli_acesso(emp); esc uuid;
begin
  if ac is null then raise exception 'Sem acesso a esta empresa'; end if;
  select escritorio_id into esc from public.cliente_acessos where id = ac;
  return json_build_object(
    'itens', coalesce((select json_agg(json_build_object('id', i.id, 'tipo', i.tipo, 'titulo', i.titulo, 'texto', i.texto, 'comp', i.comp, 'venc', i.venc, 'valor', i.valor,
        'dados', i.dados, 'arquivo', i.arquivo, 'arquivo_nome', i.arquivo_nome, 'status', i.status, 'pago_em', i.pago_em, 'resposta_nome', i.resposta_nome,
        'respondido_em', i.respondido_em, 'criado_em', i.criado_em,
        'visto', exists (select 1 from public.cliente_vistos v where v.item_id = i.id and v.user_id = auth.uid()))
        order by coalesce(i.venc::timestamptz, i.criado_em) desc)
      from public.cliente_itens i
     where i.escritorio_id = esc and (i.empresa_id = emp or (i.tipo = 'comunicado' and (i.destino is null or ac = any(i.destino))))), '[]'::json),
    'msgs_nao_lidas', (select count(*) from public.cliente_msgs m where m.empresa_id = emp and not m.do_cliente and m.lido_em is null));
end $$;

create or replace function public.apura_cli_ver(ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.cliente_vistos (item_id, user_id)
  select i.id, auth.uid() from public.cliente_itens i
   where i.id = any(ids) and (
     (i.empresa_id is not null and public.apura_cli_acesso(i.empresa_id) is not null)
     or (i.tipo = 'comunicado' and exists (select 1 from public.cliente_acessos a where a.user_id = auth.uid() and a.ativo and a.escritorio_id = i.escritorio_id and (i.destino is null or a.id = any(i.destino)))))
  on conflict do nothing;
end $$;

-- o cliente marca a guia ou o honorário como pago (comprovante opcional)
create or replace function public.apura_cli_pagar(aid uuid, p_arquivo text default '', p_nome text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens;
begin
  select * into r from public.cliente_itens where id = aid;
  if r.id is null or r.tipo not in ('guia', 'honorario') or public.apura_cli_acesso(r.empresa_id) is null then raise exception 'Sem acesso a esta guia'; end if;
  if coalesce(p_arquivo, '') <> '' and p_arquivo not like r.escritorio_id::text || '/' || r.empresa_id::text || '/cli/%' then raise exception 'Arquivo inválido'; end if;
  update public.cliente_itens set status = 'pago', pago_em = now(), resposta_arquivo = coalesce(p_arquivo, ''), resposta_nome = coalesce(p_nome, '') where id = aid;
end $$;

-- o cliente responde uma solicitação (arquivo e/ou texto)
create or replace function public.apura_cli_responder(aid uuid, p_texto text, p_arquivo text default '', p_nome text default '') returns void
language plpgsql security definer set search_path = public as $$
declare r public.cliente_itens;
begin
  select * into r from public.cliente_itens where id = aid;
  if r.id is null or r.tipo <> 'solicitacao' or public.apura_cli_acesso(r.empresa_id) is null then raise exception 'Sem acesso a esta solicitação'; end if;
  if coalesce(p_arquivo, '') <> '' and p_arquivo not like r.escritorio_id::text || '/' || r.empresa_id::text || '/cli/%' then raise exception 'Arquivo inválido'; end if;
  if length(trim(coalesce(p_texto, ''))) = 0 and coalesce(p_arquivo, '') = '' then raise exception 'Envie um arquivo ou escreva uma resposta'; end if;
  update public.cliente_itens set status = 'respondido', respondido_em = now(), resposta_texto = coalesce(p_texto, ''), resposta_arquivo = coalesce(p_arquivo, ''), resposta_nome = coalesce(p_nome, '') where id = aid;
end $$;

-- nome no app e WhatsApp: novas versões das funções da etapa 1
create or replace function public.apura_cliente_marca(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.apura_no_escritorio(esc) or exists (select 1 from public.cliente_acessos where escritorio_id = esc and user_id = auth.uid() and ativo)) then
    raise exception 'Sem acesso a este escritório';
  end if;
  return (select json_build_object('logo', logo, 'paleta', paleta, 'nome', nome) from public.cliente_marca where escritorio_id = esc);
end $$;
create or replace function public.apura_cliente_marca_nome(esc uuid, p_nome text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_gere_clientes(esc) then raise exception 'Só o dono do escritório ou quem convida pessoas muda a Área do Cliente'; end if;
  insert into public.cliente_marca (escritorio_id, nome) values (esc, left(trim(coalesce(p_nome, '')), 80))
  on conflict (escritorio_id) do update set nome = excluded.nome, atualizado_em = now();
end $$;
create or replace function public.apura_cliente_whats(aid uuid, p_whats text) returns void
language plpgsql security definer set search_path = public as $$
declare esc uuid;
begin
  select escritorio_id into esc from public.cliente_acessos where id = aid;
  if esc is null or not public.apura_gere_clientes(esc) then raise exception 'Sem permissão para alterar este acesso'; end if;
  update public.cliente_acessos set whatsapp = left(regexp_replace(coalesce(p_whats, ''), '\D', '', 'g'), 13) where id = aid;
end $$;
create or replace function public.apura_cliente_acessos(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Sem acesso a este escritório'; end if;
  return coalesce((select json_agg(json_build_object('id', a.id, 'nome', a.nome, 'email', a.email, 'empresas', a.empresas, 'ativo', a.ativo, 'whatsapp', a.whatsapp,
    'vinculado', a.user_id is not null, 'vinculado_em', a.vinculado_em, 'criado_em', a.criado_em) order by lower(a.nome))
    from public.cliente_acessos a where a.escritorio_id = esc), '[]'::json);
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
      'logo', coalesce(m.logo, ''), 'paleta', coalesce(m.paleta, 'azul'),
      'empresas', coalesce((select json_agg(json_build_object('id', e.id, 'razao', e.razao, 'estabelecimento', e.estabelecimento, 'cnpj', e.cnpj) order by e.cnpj)
                             from public.empresas e where e.id = any(a.empresas) and e.juntada_com is null), '[]'::json)))
    from public.cliente_acessos a join public.escritorios s on s.id = a.escritorio_id left join public.cliente_marca m on m.escritorio_id = a.escritorio_id
   where a.user_id = auth.uid() and a.ativo), '[]'::json);
end $$;

revoke all on function public.apura_cli_acesso(uuid), public.apura_cli_equipe(uuid), public.apura_cli_arquivo(text, boolean), public.apura_uuid_ou_nulo(text),
  public.apura_cli_itens(uuid, text, text), public.apura_cli_item_salvar(uuid, jsonb), public.apura_cli_item_excluir(uuid), public.apura_cli_resumo(uuid),
  public.apura_cli_msgs(uuid), public.apura_cli_msg_enviar(uuid, text, text, text), public.apura_cli_conversas(uuid), public.apura_cli_meus(uuid),
  public.apura_cli_ver(uuid[]), public.apura_cli_pagar(uuid, text, text), public.apura_cli_responder(uuid, text, text, text),
  public.apura_cliente_marca_nome(uuid, text), public.apura_cliente_whats(uuid, text) from public, anon;
grant execute on function public.apura_cli_acesso(uuid), public.apura_cli_equipe(uuid), public.apura_cli_arquivo(text, boolean), public.apura_uuid_ou_nulo(text),
  public.apura_cli_itens(uuid, text, text), public.apura_cli_item_salvar(uuid, jsonb), public.apura_cli_item_excluir(uuid), public.apura_cli_resumo(uuid),
  public.apura_cli_msgs(uuid), public.apura_cli_msg_enviar(uuid, text, text, text), public.apura_cli_conversas(uuid), public.apura_cli_meus(uuid),
  public.apura_cli_ver(uuid[]), public.apura_cli_pagar(uuid, text, text), public.apura_cli_responder(uuid, text, text, text),
  public.apura_cliente_marca_nome(uuid, text), public.apura_cliente_whats(uuid, text) to authenticated;
