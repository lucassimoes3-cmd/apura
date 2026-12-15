-- apura. 1.13.0 — filial sem certificado usa o certificado da matriz (mesmo CNPJ base, filial ligada à matriz no cadastro)
-- Rode uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.

-- certificado a usar para uma empresa: o próprio ou, se for filial ligada à matriz com o mesmo CNPJ base, o da matriz
create or replace function public.apura_cert_de(p_empresa uuid) returns table (dado text, origem uuid)
language sql stable security definer set search_path = public as $$
  select d.dado, d.empresa_id from public.certificados_dado d where d.empresa_id = p_empresa
  union all
  select d.dado, m.id
    from public.empresas f
    join public.empresas m on m.id::text = f.perfil_fiscal->>'matriz_id'
    join public.certificados_dado d on d.empresa_id = m.id
   where f.id = p_empresa
     and not exists (select 1 from public.certificados_dado x where x.empresa_id = p_empresa)
     and left(regexp_replace(coalesce(f.cnpj, ''), '\D', '', 'g'), 8) = left(regexp_replace(coalesce(m.cnpj, ''), '\D', '', 'g'), 8)
  limit 1;
$$;
revoke all on function public.apura_cert_de(uuid) from public, anon, authenticated;

create or replace function public.apura_tem_cert(p_empresa uuid) returns boolean
language sql stable security definer set search_path = public as $$ select exists (select 1 from public.apura_cert_de(p_empresa)); $$;
revoke all on function public.apura_tem_cert(uuid) from public, anon, authenticated;

-- carregar: agora com a IE e o certificado herdado da matriz (o usuário precisa ter acesso também à matriz)
create or replace function public.apura_cap_carregar(p_empresa uuid, p_segredo text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; v_dado text; v_orig uuid;
begin
  if not (public.apura_cap_ok(p_segredo) or public.apura_acesso_empresa(p_empresa)) then raise exception 'Sem acesso a esta empresa'; end if;
  select c.dado, c.origem into v_dado, v_orig from public.apura_cert_de(p_empresa) c;
  if v_orig is not null and v_orig <> p_empresa and not (public.apura_cap_ok(p_segredo) or public.apura_acesso_empresa(v_orig)) then v_dado := null; v_orig := null; end if;
  select jsonb_build_object(
    'cnpj', e.cnpj, 'uf', e.uf, 'ie', e.ie, 'razao', e.razao,
    'dado', v_dado, 'cert_matriz', (v_orig is not null and v_orig <> p_empresa),
    'estado', coalesce((select jsonb_object_agg(servico, jsonb_build_object('ult_nsu', ult_nsu, 'prox', prox)) from public.captura_estado where empresa_id = e.id), '{}'::jsonb),
    'pendentes', coalesce((select jsonb_agg(chave) from (select chave from public.notas_capturadas where empresa_id = e.id and tipo = 'nfe' and situacao = 'resumo' and not manifestada order by criado_em limit 20) x), '[]'::jsonb),
    'semXml', coalesce((select jsonb_agg(chave) from (select chave from public.notas_capturadas where empresa_id = e.id and tipo = 'nfe' and situacao = 'resumo' and manifestada order by criado_em limit 20) y), '[]'::jsonb))
  into r from public.empresas e where e.id = p_empresa;
  return r;
end $$;

-- filas da madrugada: filiais com o certificado da matriz também entram
create or replace function public.apura_cap_fila(p_segredo text, p_limite int default 5) returns setof uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.apura_cap_ok(p_segredo) then raise exception 'Segredo inválido'; end if;
  return query
    update public.captura_config c set ultima_auto = current_date
    where c.empresa_id in (select c2.empresa_id from public.captura_config c2
                           where c2.auto and (c2.ultima_auto is null or c2.ultima_auto < current_date) and public.apura_tem_cert(c2.empresa_id) limit p_limite)
    returning c.empresa_id;
end $$;

create or replace function public.apura_sefaz_fila(p_segredo text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.apura_cap_ok(p_segredo) then raise exception 'Segredo inválido'; end if;
  update public.captura_config c set sefaz_trava = now()
  where c.empresa_id = (select c2.empresa_id from public.captura_config c2
                        where c2.auto and (c2.sefaz_dia is null or c2.sefaz_dia < current_date)
                          and (c2.sefaz_trava is null or c2.sefaz_trava < now() - interval '2 minutes')
                          and public.apura_tem_cert(c2.empresa_id)
                        order by c2.sefaz_trava nulls first limit 1)
  returning c.empresa_id into v;
  return v;
end $$;

notify pgrst, 'reload schema';
