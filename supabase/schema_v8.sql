-- apura. — schema v8: corrige "new row violates row-level security policy for table empresas" ao cadastrar empresa nova
-- Causa: ao gravar, o apura lê a empresa de volta; a regra de leitura consultava a própria tabela de empresas,
-- que ainda não enxergava a linha nova. Agora o dono é conferido direto na linha. Quem tinha acesso continua com o mesmo acesso.
-- Rode uma vez no SQL Editor do Supabase.

drop policy if exists empresas_ler on public.empresas;
create policy empresas_ler on public.empresas for select to authenticated
  using ((owner = auth.uid() and public.apura_ativo()) or public.apura_acesso_empresa(id));

drop policy if exists empresas_alterar on public.empresas;
create policy empresas_alterar on public.empresas for update to authenticated
  using ((owner = auth.uid() and public.apura_ativo()) or public.apura_acesso_empresa(id))
  with check ((owner = auth.uid() and public.apura_ativo()) or public.apura_acesso_empresa(id));

notify pgrst, 'reload schema';
