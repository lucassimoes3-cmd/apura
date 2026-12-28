-- apura. 1.28.2 — regime MEI no cadastro da empresa e guias de todos os módulos
-- O banco só aceitava Lucro Real, Lucro Presumido, Simples Nacional e Outro.
-- Pode rodar mais de uma vez.

alter table public.empresas drop constraint if exists empresas_regime_check;
alter table public.empresas add constraint empresas_regime_check
  check (regime in ('Lucro Real', 'Lucro Presumido', 'Simples Nacional', 'MEI', 'Outro'));

-- Guias e notas transferidas: o banco só aceitava os módulos Fronteira, SPED e NFS-e.
-- As guias do PIS e COFINS, do SPED Contribuições e do Simples Nacional eram recusadas ("Guias não lançadas").
do $$ declare c record; begin
  for c in select conname, conrelid::regclass as t from pg_constraint
           where contype = 'c' and conrelid in ('public.guias'::regclass, 'public.notas_transferidas'::regclass)
             and pg_get_constraintdef(oid) ilike '%modulo%' loop
    execute format('alter table %s drop constraint %I', c.t, c.conname);
  end loop;
end $$;
alter table public.guias add constraint guias_modulo_check check (length(trim(modulo)) > 0);
alter table public.notas_transferidas add constraint notas_transferidas_modulo_check check (length(trim(modulo)) > 0);
