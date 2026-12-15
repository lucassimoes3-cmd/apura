-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v4 (versão 1.5)
-- Rode DEPOIS do schema_v3.sql. Pode rodar mais de uma vez.
-- Supabase > SQL Editor > New query > cole TODO este arquivo > Run.
-- =====================================================================

-- 1) Guias ligadas à fatura (apuração) e dados da revisão enviada
alter table public.guias add column if not exists apuracao_id uuid references public.apuracoes(id) on delete set null;
alter table public.guias add column if not exists dados jsonb not null default '{}'::jsonb;

-- 2) Empresa: dia do vencimento do ISS retido (lei municipal) e competências fechadas
alter table public.empresas add column if not exists iss_dia integer check (iss_dia is null or (iss_dia between 1 and 31));
alter table public.empresas add column if not exists travas text[] not null default '{}';

-- 3) Regimes especiais (TARE, FAIN e outros) — cada usuário cadastra os das suas empresas
create table if not exists public.regimes (
  id             uuid primary key default gen_random_uuid(),
  owner          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  empresa_id     uuid not null references public.empresas(id) on delete cascade,
  tipo           text not null default 'TARE',
  numero         text not null default '',
  inicio         date,
  fim            date,
  resumo         text not null default '',
  fundamento     text not null default '',
  efeitos        jsonb not null default '[]'::jsonb,
  observacoes    text not null default '',
  arquivo        text not null default '',      -- caminho do PDF no Storage (pasta do usuário)
  arquivo_nome   text not null default '',
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create index if not exists regimes_empresa_idx on public.regimes(empresa_id);
alter table public.regimes enable row level security;
drop policy if exists regimes_all on public.regimes;
create policy regimes_all on public.regimes for all to authenticated
  using (owner = auth.uid() and public.apura_ativo())
  with check (owner = auth.uid() and public.apura_ativo() and public.apura_minha_empresa(empresa_id));
drop trigger if exists regimes_dono on public.regimes;
create trigger regimes_dono before insert or update on public.regimes for each row execute function public.apura_forca_dono();
drop trigger if exists regimes_atualizado on public.regimes;
create trigger regimes_atualizado before update on public.regimes for each row execute function public.apura_atualizado_em();
revoke all on public.regimes from anon;
grant select, insert, update, delete on public.regimes to authenticated;

-- 4) Espaço de arquivos para os PDFs dos termos (privado: cada usuário só vê a própria pasta)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('termos', 'termos', false, 20971520, array['application/pdf'])
  on conflict (id) do nothing;
drop policy if exists termos_ler on storage.objects;
drop policy if exists termos_enviar on storage.objects;
drop policy if exists termos_apagar on storage.objects;
create policy termos_ler on storage.objects for select to authenticated
  using (bucket_id = 'termos' and (storage.foldername(name))[1] = auth.uid()::text and public.apura_ativo());
create policy termos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'termos' and (storage.foldername(name))[1] = auth.uid()::text and public.apura_ativo());
create policy termos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'termos' and (storage.foldername(name))[1] = auth.uid()::text);

-- 5) Modelos de justificativa da revisão com o tipo de empresa a que se aplicam
update public.parametros set valor = jsonb_set(valor, '{modelos}', (
  select jsonb_agg(case
    when m->>'id' = 'A' and not (m ? 'para') then m || '{"para":"industria"}'::jsonb
    when m->>'id' = 'B' and not (m ? 'para') then m || '{"para":"alimentos"}'::jsonb
    when not (m ? 'para') then m || '{"para":"todas"}'::jsonb
    else m end) from jsonb_array_elements(valor->'modelos') m))
where chave = 'revisao' and jsonb_typeof(valor->'modelos') = 'array';

-- 6) Modelo de justificativa para uso e consumo / imobilizado (serve para qualquer tipo de empresa)
update public.parametros set valor = jsonb_set(valor, '{modelos}', (valor->'modelos') || '[{"id":"D","nome":"Uso e consumo / imobilizado","para":"todas","texto":"Solicitamos a revisão do valor cobrado, pois as mercadorias destinam-se a uso e consumo ou ao ativo imobilizado do estabelecimento, e não à comercialização, resultando em ICMS de {devido}, conforme planilha anexa."}]'::jsonb)
where chave = 'revisao' and jsonb_typeof(valor->'modelos') = 'array'
  and not exists (select 1 from jsonb_array_elements(valor->'modelos') m where m->>'id' = 'D');
