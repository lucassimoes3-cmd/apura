-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v25 (versão 1.25.2)
-- Pix do escritório (honorários), cofre do certificado digital de cada empresa
-- e trava: o arquivo de um item precisa estar na pasta da própria empresa.
-- Só ACRESCENTA. Pode rodar mais de uma vez. Rode DEPOIS do schema_v24.sql.
-- =====================================================================

-- Pix do escritório (aparece nos honorários do app do cliente)
alter table public.cliente_marca add column if not exists pix text not null default '';
do $$ begin
  alter table public.cliente_marca add constraint cliente_marca_pix_tam check (length(pix) <= 140);
exception when duplicate_object then null; end $$;
create or replace function public.apura_cliente_marca_pix(esc uuid, p_pix text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_gere_clientes(esc) then raise exception 'Só o dono do escritório ou quem convida pessoas muda a Área do Cliente'; end if;
  insert into public.cliente_marca (escritorio_id, pix) values (esc, left(trim(coalesce(p_pix, '')), 140))
  on conflict (escritorio_id) do update set pix = excluded.pix, atualizado_em = now();
end $$;
create or replace function public.apura_cliente_marca(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.apura_no_escritorio(esc) or exists (select 1 from public.cliente_acessos where escritorio_id = esc and user_id = auth.uid() and ativo)) then
    raise exception 'Sem acesso a este escritório';
  end if;
  return (select json_build_object('logo', logo, 'paleta', paleta, 'nome', nome, 'endereco', endereco, 'pix', pix) from public.cliente_marca where escritorio_id = esc);
end $$;

-- cofre do certificado digital de cada empresa: só a equipe do escritório vê o arquivo e a senha
-- (o arquivo fica em <escritório>/cofre/<empresa>/…, pasta que o cliente não lê)
create table if not exists public.cliente_certificados (
  empresa_id    uuid primary key references public.empresas(id) on delete cascade,
  escritorio_id uuid not null references public.escritorios(id) on delete cascade,
  arquivo       text not null,
  arquivo_nome  text not null default '',
  senha         text not null default '',
  validade      date,
  atualizado_em timestamptz not null default now()
);
alter table public.cliente_certificados enable row level security;
revoke all on public.cliente_certificados from anon, authenticated;
create or replace function public.apura_cli_cert(emp uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if public.apura_cli_equipe(emp) is null then raise exception 'Sem acesso a esta empresa'; end if;
  return (select json_build_object('arquivo', c.arquivo, 'arquivo_nome', c.arquivo_nome, 'senha', c.senha, 'validade', c.validade, 'atualizado_em', c.atualizado_em) from public.cliente_certificados c where c.empresa_id = emp);
end $$;
create or replace function public.apura_cli_cert_salvar(emp uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare esc uuid := public.apura_cli_equipe(emp);
begin
  if esc is null then raise exception 'Sem acesso a esta empresa'; end if;
  if p is null then delete from public.cliente_certificados where empresa_id = emp; return; end if;
  if coalesce(p->>'arquivo', '') not like esc::text || '/cofre/' || emp::text || '/%' then raise exception 'Arquivo inválido'; end if;
  insert into public.cliente_certificados (empresa_id, escritorio_id, arquivo, arquivo_nome, senha, validade, atualizado_em)
  values (emp, esc, p->>'arquivo', coalesce(p->>'arquivo_nome', ''), coalesce(p->>'senha', ''), nullif(p->>'validade', '')::date, now())
  on conflict (empresa_id) do update set arquivo = excluded.arquivo, arquivo_nome = excluded.arquivo_nome, senha = excluded.senha, validade = excluded.validade, atualizado_em = now();
end $$;

-- salvar item: trava do arquivo na pasta da própria empresa
create or replace function public.apura_cli_item_salvar(esc uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare t text := p->>'tipo'; emp uuid := public.apura_uuid_ou_nulo(p->>'empresa_id'); aid uuid := public.apura_uuid_ou_nulo(p->>'id'); d uuid[]; x uuid; novo uuid; st_ant text;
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
  -- o arquivo precisa estar na pasta da MESMA empresa (nunca de outra)
  if coalesce(p->>'arquivo', '') <> '' and t <> 'comunicado' and split_part(p->>'arquivo', '/', 2) <> emp::text then raise exception 'O arquivo está guardado em outra empresa. Exclua e envie de novo para esta empresa.'; end if;
  if aid is not null and exists (select 1 from public.cliente_itens where id = aid and empresa_id is distinct from emp and arquivo <> '') and coalesce(p->>'arquivo', '') <> '' and split_part(p->>'arquivo', '/', 2) <> emp::text then raise exception 'Para mudar de empresa, exclua e envie de novo'; end if;
  if length(coalesce(p->>'dados', '')) > 60000 then raise exception 'Dados grandes demais'; end if;
  if aid is null then
    insert into public.cliente_itens (escritorio_id, empresa_id, tipo, titulo, texto, comp, venc, valor, dados, arquivo, arquivo_nome, destino, status)
    values (esc, emp, t, trim(p->>'titulo'), coalesce(p->>'texto', ''), coalesce(p->>'comp', ''), nullif(p->>'venc', '')::date, nullif(p->>'valor', '')::numeric,
            coalesce(p->'dados', '{}'::jsonb), coalesce(p->>'arquivo', ''), coalesce(p->>'arquivo_nome', ''), d,
            case when p->>'status' in ('aberto', 'concluido') then p->>'status' else 'aberto' end)
    returning id into novo;
    return novo;
  end if;
  select status into st_ant from public.cliente_itens where id = aid and escritorio_id = esc and tipo = t;
  if not found then raise exception 'Item não encontrado'; end if;
  update public.cliente_itens set empresa_id = emp, titulo = trim(p->>'titulo'), texto = coalesce(p->>'texto', ''), comp = coalesce(p->>'comp', ''),
         venc = nullif(p->>'venc', '')::date, valor = nullif(p->>'valor', '')::numeric, dados = coalesce(p->'dados', '{}'::jsonb),
         arquivo = coalesce(p->>'arquivo', ''), arquivo_nome = coalesce(p->>'arquivo_nome', ''), destino = d,
         status = case when p ? 'status' and p->>'status' in ('aberto', 'andamento', 'pago', 'respondido', 'concluido') then p->>'status' else status end,
         pago_em = case when p->>'status' = 'pago' then coalesce(pago_em, now()) when p->>'status' = 'aberto' then null else pago_em end,
         esc_visto_em = now()
   where id = aid and escritorio_id = esc and tipo = t;
  if p ? 'status' and p->>'status' is distinct from st_ant and t in ('pedido', 'nota', 'certidao', 'solicitacao') then
    delete from public.cliente_vistos where item_id = aid;   -- o cliente vê de novo como "novo"
  end if;
  return aid;
end $$;


-- cliente: + Pix do escritório e validade do certificado guardado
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
    'empresa', (select json_build_object('uf', e.uf, 'cidade', coalesce(e.perfil_fiscal->>'cidade', ''), 'alvara', e.perfil_fiscal->'alvara') from public.empresas e where e.id = emp),
    'pix', (select m.pix from public.cliente_marca m where m.escritorio_id = esc),
    'certificado', (select json_build_object('validade', c.validade) from public.cliente_certificados c where c.empresa_id = emp),
    'msgs_nao_lidas', (select count(*) from public.cliente_msgs m where m.empresa_id = emp and not m.do_cliente and m.lido_em is null));
end $$;


revoke all on function public.apura_cliente_marca_pix(uuid, text), public.apura_cliente_marca(uuid), public.apura_cli_cert(uuid), public.apura_cli_cert_salvar(uuid, jsonb),
  public.apura_cli_item_salvar(uuid, jsonb), public.apura_cli_meus(uuid) from public, anon;
grant execute on function public.apura_cliente_marca_pix(uuid, text), public.apura_cliente_marca(uuid), public.apura_cli_cert(uuid), public.apura_cli_cert_salvar(uuid, jsonb),
  public.apura_cli_item_salvar(uuid, jsonb), public.apura_cli_meus(uuid) to authenticated;
