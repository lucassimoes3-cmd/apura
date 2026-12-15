-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v5 (versão 1.6)
-- Escritórios, compartilhamento de empresas, atividades (lembretes) e
-- aviso de "fatura sendo editada". Rode DEPOIS do schema_v4.sql.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- =====================================================================

-- 1) Dono da linha: definido na inclusão e nunca trocado numa alteração
--    (com empresas compartilhadas, outra pessoa pode alterar a linha)
create or replace function public.apura_forca_dono() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado'; end if;
  if tg_op = 'INSERT' then new.owner := auth.uid(); else new.owner := old.owner; end if;
  return new;
end $$;

-- 2) Escritórios (opcional): cada usuário organiza as empresas dele
create table if not exists public.escritorios (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome       text not null check (length(trim(nome)) > 0),
  descricao  text not null default '',
  criado_em  timestamptz not null default now()
);
alter table public.escritorios enable row level security;
drop policy if exists escritorios_all on public.escritorios;
create policy escritorios_all on public.escritorios for all to authenticated
  using (owner = auth.uid() and public.apura_ativo()) with check (owner = auth.uid() and public.apura_ativo());
drop trigger if exists escritorios_dono on public.escritorios;
create trigger escritorios_dono before insert or update on public.escritorios for each row execute function public.apura_forca_dono();
revoke all on public.escritorios from anon;
grant select, insert, update, delete on public.escritorios to authenticated;

alter table public.empresas add column if not exists escritorio_id uuid references public.escritorios(id) on delete set null;

-- 3) Quem mais tem acesso a uma empresa (compartilhamento)
create table if not exists public.empresa_membros (
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  escritorio_id  uuid references public.escritorios(id) on delete set null,   -- onde a empresa aparece para o convidado
  criado_em      timestamptz not null default now(),
  primary key (empresa_id, user_id)
);
create table if not exists public.codigos_compartilhamento (
  codigo      text primary key,
  empresa_id  uuid not null references public.empresas(id) on delete cascade,
  criado_por  uuid not null references auth.users(id) on delete cascade,
  expira_em   timestamptz not null,
  usado_por   uuid references auth.users(id) on delete set null,
  usado_em    timestamptz
);
alter table public.empresa_membros enable row level security;
alter table public.codigos_compartilhamento enable row level security;

-- acesso à empresa: dono ou convidado (e usuário não bloqueado)
create or replace function public.apura_acesso_empresa(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.apura_ativo() and (
    exists (select 1 from public.empresas where id = e and owner = auth.uid())
    or exists (select 1 from public.empresa_membros where empresa_id = e and user_id = auth.uid()));
$$;
create or replace function public.apura_acesso_empresa_txt(t text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin return public.apura_acesso_empresa(t::uuid); exception when others then return false; end $$;
-- a função antiga passa a significar "tenho acesso" (dono ou convidado)
create or replace function public.apura_minha_empresa(e uuid) returns boolean
language sql stable security definer set search_path = public as $$ select public.apura_acesso_empresa(e); $$;
grant execute on function public.apura_acesso_empresa(uuid) to authenticated;

drop policy if exists membros_ler on public.empresa_membros;
drop policy if exists membros_mudar on public.empresa_membros;
drop policy if exists membros_sair on public.empresa_membros;
create policy membros_ler on public.empresa_membros for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.empresas e where e.id = empresa_id and e.owner = auth.uid()));
create policy membros_mudar on public.empresa_membros for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy membros_sair on public.empresa_membros for delete to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.empresas e where e.id = empresa_id and e.owner = auth.uid()));
revoke all on public.empresa_membros, public.codigos_compartilhamento from anon;
grant select, update, delete on public.empresa_membros to authenticated;
drop policy if exists codigos_ler on public.codigos_compartilhamento;
create policy codigos_ler on public.codigos_compartilhamento for select to authenticated using (criado_por = auth.uid());
grant select on public.codigos_compartilhamento to authenticated;

-- 4) Regras de acesso refeitas: dono OU convidado
do $$
declare t text;
begin
  execute 'drop policy if exists empresas_all on public.empresas';
  execute 'drop policy if exists empresas_ler on public.empresas';
  execute 'drop policy if exists empresas_criar on public.empresas';
  execute 'drop policy if exists empresas_alterar on public.empresas';
  execute 'drop policy if exists empresas_excluir on public.empresas';
  execute 'create policy empresas_ler on public.empresas for select to authenticated using (public.apura_acesso_empresa(id))';
  execute 'create policy empresas_criar on public.empresas for insert to authenticated with check (owner = auth.uid() and public.apura_ativo())';
  execute 'create policy empresas_alterar on public.empresas for update to authenticated using (public.apura_acesso_empresa(id)) with check (public.apura_acesso_empresa(id))';
  execute 'create policy empresas_excluir on public.empresas for delete to authenticated using (owner = auth.uid() and public.apura_ativo())';
  foreach t in array array['guias','notas_transferidas','produtos_aprendidos','apuracoes','regimes'] loop
    execute format('drop policy if exists %I_all on public.%I', t, t);
    execute format('create policy %I_all on public.%I for all to authenticated
                    using (public.apura_acesso_empresa(empresa_id)) with check (public.apura_acesso_empresa(empresa_id))', t, t);
  end loop;
  execute 'drop policy if exists historico_select on public.historico';
  execute 'drop policy if exists historico_insert on public.historico';
  execute 'create policy historico_select on public.historico for select to authenticated
           using (public.apura_ativo() and ((empresa_id is null and owner = auth.uid()) or public.apura_acesso_empresa(empresa_id)))';
  execute 'create policy historico_insert on public.historico for insert to authenticated
           with check (owner = auth.uid() and public.apura_ativo() and (empresa_id is null or public.apura_acesso_empresa(empresa_id)))';
end $$;

-- empresa nova do convidado com o mesmo CNPJ: a regra única continua por dono
-- (o convidado vê a empresa do dono; não precisa cadastrar de novo)

-- 5) PDFs dos termos: quem tem acesso à empresa (pasta: usuario/empresa/arquivo)
drop policy if exists termos_ler on storage.objects;
drop policy if exists termos_enviar on storage.objects;
drop policy if exists termos_apagar on storage.objects;
create policy termos_ler on storage.objects for select to authenticated
  using (bucket_id = 'termos' and public.apura_acesso_empresa_txt((storage.foldername(name))[2]));
create policy termos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'termos' and (storage.foldername(name))[1] = auth.uid()::text and public.apura_acesso_empresa_txt((storage.foldername(name))[2]));
create policy termos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'termos' and public.apura_acesso_empresa_txt((storage.foldername(name))[2]));

-- 6) Funções do compartilhamento
create or replace function public.apura_gerar_codigo(e uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text; letras text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int;
begin
  if not exists (select 1 from public.empresas where id = e and owner = auth.uid()) or not public.apura_ativo() then
    raise exception 'Só o dono da empresa pode compartilhar';
  end if;
  loop
    c := 'APR-';
    for i in 1..8 loop c := c || substr(letras, 1 + floor(random() * length(letras))::int, 1); if i = 4 then c := c || '-'; end if; end loop;
    exit when not exists (select 1 from public.codigos_compartilhamento where codigo = c);
  end loop;
  insert into public.codigos_compartilhamento (codigo, empresa_id, criado_por, expira_em) values (c, e, auth.uid(), now() + interval '24 hours');
  return c;
end $$;

create or replace function public.apura_usar_codigo(c text, esc uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare r public.codigos_compartilhamento; emp public.empresas;
begin
  if auth.uid() is null or not public.apura_ativo() then raise exception 'Usuário não autenticado'; end if;
  select * into r from public.codigos_compartilhamento where codigo = upper(trim(c)) for update;
  if not found then raise exception 'Código não encontrado. Confira as letras e os números.'; end if;
  if r.usado_em is not null then raise exception 'Este código já foi usado. Peça um novo.'; end if;
  if r.expira_em < now() then raise exception 'Este código expirou. Peça um novo.'; end if;
  select * into emp from public.empresas where id = r.empresa_id;
  if emp.owner = auth.uid() then raise exception 'Esta empresa já é sua.'; end if;
  if exists (select 1 from public.empresas where owner = auth.uid() and cnpj = emp.cnpj) then
    raise exception 'Você já tem uma empresa com este CNPJ cadastrada. Exclua a sua antes de entrar na compartilhada.';
  end if;
  if esc is not null and not exists (select 1 from public.escritorios where id = esc and owner = auth.uid()) then esc := null; end if;
  insert into public.empresa_membros (empresa_id, user_id, escritorio_id) values (r.empresa_id, auth.uid(), esc)
    on conflict (empresa_id, user_id) do nothing;
  update public.codigos_compartilhamento set usado_por = auth.uid(), usado_em = now() where codigo = r.codigo;
  return json_build_object('empresa_id', emp.id, 'razao', emp.razao, 'estabelecimento', emp.estabelecimento);
end $$;

create or replace function public.apura_membros(e uuid)
returns table (user_id uuid, nome text, email text, desde timestamptz, dono boolean)
language sql stable security definer set search_path = public as $$
  select emp.owner, coalesce(p.nome, ''), u.email::text, emp.criado_em, true
    from public.empresas emp join auth.users u on u.id = emp.owner left join public.perfis p on p.id = emp.owner
   where emp.id = e and public.apura_acesso_empresa(e)
  union all
  select m.user_id, coalesce(p.nome, ''), u.email::text, m.criado_em, false
    from public.empresa_membros m join auth.users u on u.id = m.user_id left join public.perfis p on p.id = m.user_id
   where m.empresa_id = e and public.apura_acesso_empresa(e);
$$;
grant execute on function public.apura_gerar_codigo(uuid), public.apura_usar_codigo(text, uuid), public.apura_membros(uuid) to authenticated;

-- 7) Aviso de "fatura sendo editada" (evita duas pessoas salvando a mesma fatura)
alter table public.apuracoes add column if not exists editando_por uuid;
alter table public.apuracoes add column if not exists editando_nome text not null default '';
alter table public.apuracoes add column if not exists editando_em timestamptz;

-- 8) Atividades (lembretes recorrentes) e o que já foi feito em cada mês
create table if not exists public.atividades (
  id             uuid primary key default gen_random_uuid(),
  owner          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  escritorio_id  uuid references public.escritorios(id) on delete set null,
  titulo         text not null check (length(trim(titulo)) > 0),
  alcance        jsonb not null default '{"tipo":"uma","empresas":[],"regimes":[]}'::jsonb,
  repete         text not null default 'mensal' check (repete in ('mensal','unica')),
  dia            integer check (dia is null or dia between 1 and 31),
  mes_offset     integer not null default 1 check (mes_offset between 0 and 3),
  data_unica     date,
  antecedencia   integer not null default 3 check (antecedencia between 0 and 60),
  dia_util       text not null default 'antecipar' check (dia_util in ('antecipar','postergar','manter')),
  observacao     text not null default '',
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create table if not exists public.atividades_feitas (
  id            uuid primary key default gen_random_uuid(),
  owner         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  atividade_id  uuid not null references public.atividades(id) on delete cascade,
  empresa_id    uuid references public.empresas(id) on delete cascade,
  competencia   date not null,
  status        text not null default 'feita' check (status in ('feita','nao_se_aplica')),
  feito_nome    text not null default '',
  feito_em      timestamptz not null default now(),
  unique (atividade_id, empresa_id, competencia)
);
create unique index if not exists atividades_feitas_sem_empresa on public.atividades_feitas (atividade_id, competencia) where empresa_id is null;
alter table public.atividades enable row level security;
alter table public.atividades_feitas enable row level security;
-- vê a atividade: quem criou ou quem tem acesso a alguma empresa citada nela
create or replace function public.apura_ve_atividade(a public.atividades) returns boolean
language sql stable security definer set search_path = public as $$
  select a.owner = auth.uid() or exists (
    select 1 from jsonb_array_elements_text(coalesce(a.alcance->'empresas', '[]'::jsonb)) x where public.apura_acesso_empresa_txt(x));
$$;
drop policy if exists atividades_ler on public.atividades;
drop policy if exists atividades_criar on public.atividades;
drop policy if exists atividades_alterar on public.atividades;
drop policy if exists atividades_excluir on public.atividades;
create policy atividades_ler on public.atividades for select to authenticated using (public.apura_ativo() and public.apura_ve_atividade(atividades));
create policy atividades_criar on public.atividades for insert to authenticated with check (owner = auth.uid() and public.apura_ativo());
create policy atividades_alterar on public.atividades for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy atividades_excluir on public.atividades for delete to authenticated using (owner = auth.uid());
drop policy if exists feitas_all on public.atividades_feitas;
create policy feitas_all on public.atividades_feitas for all to authenticated
  using (public.apura_ativo() and ((empresa_id is null and owner = auth.uid()) or public.apura_acesso_empresa(empresa_id)))
  with check (public.apura_ativo() and ((empresa_id is null and owner = auth.uid()) or public.apura_acesso_empresa(empresa_id)));
do $$
declare t text;
begin
  foreach t in array array['atividades','atividades_feitas'] loop
    execute format('drop trigger if exists %I_dono on public.%I', t, t);
    execute format('create trigger %I_dono before insert or update on public.%I for each row execute function public.apura_forca_dono()', t, t);
  end loop;
end $$;
drop trigger if exists atividades_atualizado on public.atividades;
create trigger atividades_atualizado before update on public.atividades for each row execute function public.apura_atualizado_em();
revoke all on public.atividades, public.atividades_feitas from anon;
grant select, insert, update, delete on public.atividades, public.atividades_feitas to authenticated;

-- 9) Limpeza: guias do Fronteira repetidas (mesma empresa, receita, número e competência) — fica a mais recente
delete from public.guias g using public.guias h
 where g.modulo = 'fronteira' and h.modulo = 'fronteira' and g.empresa_id = h.empresa_id and g.competencia = h.competencia
   and g.receita = h.receita and coalesce(g.numero, '') = coalesce(h.numero, '')
   and (g.criado_em < h.criado_em or (g.criado_em = h.criado_em and g.id < h.id));
