-- apura. versão 1.6.4 — comentário ao concluir uma atividade
-- Pode rodar mais de uma vez: não apaga nada.
alter table public.atividades_feitas add column if not exists comentario text not null default '';
notify pgrst, 'reload schema';
