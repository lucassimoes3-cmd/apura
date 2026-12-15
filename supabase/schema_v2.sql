-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v2 (Área Mestre + Fronteira)
--
-- Rode DEPOIS do schema.sql (que já está no seu Supabase).
-- Supabase > SQL Editor > New query > cole TODO este arquivo > Run.
-- Pode rodar de novo sem problema (é idempotente).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Administrador (acesso Mestre)
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.admins enable row level security;
drop policy if exists admins_select on public.admins;
create policy admins_select on public.admins for select to authenticated using (user_id = auth.uid());
revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;

create or replace function public.apura_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- O e-mail do Mestre (troque aqui se um dia mudar)
insert into public.admins (user_id)
  select id from auth.users where lower(email) = lower('lucassimoesassessoria@gmail.com')
  on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2) Perfis: bloqueio e último acesso
-- ---------------------------------------------------------------------
alter table public.perfis add column if not exists bloqueado boolean not null default false;
alter table public.perfis add column if not exists ultimo_acesso timestamptz;

-- o usuário só pode mudar o próprio NOME (não consegue se desbloquear)
revoke update on public.perfis from authenticated;
grant update (nome) on public.perfis to authenticated;

create or replace function public.apura_ativo() returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((select bloqueado from public.perfis where id = auth.uid()), false);
$$;

-- chamada no login: registra o acesso e informa se está bloqueado
create or replace function public.apura_registrar_acesso() returns json
language plpgsql security definer set search_path = public as $$
declare b boolean;
begin
  if auth.uid() is null then raise exception 'Usuário não autenticado'; end if;
  insert into public.perfis (id, nome) values (auth.uid(), '') on conflict (id) do nothing;
  update public.perfis set ultimo_acesso = now() where id = auth.uid() returning bloqueado into b;
  return json_build_object('bloqueado', coalesce(b,false), 'admin', public.apura_is_admin());
end $$;
grant execute on function public.apura_registrar_acesso() to authenticated;
grant execute on function public.apura_is_admin() to authenticated;

-- usuário bloqueado perde acesso a tudo (refaz as regras com essa condição)
do $$
declare t text;
begin
  execute 'drop policy if exists empresas_all on public.empresas';
  execute 'create policy empresas_all on public.empresas for all to authenticated
           using (owner = auth.uid() and public.apura_ativo()) with check (owner = auth.uid() and public.apura_ativo())';
  foreach t in array array['guias','notas_transferidas','produtos_aprendidos'] loop
    execute format('drop policy if exists %I_all on public.%I', t, t);
    execute format('create policy %I_all on public.%I for all to authenticated
                    using (owner = auth.uid() and public.apura_ativo())
                    with check (owner = auth.uid() and public.apura_ativo() and public.apura_minha_empresa(empresa_id))', t, t);
  end loop;
  execute 'drop policy if exists historico_select on public.historico';
  execute 'drop policy if exists historico_insert on public.historico';
  execute 'create policy historico_select on public.historico for select to authenticated using (owner = auth.uid() and public.apura_ativo())';
  execute 'create policy historico_insert on public.historico for insert to authenticated
           with check (owner = auth.uid() and public.apura_ativo() and (empresa_id is null or public.apura_minha_empresa(empresa_id)))';
end $$;

-- ---------------------------------------------------------------------
-- 3) Apurações do Fronteira (notas, decisões e resultado de cada mês)
-- ---------------------------------------------------------------------
create table if not exists public.apuracoes (
  id            uuid primary key default gen_random_uuid(),
  owner         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id    uuid not null references public.empresas(id) on delete cascade,
  competencia   date not null,
  modo          text not null default 'manual' check (modo in ('conferencia','manual')),
  status        text not null default 'rascunho' check (status in ('rascunho','calculada','concluida')),
  dados         jsonb not null default '{}'::jsonb,
  resultado     jsonb not null default '{}'::jsonb,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists apuracoes_empresa_idx on public.apuracoes(empresa_id, competencia);
alter table public.apuracoes enable row level security;
drop policy if exists apuracoes_all on public.apuracoes;
create policy apuracoes_all on public.apuracoes for all to authenticated
  using (owner = auth.uid() and public.apura_ativo())
  with check (owner = auth.uid() and public.apura_ativo() and public.apura_minha_empresa(empresa_id));
drop trigger if exists apuracoes_dono on public.apuracoes;
create trigger apuracoes_dono before insert or update on public.apuracoes for each row execute function public.apura_forca_dono();
drop trigger if exists apuracoes_atualizado on public.apuracoes;
create trigger apuracoes_atualizado before update on public.apuracoes for each row execute function public.apura_atualizado_em();
revoke all on public.apuracoes from anon;
grant select, insert, update, delete on public.apuracoes to authenticated;

-- ---------------------------------------------------------------------
-- 4) Tabelas fiscais (globais, editadas só pelo Mestre)
-- ---------------------------------------------------------------------
create table if not exists public.parametros (
  chave         text primary key,
  valor         jsonb not null,
  descricao     text not null default '',
  atualizado_em timestamptz not null default now()
);
create table if not exists public.tabela_st (
  id               bigserial primary key,
  cest             text not null,
  ncm              text[] not null default '{}',
  descricao        text not null default '',
  mva_original     numeric(8,2),
  mva_4            numeric(8,2),
  mva_7            numeric(8,2),
  mva_12           numeric(8,2),
  aliquota         numeric(6,2) not null default 20,
  fcp              numeric(6,2) not null default 0,
  vigencia_inicio  date not null default '2024-01-01',
  vigencia_fim     date,
  conferir         boolean not null default false,
  atualizado_em    timestamptz not null default now()
);
create index if not exists tabela_st_cest_idx on public.tabela_st(cest);
alter table public.parametros enable row level security;
alter table public.tabela_st  enable row level security;
drop policy if exists parametros_ler on public.parametros;
drop policy if exists parametros_mestre on public.parametros;
create policy parametros_ler on public.parametros for select to authenticated using (true);
create policy parametros_mestre on public.parametros for all to authenticated using (public.apura_is_admin()) with check (public.apura_is_admin());
drop policy if exists tabela_st_ler on public.tabela_st;
drop policy if exists tabela_st_mestre on public.tabela_st;
create policy tabela_st_ler on public.tabela_st for select to authenticated using (true);
create policy tabela_st_mestre on public.tabela_st for all to authenticated using (public.apura_is_admin()) with check (public.apura_is_admin());
revoke all on public.parametros, public.tabela_st from anon;
grant select, insert, update, delete on public.parametros, public.tabela_st to authenticated;
grant usage, select on sequence public.tabela_st_id_seq to authenticated;

insert into public.parametros (chave, valor, descricao) values
 ('aliquota_interna', '{"PB": 20}', 'Alíquota interna padrão por UF (%)'),
 ('aliquotas_interestaduais', '{"sul_sudeste": 7, "demais": 12, "importados": 4, "ufs_7": ["SP","RJ","MG","PR","SC","RS"]}',
  'Alíquota interestadual por origem. UFs do Sul/Sudeste (exceto ES) para o Norte/Nordeste/CO/ES = 7%; demais = 12%; importados (origem 1,2,3,8) = 4%'),
 ('carga_conv_52_91', '{"interna": 8.8}', 'Carga interna efetiva para máquinas e equipamentos do Conv. ICMS 52/91 (%)'),
 ('receitas', '[{"codigo":"1154","descricao":"ICMS Normal Fronteira"},{"codigo":"1106","descricao":"ICMS ST por Entradas"},{"codigo":"1108","descricao":"ICMS Diferencial de Alíquota"},{"codigo":"1124","descricao":"ICMS Simples Nacional Fronteira"},{"codigo":"1131","descricao":"ICMS ST por Entradas – Bebida Quente"}]',
  'Sugestões de receita exibidas no Fronteira'),
 ('tolerancia_conferencia', '{"valor": 0.05}', 'Diferença máxima (R$) para considerar que a nota confere com a SEFAZ')
on conflict (chave) do nothing;

-- ---------------------------------------------------------------------
-- 5) Avisos (comunicados do Mestre para todos)
-- ---------------------------------------------------------------------
create table if not exists public.avisos (
  id        uuid primary key default gen_random_uuid(),
  titulo    text not null,
  texto     text not null default '',
  nivel     text not null default 'info' check (nivel in ('info','atencao')),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.avisos enable row level security;
drop policy if exists avisos_ler on public.avisos;
drop policy if exists avisos_mestre on public.avisos;
create policy avisos_ler on public.avisos for select to authenticated using (ativo or public.apura_is_admin());
create policy avisos_mestre on public.avisos for all to authenticated using (public.apura_is_admin()) with check (public.apura_is_admin());
revoke all on public.avisos from anon;
grant select, insert, update, delete on public.avisos to authenticated;

-- ---------------------------------------------------------------------
-- 6) Chamados ("Falar com o suporte")
-- ---------------------------------------------------------------------
create table if not exists public.chamados (
  id            uuid primary key default gen_random_uuid(),
  owner         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  categoria     text not null default 'duvida' check (categoria in ('duvida','problema','sugestao')),
  assunto       text not null check (length(trim(assunto)) > 0),
  mensagem      text not null default '',
  contexto      text not null default '',
  status        text not null default 'aberto' check (status in ('aberto','respondido','resolvido')),
  resposta      text not null default '',
  respondido_em timestamptz,
  criado_em     timestamptz not null default now()
);
create index if not exists chamados_status_idx on public.chamados(status, criado_em desc);
alter table public.chamados enable row level security;
drop policy if exists chamados_ler on public.chamados;
drop policy if exists chamados_criar on public.chamados;
drop policy if exists chamados_mestre on public.chamados;
create policy chamados_ler on public.chamados for select to authenticated using (owner = auth.uid() or public.apura_is_admin());
create policy chamados_criar on public.chamados for insert to authenticated with check (owner = auth.uid() and public.apura_ativo());
create policy chamados_mestre on public.chamados for update to authenticated using (public.apura_is_admin()) with check (public.apura_is_admin());
drop trigger if exists chamados_dono on public.chamados;
create trigger chamados_dono before insert on public.chamados for each row execute function public.apura_forca_dono();
revoke all on public.chamados from anon;
grant select, insert, update on public.chamados to authenticated;

-- ---------------------------------------------------------------------
-- 7) Funções do Mestre (só funcionam para quem está em "admins")
--    O Mestre vê NÚMEROS e a lista de usuários — nunca os dados das empresas.
-- ---------------------------------------------------------------------
create or replace function public.apura_admin_resumo() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_is_admin() then raise exception 'Acesso restrito ao Mestre'; end if;
  return json_build_object(
    'usuarios',          (select count(*) from auth.users),
    'usuarios_ativos_30d', (select count(*) from public.perfis where ultimo_acesso > now() - interval '30 days'),
    'bloqueados',        (select count(*) from public.perfis where bloqueado),
    'empresas',          (select count(*) from public.empresas),
    'apuracoes_mes',     (select count(*) from public.apuracoes where criado_em > date_trunc('month', now())),
    'chamados_abertos',  (select count(*) from public.chamados where status = 'aberto'),
    'st_conferir',       (select count(*) from public.tabela_st where conferir)
  );
end $$;

create or replace function public.apura_admin_usuarios()
returns table (id uuid, email text, nome text, criado_em timestamptz, ultimo_acesso timestamptz, bloqueado boolean, empresas bigint, admin boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_is_admin() then raise exception 'Acesso restrito ao Mestre'; end if;
  return query
    select u.id, u.email::text, coalesce(p.nome,''), u.created_at, p.ultimo_acesso, coalesce(p.bloqueado,false),
           (select count(*) from public.empresas e where e.owner = u.id),
           exists (select 1 from public.admins a where a.user_id = u.id)
    from auth.users u left join public.perfis p on p.id = u.id
    order by u.created_at;
end $$;

create or replace function public.apura_admin_bloquear(alvo uuid, bloquear boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_is_admin() then raise exception 'Acesso restrito ao Mestre'; end if;
  if alvo = auth.uid() then raise exception 'Você não pode bloquear o seu próprio acesso'; end if;
  insert into public.perfis (id, nome) values (alvo, '') on conflict (id) do nothing;
  update public.perfis set bloqueado = bloquear where id = alvo;
end $$;

-- e-mails dos autores dos chamados (só o Mestre)
create or replace function public.apura_admin_emails(ids uuid[]) returns table (id uuid, email text, nome text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.apura_is_admin() then raise exception 'Acesso restrito ao Mestre'; end if;
  return query select u.id, u.email::text, coalesce(p.nome,'') from auth.users u left join public.perfis p on p.id = u.id where u.id = any(ids);
end $$;

revoke all on function public.apura_admin_resumo(), public.apura_admin_usuarios(), public.apura_admin_bloquear(uuid, boolean), public.apura_admin_emails(uuid[]) from public, anon;
grant execute on function public.apura_admin_resumo(), public.apura_admin_usuarios(), public.apura_admin_bloquear(uuid, boolean), public.apura_admin_emails(uuid[]) to authenticated;
