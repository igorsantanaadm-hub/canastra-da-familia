-- =====================================================================
-- CANASTRA DA FAMÍLIA — Cadastro próprio com "código da família"
-- Execute uma vez no SQL Editor, DEPOIS do schema.sql.
-- Pode ser executado novamente sem problemas.
--
-- Fluxo: a pessoa cria a conta (e-mail + senha) → informa o código da
-- família → escolhe seu nome na lista (ou cadastra um novo) → conta ativa.
-- Sem o código correto ninguém consegue acesso aos dados.
-- =====================================================================

create extension if not exists pgcrypto;

-- Configurações privadas (nenhuma política de leitura: só funções SECURITY DEFINER acessam)
create table if not exists public.app_settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

-- Tentativas de entrar com código (proteção contra tentativa e erro)
create table if not exists public.join_attempts (
  id        bigint generated always as identity primary key,
  user_id   uuid not null,
  ok        boolean not null,
  at        timestamptz not null default now()
);
alter table public.join_attempts enable row level security;
revoke all on public.join_attempts from anon, authenticated;

create or replace function public.check_family_code(p_code text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare
  h text;
  fails int;
  v_ok boolean;
begin
  if auth.uid() is null then raise exception 'Faça login primeiro.'; end if;
  select count(*) into fails from public.join_attempts
   where user_id = auth.uid() and not join_attempts.ok and at > now() - interval '1 hour';
  if fails >= 5 then
    raise exception 'Muitas tentativas com código errado. Aguarde 1 hora ou peça ajuda ao administrador.';
  end if;
  select value into h from public.app_settings where key = 'family_code_hash';
  if h is null then raise exception 'O administrador ainda não definiu o código da família.'; end if;
  v_ok := crypt(upper(btrim(coalesce(p_code, ''))), h) = h;
  insert into public.join_attempts (user_id, ok) values (auth.uid(), v_ok);
  return v_ok;
end $$;

-- Admin define/troca o código (guardado apenas como hash)
create or replace function public.set_family_code(p_code text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Apenas o administrador pode alterar o código.'; end if;
  if char_length(btrim(coalesce(p_code, ''))) < 6 then raise exception 'O código deve ter pelo menos 6 caracteres.'; end if;
  insert into public.app_settings (key, value, updated_at)
  values ('family_code_hash', crypt(upper(btrim(p_code)), gen_salt('bf')), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

create or replace function public.family_code_info()
returns timestamptz language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then (select updated_at from public.app_settings where key = 'family_code_hash') end;
$$;

-- Lista os nomes ainda sem conta (só com o código correto).
-- Retorna {ok, error?, people?}. Não usa exceção para código errado, para que a
-- tentativa fique registrada (proteção contra tentativa e erro).
drop function if exists public.list_unlinked_participants(text);
create or replace function public.list_unlinked_participants(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.check_family_code(p_code) then
    return jsonb_build_object('ok', false, 'error', 'Código da família incorreto.');
  end if;
  return jsonb_build_object('ok', true, 'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
      from public.participants p
     where p.active and not exists (select 1 from public.profiles pr where pr.participant_id = p.id)), '[]'::jsonb));
end $$;

-- Entra na família: vincula a conta a um participante (existente ou novo) e ativa.
drop function if exists public.join_family(text, uuid, text);
create or replace function public.join_family(p_code text, p_participant_id uuid, p_new_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  prof public.profiles%rowtype;
  pid uuid;
begin
  select * into prof from public.profiles where id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'error', 'Conta não encontrada.'); end if;
  if prof.active then return jsonb_build_object('ok', true); end if;
  if prof.participant_id is not null then
    return jsonb_build_object('ok', false, 'error', 'Esta conta foi desativada pelo administrador.');
  end if;
  if not public.check_family_code(p_code) then
    return jsonb_build_object('ok', false, 'error', 'Código da família incorreto.');
  end if;

  if p_participant_id is not null then
    select id into pid from public.participants where id = p_participant_id and active for update;
    if pid is null then return jsonb_build_object('ok', false, 'error', 'Participante inválido.'); end if;
    if exists (select 1 from public.profiles where participant_id = pid) then
      return jsonb_build_object('ok', false, 'error', 'Este nome já está vinculado a outra conta. Fale com o administrador.');
    end if;
  else
    if char_length(btrim(coalesce(p_new_name, ''))) not between 2 and 60 then
      return jsonb_build_object('ok', false, 'error', 'Informe seu nome (2 a 60 letras).');
    end if;
    if exists (select 1 from public.participants where lower(btrim(name)) = lower(btrim(p_new_name))) then
      return jsonb_build_object('ok', false, 'error', 'Já existe um participante com esse nome. Escolha-o na lista ou use outro nome.');
    end if;
    insert into public.participants (name) values (btrim(p_new_name)) returning id into pid;
  end if;

  update public.profiles set participant_id = pid, active = true, role = 'familiar' where id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.check_family_code(text) from public, anon, authenticated;
revoke all on function public.set_family_code(text) from public, anon;
revoke all on function public.family_code_info() from public, anon;
revoke all on function public.list_unlinked_participants(text) from public, anon;
revoke all on function public.join_family(text, uuid, text) from public, anon;
grant execute on function public.set_family_code(text) to authenticated;
grant execute on function public.family_code_info() to authenticated;
grant execute on function public.list_unlinked_participants(text) to authenticated;
grant execute on function public.join_family(text, uuid, text) to authenticated;
