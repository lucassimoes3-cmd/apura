-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v18 (versão 1.21.0)
-- Favoritas, anexos no suporte, escritório compartilhado (convite, empresas
-- que entram, junção de CNPJ repetido com cópia de segurança), responsável
-- por departamento, permissões por pessoa, proteção dos salários e
-- convenções coletivas no Departamento Pessoal.
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v17.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Favoritas (empresas e filiais que ficam no topo, por usuário)
-- ---------------------------------------------------------------------
create table if not exists public.favoritos (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  criado_em   timestamptz not null default now(),
  primary key (user_id, empresa_id)
);
alter table public.favoritos enable row level security;
drop policy if exists favoritos_meus on public.favoritos;
create policy favoritos_meus on public.favoritos for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.apura_ativo());
revoke all on public.favoritos from anon;
grant select, insert, delete on public.favoritos to authenticated;

-- ---------------------------------------------------------------------
-- 2) Suporte com anexo (arquivos na pasta do próprio usuário; o Mestre lê)
-- ---------------------------------------------------------------------
alter table public.chamados add column if not exists anexos jsonb not null default '[]'::jsonb;
insert into storage.buckets (id, name, public, file_size_limit)
  values ('suporte', 'suporte', false, 10485760)
  on conflict (id) do nothing;
drop policy if exists suporte_ler on storage.objects;
drop policy if exists suporte_enviar on storage.objects;
create policy suporte_ler on storage.objects for select to authenticated
  using (bucket_id = 'suporte' and ((storage.foldername(name))[1] = auth.uid()::text or public.apura_is_admin()));
create policy suporte_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'suporte' and (storage.foldername(name))[1] = auth.uid()::text and public.apura_ativo());

-- ---------------------------------------------------------------------
-- 3) Escritório compartilhado
-- ---------------------------------------------------------------------
create table if not exists public.escritorio_membros (
  escritorio_id              uuid not null references public.escritorios(id) on delete cascade,
  user_id                    uuid not null references auth.users(id) on delete cascade,
  pode_gerar_codigo_empresa  boolean not null default false,
  pode_convidar              boolean not null default false,
  criado_em                  timestamptz not null default now(),
  primary key (escritorio_id, user_id)
);
create table if not exists public.convites_escritorio (
  codigo         text primary key,
  escritorio_id  uuid not null references public.escritorios(id) on delete cascade,
  criado_por     uuid not null references auth.users(id) on delete cascade,
  expira_em      timestamptz not null,
  usado_por      uuid references auth.users(id) on delete set null,
  usado_em       timestamptz
);
-- responsável por departamento (fiscal, compras, dp). "proposto" espera o responsável atual aceitar a troca
create table if not exists public.escritorio_deptos (
  escritorio_id     uuid not null references public.escritorios(id) on delete cascade,
  depto             text not null check (depto in ('fiscal','compras','dp')),
  responsavel       uuid references auth.users(id) on delete set null,
  proposto          uuid references auth.users(id) on delete set null,
  protege_salarios  boolean not null default false,
  atualizado_em     timestamptz not null default now(),
  primary key (escritorio_id, depto)
);
-- o que cada pessoa pode em cada departamento (sem linha = pode editar)
create table if not exists public.escritorio_acessos (
  escritorio_id   uuid not null references public.escritorios(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  depto           text not null check (depto in ('fiscal','compras','dp')),
  nivel           text not null default 'editar' check (nivel in ('nenhum','ver','editar')),
  ver_salarios    boolean not null default false,
  atualizado_por  uuid references auth.users(id) on delete set null,
  atualizado_em   timestamptz not null default now(),
  primary key (escritorio_id, user_id, depto)
);
-- empresa de CNPJ repetido que foi juntada com a do escritório (fica guardada, escondida)
alter table public.empresas add column if not exists juntada_com uuid references public.empresas(id) on delete set null;
alter table public.empresas add column if not exists juntada_em timestamptz;
-- cópia de segurança de cada junção: o que era de cada empresa antes e quais linhas mudaram de empresa
create table if not exists public.apura_juncoes (
  id          uuid primary key default gen_random_uuid(),
  criado_em   timestamptz not null default now(),
  user_id     uuid references auth.users(id) on delete set null,
  escritorio_id uuid,
  origem      uuid,
  destino     uuid,
  empresa_origem jsonb not null default '{}'::jsonb,
  movidos     jsonb not null default '{}'::jsonb,
  ficaram     jsonb not null default '{}'::jsonb
);

alter table public.escritorio_membros enable row level security;
alter table public.convites_escritorio enable row level security;
alter table public.escritorio_deptos enable row level security;
alter table public.escritorio_acessos enable row level security;
alter table public.apura_juncoes enable row level security;
revoke all on public.escritorio_membros, public.convites_escritorio, public.escritorio_deptos, public.escritorio_acessos, public.apura_juncoes from anon;

-- sou dono ou membro deste escritório?
create or replace function public.apura_no_escritorio(esc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select esc is not null and public.apura_ativo() and (
    exists (select 1 from public.escritorios where id = esc and owner = auth.uid())
    or exists (select 1 from public.escritorio_membros where escritorio_id = esc and user_id = auth.uid()));
$$;
-- a empresa está mesmo dentro do escritório (o dono dela é o dono ou membro do escritório)?
create or replace function public.apura_empresa_no_escritorio(e uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select emp.escritorio_id from public.empresas emp join public.escritorios s on s.id = emp.escritorio_id
   where emp.id = e and emp.juntada_com is null
     and (emp.owner = s.owner or exists (select 1 from public.escritorio_membros m where m.escritorio_id = s.id and m.user_id = emp.owner));
$$;

drop policy if exists escritorios_membro_ler on public.escritorios;
create policy escritorios_membro_ler on public.escritorios for select to authenticated
  using (exists (select 1 from public.escritorio_membros m where m.escritorio_id = id and m.user_id = auth.uid()) and public.apura_ativo());
drop policy if exists esc_membros_ler on public.escritorio_membros;
create policy esc_membros_ler on public.escritorio_membros for select to authenticated using (public.apura_no_escritorio(escritorio_id));
grant select on public.escritorio_membros to authenticated;
drop policy if exists esc_deptos_ler on public.escritorio_deptos;
create policy esc_deptos_ler on public.escritorio_deptos for select to authenticated using (public.apura_no_escritorio(escritorio_id));
grant select on public.escritorio_deptos to authenticated;
drop policy if exists esc_acessos_ler on public.escritorio_acessos;
create policy esc_acessos_ler on public.escritorio_acessos for select to authenticated using (public.apura_no_escritorio(escritorio_id));
grant select on public.escritorio_acessos to authenticated;
drop policy if exists convites_ler on public.convites_escritorio;
create policy convites_ler on public.convites_escritorio for select to authenticated using (criado_por = auth.uid());
grant select on public.convites_escritorio to authenticated;
drop policy if exists juncoes_ler on public.apura_juncoes;
create policy juncoes_ler on public.apura_juncoes for select to authenticated using (user_id = auth.uid() or public.apura_no_escritorio(escritorio_id));
grant select on public.apura_juncoes to authenticated;

-- acesso à empresa: dono, convidado da empresa, ou quem está no escritório dela (dono ou membro)
create or replace function public.apura_acesso_empresa(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.apura_ativo() and (
    exists (select 1 from public.empresas where id = e and owner = auth.uid())
    or exists (select 1 from public.empresa_membros where empresa_id = e and user_id = auth.uid())
    or public.apura_no_escritorio(public.apura_empresa_no_escritorio(e)));
$$;

-- departamento de cada módulo salvo em "apuracoes"
create or replace function public.apura_depto_modulo(m text) returns text
language sql immutable as $$
  select case when m in ('ponto','ponto_cadastro','folha_config','folha','ferias','rescisao','convencao') then 'dp'
              when m in ('simulador','precos','precovenda','compras') then 'compras'
              else 'fiscal' end;
$$;

-- posso ver (editar = false) ou editar (editar = true) este departamento desta empresa?
-- fora de um escritório compartilhado vale o acesso de sempre.
create or replace function public.apura_pode(e uuid, dep text, editar boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare esc uuid; resp uuid; s_owner uuid; niv text;
begin
  if not public.apura_acesso_empresa(e) then return false; end if;
  esc := public.apura_empresa_no_escritorio(e);
  if esc is null then return true; end if;
  if not exists (select 1 from public.escritorio_membros where escritorio_id = esc) then return true; end if;
  -- quem entrou pelo código da empresa (compartilhamento antigo) continua com tudo
  if exists (select 1 from public.empresa_membros where empresa_id = e and user_id = auth.uid()) then return true; end if;
  select responsavel into resp from public.escritorio_deptos where escritorio_id = esc and depto = dep;
  if resp = auth.uid() then return true; end if;
  select owner into s_owner from public.escritorios where id = esc;
  if resp is null and s_owner = auth.uid() then return true; end if;
  select nivel into niv from public.escritorio_acessos where escritorio_id = esc and user_id = auth.uid() and depto = dep;
  niv := coalesce(niv, 'editar');
  if editar then return niv = 'editar'; end if;
  return niv in ('ver','editar');
end $$;
create or replace function public.apura_pode_txt(t text, dep text, editar boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin return public.apura_pode(t::uuid, dep, editar); exception when others then return false; end $$;

-- posso ver os salários dos funcionários desta empresa?
create or replace function public.apura_ve_salario(e uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare esc uuid; d public.escritorio_deptos;
begin
  if not public.apura_pode(e, 'dp', false) then return false; end if;
  esc := public.apura_empresa_no_escritorio(e);
  if esc is null then return true; end if;
  select * into d from public.escritorio_deptos where escritorio_id = esc and depto = 'dp';
  if not found or not d.protege_salarios then return true; end if;
  if d.responsavel = auth.uid() then return true; end if;
  return exists (select 1 from public.escritorio_acessos where escritorio_id = esc and user_id = auth.uid() and depto = 'dp' and ver_salarios);
end $$;
create or replace function public.apura_salarios_protegidos(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select d.protege_salarios from public.escritorio_deptos d
                    where d.escritorio_id = public.apura_empresa_no_escritorio(e) and d.depto = 'dp'), false);
$$;
-- de uma vez para várias empresas: quais têm salários protegidos e se quem pergunta pode ver
create or replace function public.apura_salarios_info(ids uuid[])
returns table (empresa_id uuid, protegido boolean, ve boolean)
language sql stable security definer set search_path = public as $$
  select x.id, public.apura_salarios_protegidos(x.id), public.apura_ve_salario(x.id)
    from unnest(ids) as x(id) where public.apura_pode(x.id, 'dp', false);
$$;
grant execute on function public.apura_pode(uuid, text, boolean), public.apura_ve_salario(uuid), public.apura_no_escritorio(uuid),
  public.apura_salarios_protegidos(uuid), public.apura_salarios_info(uuid[]) to authenticated;

-- regras por departamento nas tabelas de cada módulo (ver e editar separados)
do $$
declare t text; d text;
begin
  foreach t in array array['guias','notas_transferidas','produtos_aprendidos','regimes','auditorias','precos','funcionarios'] loop
    d := case t when 'precos' then 'compras' when 'funcionarios' then 'dp' else 'fiscal' end;
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists %I_all on public.%I', t, t);
    execute format('drop policy if exists %I_acesso on public.%I', t, t);
    execute format('drop policy if exists %I_ver on public.%I', t, t);
    execute format('drop policy if exists %I_incluir on public.%I', t, t);
    execute format('drop policy if exists %I_alterar on public.%I', t, t);
    execute format('drop policy if exists %I_apagar on public.%I', t, t);
    execute format('create policy %I_ver on public.%I for select to authenticated using (public.apura_pode(empresa_id, %L, false))', t, t, d);
    execute format('create policy %I_incluir on public.%I for insert to authenticated with check (public.apura_pode(empresa_id, %L, true))', t, t, d);
    execute format('create policy %I_alterar on public.%I for update to authenticated using (public.apura_pode(empresa_id, %L, true)) with check (public.apura_pode(empresa_id, %L, true))', t, t, d, d);
    execute format('create policy %I_apagar on public.%I for delete to authenticated using (public.apura_pode(empresa_id, %L, true))', t, t, d);
  end loop;
  -- apurações: o departamento vem do módulo gravado
  execute 'drop policy if exists apuracoes_all on public.apuracoes';
  execute 'drop policy if exists apuracoes_ver on public.apuracoes';
  execute 'drop policy if exists apuracoes_incluir on public.apuracoes';
  execute 'drop policy if exists apuracoes_alterar on public.apuracoes';
  execute 'drop policy if exists apuracoes_apagar on public.apuracoes';
  execute $p$create policy apuracoes_ver on public.apuracoes for select to authenticated
           using (public.apura_pode(empresa_id, public.apura_depto_modulo(dados->>'modulo'), false))$p$;
  execute $p$create policy apuracoes_incluir on public.apuracoes for insert to authenticated
           with check (public.apura_pode(empresa_id, public.apura_depto_modulo(dados->>'modulo'), true))$p$;
  execute $p$create policy apuracoes_alterar on public.apuracoes for update to authenticated
           using (public.apura_pode(empresa_id, public.apura_depto_modulo(dados->>'modulo'), true))
           with check (public.apura_pode(empresa_id, public.apura_depto_modulo(dados->>'modulo'), true))$p$;
  execute $p$create policy apuracoes_apagar on public.apuracoes for delete to authenticated
           using (public.apura_pode(empresa_id, public.apura_depto_modulo(dados->>'modulo'), true))$p$;
end $$;

-- ---------------------------------------------------------------------
-- 4) Proteção dos salários: o valor fica numa tabela separada que só o
--    responsável do DP (e quem ele liberar) consegue ler.
-- ---------------------------------------------------------------------
create table if not exists public.funcionarios_privado (
  funcionario_id  uuid primary key references public.funcionarios(id) on delete cascade deferrable initially deferred,
  empresa_id      uuid not null references public.empresas(id) on delete cascade,
  salario         numeric not null default 0,
  rescisao        jsonb,
  atualizado_em   timestamptz not null default now()
);
alter table public.funcionarios_privado enable row level security;
drop policy if exists func_privado_ver on public.funcionarios_privado;
create policy func_privado_ver on public.funcionarios_privado for select to authenticated using (public.apura_ve_salario(empresa_id));
revoke all on public.funcionarios_privado from anon;
grant select on public.funcionarios_privado to authenticated;

create or replace function public.apura_resc_lite(r jsonb) returns jsonb
language sql immutable as $$
  select case when r is null or jsonb_typeof(r) <> 'object' then r else jsonb_strip_nulls(jsonb_build_object(
    'paga', r->'paga', 'pagaEm', r->'pagaEm', 'pagaPor', r->'pagaPor', 'quem', r->'quem', 'em', r->'em', 'protegida', true,
    'resultado', jsonb_strip_nulls(jsonb_build_object('tipoNome', r#>'{resultado,tipoNome}', 'prazos', r#>'{resultado,prazos}')))) end;
$$;

create or replace function public.apura_func_protege() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.funcionarios_privado; r jsonb;
begin
  if coalesce(current_setting('apura.migrando', true), '') = '1' then return new; end if;
  if not public.apura_salarios_protegidos(new.empresa_id) then return new; end if;
  select * into p from public.funcionarios_privado where funcionario_id = new.id;
  if public.apura_ve_salario(new.empresa_id) or tg_op = 'INSERT' or not found then
    r := case when new.rescisao->>'protegida' = 'true' and p.rescisao is not null
              then p.rescisao || jsonb_build_object('paga', new.rescisao->'paga', 'pagaEm', new.rescisao->'pagaEm', 'pagaPor', new.rescisao->'pagaPor')
              else new.rescisao end;
    insert into public.funcionarios_privado (funcionario_id, empresa_id, salario, rescisao)
      values (new.id, new.empresa_id, case when new.salario = 0 and p.funcionario_id is not null then p.salario else new.salario end, r)
      on conflict (funcionario_id) do update set empresa_id = excluded.empresa_id, salario = excluded.salario, rescisao = excluded.rescisao, atualizado_em = now();
  else
    -- quem não vê salários: o salário guardado não muda; da rescisão só entra "paga", uma rescisão nova ou o cancelamento
    if new.rescisao is null then r := null;
    elsif new.rescisao->>'protegida' = 'true' then
      r := coalesce(p.rescisao, '{}'::jsonb) || jsonb_build_object('paga', new.rescisao->'paga', 'pagaEm', new.rescisao->'pagaEm', 'pagaPor', new.rescisao->'pagaPor');
    else r := new.rescisao; end if;
    update public.funcionarios_privado set empresa_id = new.empresa_id, rescisao = r, atualizado_em = now() where funcionario_id = new.id;
  end if;
  select rescisao into r from public.funcionarios_privado where funcionario_id = new.id;
  new.salario := 0;
  new.rescisao := public.apura_resc_lite(r);
  return new;
end $$;
drop trigger if exists funcionarios_protege on public.funcionarios;
create trigger funcionarios_protege before insert or update on public.funcionarios for each row execute function public.apura_func_protege();

-- liga ou desliga a proteção (só o responsável do DP): copia os valores para o lugar certo
create or replace function public.apura_proteger_salarios(esc uuid, ligar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d public.escritorio_deptos;
begin
  select * into d from public.escritorio_deptos where escritorio_id = esc and depto = 'dp';
  if not found or d.responsavel is distinct from auth.uid() then raise exception 'Só o responsável pelo Departamento Pessoal pode mudar a proteção dos salários.'; end if;
  perform set_config('apura.migrando', '1', true);
  if ligar then
    insert into public.funcionarios_privado (funcionario_id, empresa_id, salario, rescisao)
      select f.id, f.empresa_id, f.salario, f.rescisao from public.funcionarios f join public.empresas emp on emp.id = f.empresa_id
       where public.apura_empresa_no_escritorio(emp.id) = esc and coalesce(f.rescisao->>'protegida', '') <> 'true'
      on conflict (funcionario_id) do update set salario = excluded.salario, rescisao = excluded.rescisao, atualizado_em = now();
    update public.funcionarios f set salario = 0, rescisao = public.apura_resc_lite(p.rescisao)
      from public.funcionarios_privado p where p.funcionario_id = f.id and public.apura_empresa_no_escritorio(f.empresa_id) = esc;
  else
    update public.funcionarios f set salario = p.salario,
           rescisao = case when p.rescisao is null then null else p.rescisao || jsonb_build_object('paga', f.rescisao->'paga', 'pagaEm', f.rescisao->'pagaEm', 'pagaPor', f.rescisao->'pagaPor') end
      from public.funcionarios_privado p where p.funcionario_id = f.id and public.apura_empresa_no_escritorio(f.empresa_id) = esc;
  end if;
  update public.escritorio_deptos set protege_salarios = ligar, atualizado_em = now() where escritorio_id = esc and depto = 'dp';
  perform set_config('apura.migrando', '', true);
end $$;

-- ---------------------------------------------------------------------
-- 5) Funções do escritório compartilhado
-- ---------------------------------------------------------------------
create or replace function public.apura_codigo_novo(prefixo text) returns text
language plpgsql volatile as $$
declare c text; letras text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int;
begin
  c := prefixo || '-';
  for i in 1..8 loop c := c || substr(letras, 1 + floor(random() * length(letras))::int, 1); if i = 4 then c := c || '-'; end if; end loop;
  return c;
end $$;

-- convite do escritório (dono, ou membro com permissão de convidar)
create or replace function public.apura_convite_escritorio(esc uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.apura_ativo() or not (exists (select 1 from public.escritorios where id = esc and owner = auth.uid())
     or exists (select 1 from public.escritorio_membros where escritorio_id = esc and user_id = auth.uid() and pode_convidar)) then
    raise exception 'Você não tem permissão para convidar pessoas para este escritório.';
  end if;
  loop c := public.apura_codigo_novo('ESC'); exit when not exists (select 1 from public.convites_escritorio where codigo = c); end loop;
  insert into public.convites_escritorio (codigo, escritorio_id, criado_por, expira_em) values (c, esc, auth.uid(), now() + interval '24 hours');
  return c;
end $$;

-- confere o convite antes de entrar (não gasta o código)
create or replace function public.apura_ver_convite(c text) returns json
language plpgsql stable security definer set search_path = public as $$
declare r public.convites_escritorio; s public.escritorios;
begin
  if auth.uid() is null or not public.apura_ativo() then raise exception 'Usuário não autenticado'; end if;
  select * into r from public.convites_escritorio where codigo = upper(trim(c));
  if not found then raise exception 'Código não encontrado. Confira as letras e os números.'; end if;
  if r.usado_em is not null then raise exception 'Este código já foi usado. Peça um novo.'; end if;
  if r.expira_em < now() then raise exception 'Este código expirou. Peça um novo.'; end if;
  select * into s from public.escritorios where id = r.escritorio_id;
  if s.owner = auth.uid() or exists (select 1 from public.escritorio_membros where escritorio_id = s.id and user_id = auth.uid()) then
    raise exception 'Você já está neste escritório.';
  end if;
  return json_build_object('escritorio_id', s.id, 'nome', s.nome,
    'dono', coalesce((select nome from public.perfis where id = s.owner), ''),
    'empresas', (select count(*) from public.empresas e where public.apura_empresa_no_escritorio(e.id) = s.id),
    'cnpjs', coalesce((select json_agg(e.cnpj) from public.empresas e where public.apura_empresa_no_escritorio(e.id) = s.id), '[]'::json));
end $$;

-- junta a empresa "origem" (do usuário) com a "destino" (mesmo CNPJ, já no escritório):
-- as linhas que podem mudar de empresa mudam; as que repetem ficam na origem, que é guardada e escondida.
create or replace function public.apura_juntar_empresa(origem uuid, destino uuid, esc uuid) returns json
language plpgsql security definer set search_path = public as $$
declare t text; ids jsonb; movidos jsonb := '{}'::jsonb; ficaram jsonb := '{}'::jsonb; n int; o public.empresas;
  conflito text;
begin
  select * into o from public.empresas where id = origem;
  for t, conflito in select * from (values
      ('guias', null), ('notas_transferidas', null), ('historico', null), ('apuracoes', null), ('regimes', null),
      ('auditorias', null), ('preenchimentos', null),
      ('produtos_aprendidos', 'x.chave = y.chave'),
      ('precos', 'x.chave_nota = y.chave_nota and x.chave_prod = y.chave_prod'),
      ('certificados', 'true'), ('certificados_dado', 'true'), ('captura_config', 'true'),
      ('notas_capturadas', 'x.tipo = y.tipo and x.chave = y.chave'),
      ('captura_estado', 'x.servico = y.servico'),
      ('funcionarios', 'x.cpf <> '''' and x.cpf = y.cpf'),
      ('atividades_feitas', 'x.atividade_id = y.atividade_id and x.competencia = y.competencia'),
      ('favoritos', 'x.user_id = y.user_id')) as v(a, b) loop
    if to_regclass('public.' || t) is null then continue; end if;
    if t in ('certificados','certificados_dado','captura_config','captura_estado','favoritos') then
      -- tabelas sem coluna id: guarda a linha inteira
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.empresa_id = $1 and not exists (select 1 from public.%I y where y.empresa_id = $2 and %s)', t, t, conflito) into ids using origem, destino;
      execute format('update public.%I x set empresa_id = $2 where x.empresa_id = $1 and not exists (select 1 from public.%I y where y.empresa_id = $2 and %s)', t, t, conflito) using origem, destino;
    else
      if conflito is null then
        execute format('select coalesce(jsonb_agg(x.id), ''[]''::jsonb) from public.%I x where x.empresa_id = $1', t) into ids using origem;
      else
        execute format('select coalesce(jsonb_agg(x.id), ''[]''::jsonb) from public.%I x where x.empresa_id = $1 and not exists (select 1 from public.%I y where y.empresa_id = $2 and %s)', t, t, conflito) into ids using origem, destino;
      end if;
      execute format('update public.%I set empresa_id = $2 where id::text in (select jsonb_array_elements_text($3))', t) using origem, destino, ids;
    end if;
    if jsonb_array_length(ids) > 0 then movidos := movidos || jsonb_build_object(t, ids); end if;
    execute format('select count(*) from public.%I where empresa_id = $1', t) into n using origem;
    if n > 0 then ficaram := ficaram || jsonb_build_object(t, n); end if;
  end loop;
  -- dados particulares dos funcionários acompanham a ficha
  update public.funcionarios_privado p set empresa_id = destino from public.funcionarios f where f.id = p.funcionario_id and f.empresa_id = destino and p.empresa_id = origem;
  -- lembretes que citavam a empresa de origem passam a citar a de destino
  update public.atividades set alcance = jsonb_set(alcance, '{empresas}',
      (select coalesce(jsonb_agg(case when x = to_jsonb(origem::text) then to_jsonb(destino::text) else x end), '[]'::jsonb) from jsonb_array_elements(alcance->'empresas') x))
    where alcance->'empresas' @> to_jsonb(array[origem::text]);
  -- filiais que apontavam para a matriz de origem
  update public.empresas set perfil_fiscal = jsonb_set(perfil_fiscal, '{matriz_id}', to_jsonb(destino::text))
    where perfil_fiscal->>'matriz_id' = origem::text;
  insert into public.apura_juncoes (user_id, escritorio_id, origem, destino, empresa_origem, movidos, ficaram)
    values (auth.uid(), esc, origem, destino, to_jsonb(o), movidos, ficaram);
  update public.empresas set juntada_com = destino, juntada_em = now(), escritorio_id = null where id = origem;
  return json_build_object('movidos', movidos, 'ficaram', ficaram);
end $$;
revoke all on function public.apura_juntar_empresa(uuid, uuid, uuid) from public, anon, authenticated;

-- leva empresas minhas para o escritório (só as escolhidas). CNPJ que já existe lá é juntado.
create or replace function public.apura_mover_empresas(esc uuid, ids uuid[]) returns json
language plpgsql security definer set search_path = public as $$
declare e public.empresas; dest uuid; movidas int := 0; juntadas int := 0; protege boolean; lst jsonb := '[]'::jsonb;
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Você não está neste escritório.'; end if;
  select protege_salarios into protege from public.escritorio_deptos where escritorio_id = esc and depto = 'dp';
  perform set_config('apura.migrando', '1', true);
  for e in select * from public.empresas where id = any(ids) and owner = auth.uid() and juntada_com is null loop
    select x.id into dest from public.empresas x
     where x.cnpj = e.cnpj and x.id <> e.id and public.apura_empresa_no_escritorio(x.id) = esc limit 1;
    if dest is not null then
      perform public.apura_juntar_empresa(e.id, dest, esc); juntadas := juntadas + 1;
      lst := lst || jsonb_build_object('cnpj', e.cnpj, 'razao', e.razao, 'juntada', true);
    else
      update public.empresas set escritorio_id = esc where id = e.id; movidas := movidas + 1;
      lst := lst || jsonb_build_object('cnpj', e.cnpj, 'razao', e.razao, 'juntada', false);
    end if;
    dest := null;
  end loop;
  perform set_config('apura.migrando', '', true);
  -- escritório com salários protegidos: as fichas que chegaram também ficam protegidas
  if coalesce(protege, false) then
    insert into public.funcionarios_privado (funcionario_id, empresa_id, salario, rescisao)
      select f.id, f.empresa_id, f.salario, f.rescisao from public.funcionarios f
       where public.apura_empresa_no_escritorio(f.empresa_id) = esc and coalesce(f.rescisao->>'protegida', '') <> 'true'
         and not exists (select 1 from public.funcionarios_privado p where p.funcionario_id = f.id)
      on conflict (funcionario_id) do nothing;
    perform set_config('apura.migrando', '1', true);
    update public.funcionarios f set salario = 0, rescisao = public.apura_resc_lite(p.rescisao)
      from public.funcionarios_privado p where p.funcionario_id = f.id and public.apura_empresa_no_escritorio(f.empresa_id) = esc and (f.salario <> 0 or coalesce(f.rescisao->>'protegida','') <> 'true');
    perform set_config('apura.migrando', '', true);
  end if;
  return json_build_object('movidas', movidas, 'juntadas', juntadas, 'empresas', lst);
end $$;

-- entra no escritório com o convite e leva as empresas escolhidas
create or replace function public.apura_entrar_escritorio(c text, ids uuid[]) returns json
language plpgsql security definer set search_path = public as $$
declare r public.convites_escritorio; res json;
begin
  if auth.uid() is null or not public.apura_ativo() then raise exception 'Usuário não autenticado'; end if;
  select * into r from public.convites_escritorio where codigo = upper(trim(c)) for update;
  if not found then raise exception 'Código não encontrado. Confira as letras e os números.'; end if;
  if r.usado_em is not null then raise exception 'Este código já foi usado. Peça um novo.'; end if;
  if r.expira_em < now() then raise exception 'Este código expirou. Peça um novo.'; end if;
  if exists (select 1 from public.escritorios where id = r.escritorio_id and owner = auth.uid()) then raise exception 'Este escritório já é seu.'; end if;
  insert into public.escritorio_membros (escritorio_id, user_id) values (r.escritorio_id, auth.uid()) on conflict do nothing;
  update public.convites_escritorio set usado_por = auth.uid(), usado_em = now() where codigo = r.codigo;
  res := public.apura_mover_empresas(r.escritorio_id, coalesce(ids, '{}'));
  return json_build_object('escritorio_id', r.escritorio_id, 'nome', (select nome from public.escritorios where id = r.escritorio_id), 'resultado', res);
end $$;

-- tira empresas minhas do escritório (voltam para "Geral")
create or replace function public.apura_retirar_empresas(esc uuid, ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.apura_no_escritorio(esc) then raise exception 'Você não está neste escritório.'; end if;
  update public.empresas set escritorio_id = null where id = any(ids) and owner = auth.uid() and escritorio_id = esc;
  get diagnostics n = row_count; return n;
end $$;

-- limpa o que era da pessoa no escritório (ao sair ou ser removida)
create or replace function public.apura_limpar_membro(esc uuid, u uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.escritorio_membros where escritorio_id = esc and user_id = u;
  delete from public.escritorio_acessos where escritorio_id = esc and user_id = u;
  update public.escritorio_deptos set responsavel = null where escritorio_id = esc and responsavel = u;
  update public.escritorio_deptos set proposto = null where escritorio_id = esc and proposto = u;
  update public.empresas set escritorio_id = null where escritorio_id = esc and owner = u;
end $$;
revoke all on function public.apura_limpar_membro(uuid, uuid) from public, anon, authenticated;

create or replace function public.apura_sair_escritorio(esc uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.escritorio_membros where escritorio_id = esc and user_id = auth.uid()) then raise exception 'Você não é membro deste escritório.'; end if;
  perform public.apura_limpar_membro(esc, auth.uid());
end $$;

create or replace function public.apura_remover_do_escritorio(esc uuid, u uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.escritorios where id = esc and owner = auth.uid()) or not public.apura_ativo() then raise exception 'Só o dono do escritório pode remover pessoas.'; end if;
  perform public.apura_limpar_membro(esc, u);
end $$;

-- quem está no escritório, com o que cada um pode
create or replace function public.apura_escritorio_pessoas(esc uuid)
returns table (user_id uuid, nome text, email text, dono boolean, desde timestamptz, pode_gerar_codigo_empresa boolean, pode_convidar boolean, empresas bigint, acessos jsonb)
language sql stable security definer set search_path = public as $$
  select s.owner, coalesce(p.nome, ''), u.email::text, true, s.criado_em, true, true,
         (select count(*) from public.empresas e where e.owner = s.owner and public.apura_empresa_no_escritorio(e.id) = esc),
         coalesce((select jsonb_object_agg(a.depto, jsonb_build_object('nivel', a.nivel, 'ver_salarios', a.ver_salarios)) from public.escritorio_acessos a where a.escritorio_id = esc and a.user_id = s.owner), '{}'::jsonb)
    from public.escritorios s join auth.users u on u.id = s.owner left join public.perfis p on p.id = s.owner
   where s.id = esc and public.apura_no_escritorio(esc)
  union all
  select m.user_id, coalesce(p.nome, ''), u.email::text, false, m.criado_em, m.pode_gerar_codigo_empresa, m.pode_convidar,
         (select count(*) from public.empresas e where e.owner = m.user_id and public.apura_empresa_no_escritorio(e.id) = esc),
         coalesce((select jsonb_object_agg(a.depto, jsonb_build_object('nivel', a.nivel, 'ver_salarios', a.ver_salarios)) from public.escritorio_acessos a where a.escritorio_id = esc and a.user_id = m.user_id), '{}'::jsonb)
    from public.escritorio_membros m join auth.users u on u.id = m.user_id left join public.perfis p on p.id = m.user_id
   where m.escritorio_id = esc and public.apura_no_escritorio(esc);
$$;

-- o dono dá ou tira as permissões de gerar código e de convidar
create or replace function public.apura_definir_poderes(esc uuid, u uuid, gerar_empresa boolean, convidar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.escritorios where id = esc and owner = auth.uid()) or not public.apura_ativo() then raise exception 'Só o dono do escritório muda essas permissões.'; end if;
  update public.escritorio_membros set pode_gerar_codigo_empresa = gerar_empresa, pode_convidar = convidar where escritorio_id = esc and user_id = u;
end $$;

-- responsável por departamento: o dono indica; se já houver outro responsável, ele precisa aceitar a troca
create or replace function public.apura_definir_responsavel(esc uuid, dep text, u uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d public.escritorio_deptos; s_owner uuid;
begin
  if dep not in ('fiscal','compras','dp') then raise exception 'Departamento inválido.'; end if;
  select owner into s_owner from public.escritorios where id = esc;
  if u is not null and not (u = s_owner or exists (select 1 from public.escritorio_membros where escritorio_id = esc and user_id = u)) then raise exception 'Essa pessoa não está no escritório.'; end if;
  insert into public.escritorio_deptos (escritorio_id, depto) values (esc, dep) on conflict do nothing;
  select * into d from public.escritorio_deptos where escritorio_id = esc and depto = dep;
  if d.responsavel = auth.uid() then
    -- o próprio responsável passa adiante (ou deixa sem ninguém)
    if u is null and d.protege_salarios then raise exception 'Desligue a proteção dos salários antes de deixar o DP sem responsável.'; end if;
    update public.escritorio_deptos set responsavel = u, proposto = null, atualizado_em = now() where escritorio_id = esc and depto = dep;
    return 'definido';
  end if;
  if s_owner is distinct from auth.uid() or not public.apura_ativo() then raise exception 'Só o dono do escritório ou o responsável atual pode mudar o responsável.'; end if;
  if d.responsavel is null or d.responsavel = u then
    update public.escritorio_deptos set responsavel = u, proposto = null, atualizado_em = now() where escritorio_id = esc and depto = dep;
    return 'definido';
  end if;
  update public.escritorio_deptos set proposto = u, atualizado_em = now() where escritorio_id = esc and depto = dep;
  return 'aguardando';
end $$;

create or replace function public.apura_responder_responsavel(esc uuid, dep text, aceitar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare d public.escritorio_deptos;
begin
  select * into d from public.escritorio_deptos where escritorio_id = esc and depto = dep;
  if not found or d.responsavel is distinct from auth.uid() then raise exception 'Só o responsável atual responde a esta troca.'; end if;
  if aceitar and d.proposto is not null then
    update public.escritorio_deptos set responsavel = d.proposto, proposto = null, atualizado_em = now() where escritorio_id = esc and depto = dep;
  else
    update public.escritorio_deptos set proposto = null, atualizado_em = now() where escritorio_id = esc and depto = dep;
  end if;
end $$;

-- o que a pessoa pode em um departamento (quem define: o responsável; sem responsável, o dono do escritório)
create or replace function public.apura_definir_acesso(esc uuid, u uuid, dep text, niv text, salarios boolean) returns void
language plpgsql security definer set search_path = public as $$
declare resp uuid; s_owner uuid;
begin
  if dep not in ('fiscal','compras','dp') or niv not in ('nenhum','ver','editar') then raise exception 'Opção inválida.'; end if;
  select responsavel into resp from public.escritorio_deptos where escritorio_id = esc and depto = dep;
  select owner into s_owner from public.escritorios where id = esc;
  if not public.apura_ativo() or not (resp = auth.uid() or (resp is null and s_owner = auth.uid())) then
    raise exception 'Só o responsável por este departamento define quem vê e quem edita.';
  end if;
  insert into public.escritorio_acessos (escritorio_id, user_id, depto, nivel, ver_salarios, atualizado_por)
    values (esc, u, dep, niv, coalesce(salarios, false), auth.uid())
    on conflict (escritorio_id, user_id, depto) do update set nivel = excluded.nivel, ver_salarios = excluded.ver_salarios, atualizado_por = auth.uid(), atualizado_em = now();
end $$;

-- o que eu posso neste escritório (para a tela)
create or replace function public.apura_meus_poderes(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare s public.escritorios; m public.escritorio_membros; out json;
begin
  if not public.apura_no_escritorio(esc) then return null; end if;
  select * into s from public.escritorios where id = esc;
  select * into m from public.escritorio_membros where escritorio_id = esc and user_id = auth.uid();
  select json_build_object(
    'dono', s.owner = auth.uid(),
    'compartilhado', exists (select 1 from public.escritorio_membros where escritorio_id = esc),
    'pode_gerar_codigo_empresa', s.owner = auth.uid() or coalesce(m.pode_gerar_codigo_empresa, false),
    'pode_convidar', s.owner = auth.uid() or coalesce(m.pode_convidar, false),
    'deptos', coalesce((select json_object_agg(d.depto, json_build_object('responsavel', d.responsavel, 'proposto', d.proposto, 'protege_salarios', d.protege_salarios,
                 'eu_responsavel', d.responsavel = auth.uid(), 'proposto_a_mim', d.proposto = auth.uid())) from public.escritorio_deptos d where d.escritorio_id = esc), '{}'::json),
    'niveis', json_build_object(
       'fiscal', case when public.apura_pode_esc(esc, 'fiscal', true) then 'editar' when public.apura_pode_esc(esc, 'fiscal', false) then 'ver' else 'nenhum' end,
       'compras', case when public.apura_pode_esc(esc, 'compras', true) then 'editar' when public.apura_pode_esc(esc, 'compras', false) then 'ver' else 'nenhum' end,
       'dp', case when public.apura_pode_esc(esc, 'dp', true) then 'editar' when public.apura_pode_esc(esc, 'dp', false) then 'ver' else 'nenhum' end),
    'ver_salarios', public.apura_ve_salario_esc(esc)) into out;
  return out;
end $$;
-- versões por escritório (mesma regra de apura_pode, sem precisar de uma empresa)
create or replace function public.apura_pode_esc(esc uuid, dep text, editar boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare resp uuid; s_owner uuid; niv text;
begin
  if not public.apura_no_escritorio(esc) then return false; end if;
  if not exists (select 1 from public.escritorio_membros where escritorio_id = esc) then return true; end if;
  select responsavel into resp from public.escritorio_deptos where escritorio_id = esc and depto = dep;
  if resp = auth.uid() then return true; end if;
  select owner into s_owner from public.escritorios where id = esc;
  if resp is null and s_owner = auth.uid() then return true; end if;
  select nivel into niv from public.escritorio_acessos where escritorio_id = esc and user_id = auth.uid() and depto = dep;
  niv := coalesce(niv, 'editar');
  if editar then return niv = 'editar'; end if;
  return niv in ('ver','editar');
end $$;
create or replace function public.apura_ve_salario_esc(esc uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare d public.escritorio_deptos;
begin
  if not public.apura_pode_esc(esc, 'dp', false) then return false; end if;
  select * into d from public.escritorio_deptos where escritorio_id = esc and depto = 'dp';
  if not found or not d.protege_salarios or d.responsavel = auth.uid() then return true; end if;
  return exists (select 1 from public.escritorio_acessos where escritorio_id = esc and user_id = auth.uid() and depto = 'dp' and ver_salarios);
end $$;

-- código da empresa: o dono dela, o dono do escritório ou quem recebeu a permissão
create or replace function public.apura_gerar_codigo(e uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text; esc uuid;
begin
  esc := public.apura_empresa_no_escritorio(e);
  if not public.apura_ativo() or not (
       exists (select 1 from public.empresas where id = e and owner = auth.uid())
       or (esc is not null and exists (select 1 from public.escritorios where id = esc and owner = auth.uid()))
       or (esc is not null and exists (select 1 from public.escritorio_membros where escritorio_id = esc and user_id = auth.uid() and pode_gerar_codigo_empresa))) then
    raise exception 'Você não tem permissão para gerar o código desta empresa.';
  end if;
  loop c := public.apura_codigo_novo('APR'); exit when not exists (select 1 from public.codigos_compartilhamento where codigo = c); end loop;
  insert into public.codigos_compartilhamento (codigo, empresa_id, criado_por, expira_em) values (c, e, auth.uid(), now() + interval '24 hours');
  return c;
end $$;

grant execute on function public.apura_convite_escritorio(uuid), public.apura_ver_convite(text), public.apura_mover_empresas(uuid, uuid[]),
  public.apura_entrar_escritorio(text, uuid[]), public.apura_retirar_empresas(uuid, uuid[]), public.apura_sair_escritorio(uuid),
  public.apura_remover_do_escritorio(uuid, uuid), public.apura_escritorio_pessoas(uuid), public.apura_definir_poderes(uuid, uuid, boolean, boolean),
  public.apura_definir_responsavel(uuid, text, uuid), public.apura_responder_responsavel(uuid, text, boolean), public.apura_definir_acesso(uuid, uuid, text, text, boolean),
  public.apura_meus_poderes(uuid), public.apura_proteger_salarios(uuid, boolean), public.apura_gerar_codigo(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 6) Convenções coletivas (Departamento Pessoal)
-- ---------------------------------------------------------------------
create table if not exists public.convencoes_sindicatos (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references public.empresas(id) on delete cascade,
  cnpj             text not null,
  nome             text not null default '',
  uf               text not null default '',
  monitorar        boolean not null default true,
  status           text not null default 'novo' check (status in ('novo','ok','nova','vencida','vence','sem_registro','fora_do_ar')),
  status_texto     text not null default '',
  ultima_consulta  timestamptz,
  achados          jsonb not null default '[]'::jsonb,
  criado_por       uuid default auth.uid(),
  criado_em        timestamptz not null default now(),
  unique (empresa_id, cnpj)
);
create table if not exists public.convencoes (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references public.empresas(id) on delete cascade,
  sindicato_cnpj   text not null default '',
  registro         text not null default '',
  tipo             text not null default '',
  vigencia_ini     date,
  vigencia_fim     date,
  data_registro    date,
  origem           text not null default 'pdf' check (origem in ('pdf','mediador')),
  clausulas        jsonb not null default '[]'::jsonb,
  resumo           jsonb not null default '{}'::jsonb,
  arquivo          text not null default '',
  criado_por       uuid default auth.uid(),
  criado_em        timestamptz not null default now()
);
create index if not exists convencoes_emp on public.convencoes (empresa_id, sindicato_cnpj, vigencia_ini desc);
alter table public.convencoes_sindicatos enable row level security;
alter table public.convencoes enable row level security;
do $$
declare t text;
begin
  foreach t in array array['convencoes_sindicatos','convencoes'] loop
    execute format('drop policy if exists %I_ver on public.%I', t, t);
    execute format('drop policy if exists %I_mudar on public.%I', t, t);
    execute format('create policy %I_ver on public.%I for select to authenticated using (public.apura_pode(empresa_id, ''dp'', false))', t, t);
    execute format('create policy %I_mudar on public.%I for all to authenticated using (public.apura_pode(empresa_id, ''dp'', true)) with check (public.apura_pode(empresa_id, ''dp'', true))', t, t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- fila da consulta diária (chamada pelo agendamento com o segredo; não devolve dados da empresa, só o CNPJ do sindicato)
-- "conhecidos": números de registro das convenções já guardadas (para saber se a encontrada é nova)
drop function if exists public.apura_conv_fila(text, int);
create or replace function public.apura_conv_fila(p_segredo text, p_qtd int default 20) returns table (id uuid, cnpj text, uf text, conhecidos jsonb)
language sql stable security definer set search_path = public as $$
  select s.id, s.cnpj, s.uf,
         coalesce((select jsonb_agg(distinct c.registro) from public.convencoes c where c.empresa_id = s.empresa_id and c.sindicato_cnpj = s.cnpj and c.registro <> ''), '[]'::jsonb)
    from public.convencoes_sindicatos s
   where public.apura_cap_ok(p_segredo) and s.monitorar and (s.ultima_consulta is null or s.ultima_consulta < now() - interval '20 hours')
   order by s.ultima_consulta nulls first limit greatest(1, least(p_qtd, 50));
$$;
-- grava o resultado de uma consulta (pelo agendamento com o segredo, ou pelo usuário com acesso ao DP da empresa)
create or replace function public.apura_conv_resultado(p_segredo text, p_id uuid, p_status text, p_texto text, p_achados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s public.convencoes_sindicatos;
begin
  select * into s from public.convencoes_sindicatos where id = p_id;
  if not found then return; end if;
  if not (public.apura_cap_ok(p_segredo) or public.apura_pode(s.empresa_id, 'dp', false)) then raise exception 'Sem acesso'; end if;
  if p_status not in ('ok','nova','vencida','vence','sem_registro','fora_do_ar') then raise exception 'Situação inválida'; end if;
  update public.convencoes_sindicatos set status = p_status, status_texto = left(coalesce(p_texto, ''), 400),
    -- fora do ar: tenta de novo em cerca de 2 horas, não só no dia seguinte
    ultima_consulta = case when p_status = 'fora_do_ar' then now() - interval '18 hours' else now() end,
    achados = case when p_status = 'fora_do_ar' then achados else coalesce(p_achados, '[]'::jsonb) end
   where id = p_id;
end $$;
grant execute on function public.apura_conv_fila(text, int), public.apura_conv_resultado(text, uuid, text, text, jsonb) to anon, authenticated;

-- PDFs das convenções: pasta empresa/arquivo, quem pode ver o DP da empresa
insert into storage.buckets (id, name, public, file_size_limit)
  values ('convencoes', 'convencoes', false, 20971520)
  on conflict (id) do nothing;
drop policy if exists convencoes_pdf_ler on storage.objects;
drop policy if exists convencoes_pdf_enviar on storage.objects;
drop policy if exists convencoes_pdf_apagar on storage.objects;
create policy convencoes_pdf_ler on storage.objects for select to authenticated
  using (bucket_id = 'convencoes' and public.apura_pode_txt((storage.foldername(name))[1], 'dp', false));
create policy convencoes_pdf_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'convencoes' and public.apura_pode_txt((storage.foldername(name))[1], 'dp', true));
create policy convencoes_pdf_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'convencoes' and public.apura_pode_txt((storage.foldername(name))[1], 'dp', true));

-- consulta automática toda manhã (6h às 9h50, horário de Brasília) no Mediador, pelo site do apura.
-- cada chamada consulta o que der em poucos segundos; o que já foi consultado nas últimas 20 horas não entra de novo.
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ begin perform cron.unschedule('apura-convencoes'); exception when others then null; end $$;
select cron.schedule('apura-convencoes', '*/10 9-12 * * *', $cron$
  select net.http_post(
    url := 'https://apuraweb.com.br/.netlify/functions/apura-convencoes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-apura-cron', (select valor from public.apura_priv where chave = 'cron')),
    body := '{"acao":"auto"}'::jsonb,
    timeout_milliseconds := 30000)
$cron$);

notify pgrst, 'reload schema';
