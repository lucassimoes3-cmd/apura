-- =====================================================================
-- apura. — Banco de dados · ATUALIZAÇÃO v22 (versão 1.24.1)
-- Área do Cliente: endereço próprio de cada escritório (apuraweb.com.br/cliente/nome)
-- para o login já abrir com a logo, as cores e o nome do escritório.
-- Só ACRESCENTA: nenhuma tabela ou dado existente é apagado ou mudado.
-- Pode rodar mais de uma vez. Supabase > SQL Editor > New query > Run.
-- Rode DEPOIS do schema_v21.sql.
-- =====================================================================

alter table public.cliente_marca add column if not exists endereco text;
do $$ begin
  alter table public.cliente_marca add constraint cliente_marca_endereco_fmt check (endereco is null or endereco ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$');
exception when duplicate_object then null; end $$;
create unique index if not exists cliente_marca_endereco on public.cliente_marca (endereco) where endereco is not null;

-- grava o endereço (só quem cuida da Área do Cliente)
create or replace function public.apura_cliente_endereco(esc uuid, p_endereco text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := nullif(lower(trim(coalesce(p_endereco, ''))), '');
begin
  if not public.apura_gere_clientes(esc) then raise exception 'Só o dono do escritório ou quem convida pessoas muda a Área do Cliente'; end if;
  if e is not null and e !~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$' then raise exception 'Use só letras minúsculas, números e hífen (de 3 a 40)'; end if;
  if e in ('admin', 'apura', 'apuraweb', 'cliente', 'login', 'suporte', 'api') then raise exception 'Este endereço não pode ser usado'; end if;
  insert into public.cliente_marca (escritorio_id, endereco) values (esc, e)
  on conflict (escritorio_id) do update set endereco = excluded.endereco, atualizado_em = now();
exception when unique_violation then raise exception 'Este endereço já é de outro escritório';
end $$;

-- tela de login do cliente (antes de entrar): só o nome, a logo e as cores do escritório daquele endereço
create or replace function public.apura_cliente_marca_publica(p_endereco text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('nome', coalesce(nullif(m.nome, ''), s.nome), 'logo', m.logo, 'paleta', m.paleta)
    from public.cliente_marca m join public.escritorios s on s.id = m.escritorio_id
   where m.endereco = lower(trim(p_endereco)) limit 1;
$$;

-- o endereço entra na leitura da marca (tela Marca do escritório)
create or replace function public.apura_cliente_marca(esc uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.apura_no_escritorio(esc) or exists (select 1 from public.cliente_acessos where escritorio_id = esc and user_id = auth.uid() and ativo)) then
    raise exception 'Sem acesso a este escritório';
  end if;
  return (select json_build_object('logo', logo, 'paleta', paleta, 'nome', nome, 'endereco', endereco) from public.cliente_marca where escritorio_id = esc);
end $$;
-- e no que o cliente logado recebe (para lembrar o endereço no celular dele)
create or replace function public.apura_cliente_eu() returns json
language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(auth.email(), ''));
begin
  if auth.uid() is null then return '[]'::json; end if;
  if em <> '' then
    update public.cliente_acessos set user_id = auth.uid(), vinculado_em = now() where user_id is null and lower(email) = em and ativo;
  end if;
  return coalesce((select json_agg(json_build_object(
      'id', a.id, 'nome', a.nome, 'escritorio_id', a.escritorio_id, 'escritorio', coalesce(nullif(m.nome, ''), s.nome),
      'logo', coalesce(m.logo, ''), 'paleta', coalesce(m.paleta, 'azul'), 'endereco', m.endereco,
      'empresas', coalesce((select json_agg(json_build_object('id', e.id, 'razao', e.razao, 'estabelecimento', e.estabelecimento, 'cnpj', e.cnpj) order by e.cnpj)
                             from public.empresas e where e.id = any(a.empresas) and e.juntada_com is null), '[]'::json)))
    from public.cliente_acessos a join public.escritorios s on s.id = a.escritorio_id left join public.cliente_marca m on m.escritorio_id = a.escritorio_id
   where a.user_id = auth.uid() and a.ativo), '[]'::json);
end $$;

revoke all on function public.apura_cliente_endereco(uuid, text), public.apura_cliente_marca_publica(text) from public;
grant execute on function public.apura_cliente_endereco(uuid, text) to authenticated;
grant execute on function public.apura_cliente_marca_publica(text) to anon, authenticated;
