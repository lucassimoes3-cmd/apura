-- apura. 1.13.1 — "Baixar de novo": volta o marcador (NSU) da captura para o começo, com segurança
-- Rode uma vez no SQL Editor do Supabase. Pode rodar de novo sem problema.
alter table public.captura_estado add column if not exists reiniciado_em timestamptz;

create or replace function public.apura_cap_reiniciar(p_empresa uuid, p_servicos text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s text; v_ult timestamptz; feitos text[] := '{}'; espera jsonb := '{}'::jsonb;
begin
  if not public.apura_acesso_empresa(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  foreach s in array coalesce(p_servicos, '{}') loop
    if s not in ('nfe', 'cte', 'nfse') then continue; end if;
    select reiniciado_em into v_ult from public.captura_estado where empresa_id = p_empresa and servico = s;
    -- NF-e e CT-e: a SEFAZ bloqueia recomeço repetido (656); no máximo uma vez por hora
    if s in ('nfe', 'cte') and v_ult is not null and v_ult > now() - interval '1 hour' then
      espera := espera || jsonb_build_object(s, v_ult + interval '1 hour'); continue;
    end if;
    insert into public.captura_estado as c (empresa_id, servico, ult_nsu, prox, ultima, resultado, reiniciado_em)
      values (p_empresa, s, '0', null, now(), 'recomeçado pelo usuário', now())
    on conflict (empresa_id, servico) do update set ult_nsu = '0', resultado = 'recomeçado pelo usuário', reiniciado_em = now();
    feitos := feitos || s;
  end loop;
  return jsonb_build_object('reiniciados', to_jsonb(feitos), 'aguardar', espera);
end $$;
grant execute on function public.apura_cap_reiniciar(uuid, text[]) to authenticated;
notify pgrst, 'reload schema';
