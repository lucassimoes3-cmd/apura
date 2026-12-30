-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v31 (versão 1.30.0)
-- NFS-e pelo app do cliente: o app passa a receber o modelo da NFS-e da empresa
-- (serviços, códigos, impostos e tomadores que o escritório deixou prontos) e os dados do emitente;
-- numeração da DPS controlada no banco (nunca repete, mesmo com duas emissões ao mesmo tempo).
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v30.sql.
-- =====================================================================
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
    'empresa', (select json_build_object('uf', e.uf, 'cidade', coalesce(e.perfil_fiscal->>'cidade', ''), 'alvara', e.perfil_fiscal->'alvara', 'regime', e.regime, 'nfse', e.perfil_fiscal->'nfse', 'razao', e.razao, 'cnpj', e.cnpj, 'estabelecimento', e.estabelecimento) from public.empresas e where e.id = emp),
    'pix', (select m.pix from public.cliente_marca m where m.escritorio_id = esc),
    'certificado', (select json_build_object('validade', c.validade) from public.cliente_certificados c where c.empresa_id = emp),
    'msgs_nao_lidas', (select count(*) from public.cliente_msgs m where m.empresa_id = emp and not m.do_cliente and m.lido_em is null));
end $$;

revoke all on function public.apura_cli_meus(uuid) from public, anon;
grant execute on function public.apura_cli_meus(uuid) to authenticated;

-- numeração da DPS por empresa, série e ambiente (1 produção, 2 teste)
create table if not exists public.nfse_numeracao (
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  serie      text not null,
  amb        smallint not null check (amb in (1, 2)),
  ultimo     bigint not null default 0,
  primary key (empresa_id, serie, amb)
);
alter table public.nfse_numeracao enable row level security;
revoke all on public.nfse_numeracao from anon, authenticated;

create or replace function public.apura_nfse_proximo(p_empresa uuid, p_serie text, p_amb int) returns bigint
language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  if p_serie !~ '^[0-9]{1,5}$' or p_amb not in (1, 2) then raise exception 'Série ou ambiente inválido'; end if;
  insert into public.nfse_numeracao (empresa_id, serie, amb, ultimo) values (p_empresa, p_serie, p_amb, 1)
  on conflict (empresa_id, serie, amb) do update set ultimo = public.nfse_numeracao.ultimo + 1
  returning ultimo into n;
  return n;
end $$;
revoke all on function public.apura_nfse_proximo(uuid, text, int) from public, anon;
grant execute on function public.apura_nfse_proximo(uuid, text, int) to authenticated;
