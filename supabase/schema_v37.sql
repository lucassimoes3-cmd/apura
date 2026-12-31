-- apura. v37 · permissões que faltavam para o servidor (funções do Supabase) e para a lista de notas emitidas.
-- Sem elas: as notificações não cadastravam o aparelho (push_chaves 403), os lembretes e convites falhavam no servidor
-- e a tela "Notas emitidas e faturamento" do escritório não lia a tabela nfse_emitidas (403).
-- Só o necessário de cada tabela; o anon continua sem nada. O RLS das tabelas continua valendo para o authenticated.

-- notificações (apura-push e apura-lembrete)
grant select, insert on public.push_chaves to service_role;
grant select on public.push_cron to service_role;
grant select, insert on public.push_lembretes to service_role;
grant select, delete on public.push_inscricoes to service_role;
-- lembretes e convites (apura-lembrete e apura-convite)
grant select on public.cliente_itens to service_role;
grant select on public.cliente_acessos to service_role;
grant select on public.perfis to service_role;
grant insert on public.cliente_convites to service_role;
-- notas emitidas: o escritório lê pela própria política (apura_acesso_empresa); quem grava são os gatilhos e as funções do banco
grant select on public.nfse_emitidas to authenticated;
