-- =====================================================================
-- CANASTRA DA FAMÍLIA — Esquema do banco (Supabase / PostgreSQL)
-- Execute este arquivo inteiro no SQL Editor do Supabase (uma única vez).
-- Ele é idempotente na maior parte: pode ser executado novamente sem
-- apagar dados.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------

-- Participantes (jogadores). Nunca são apagados: apenas desativados.
create table if not exists public.participants (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  photo_url   text check (photo_url is null or photo_url ~* '^https://'),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists participants_name_unique
  on public.participants (lower(btrim(name)));

-- Perfis: um por conta do Supabase Auth.
create table if not exists public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  email           text,
  participant_id  uuid references public.participants (id),
  role            text not null default 'familiar' check (role in ('admin', 'familiar')),
  active          boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists profiles_participant_unique
  on public.profiles (participant_id) where participant_id is not null;

-- Partidas. O id é gerado no aparelho (UUID) para permitir registro
-- offline sem duplicidade.
create table if not exists public.matches (
  id               uuid primary key,
  mode             text not null check (mode in ('duplas', 'trios')),
  team_a           uuid[] not null,
  team_b           uuid[] not null,
  score_a          integer not null default 0 check (score_a between -100000 and 100000),
  score_b          integer not null default 0 check (score_b between -100000 and 100000),
  target           integer not null default 3000 check (target between 100 and 100000),
  status           text not null default 'em_andamento' check (status in ('em_andamento', 'finalizada')),
  result_type      text check (result_type in ('normal', 'extraordinario', 'desistencia')),
  winner           text check (winner in ('A', 'B')),
  forfeit_team     text check (forfeit_team in ('A', 'B')),
  end_reason       text check (end_reason is null or char_length(end_reason) <= 500),
  started_at       timestamptz not null default now(),
  ended_at         timestamptz,
  deleted          boolean not null default false,
  delete_reason    text check (delete_reason is null or char_length(delete_reason) <= 500),
  created_by       uuid references auth.users (id),
  created_by_name  text,
  created_at       timestamptz not null default now(),
  updated_by       uuid references auth.users (id),
  updated_by_name  text,
  updated_at       timestamptz not null default now(),
  version          integer not null default 1,

  constraint team_sizes check (
    cardinality(team_a) = case mode when 'duplas' then 2 else 3 end and
    cardinality(team_b) = case mode when 'duplas' then 2 else 3 end
  ),
  constraint teams_disjoint check (not (team_a && team_b)),
  constraint result_consistency check (
    (status = 'em_andamento' and result_type is null and winner is null
       and forfeit_team is null and ended_at is null)
    or
    (status = 'finalizada' and result_type is not null and ended_at is not null and (
       -- Vitória normal: alguém atingiu a meta e venceu quem tem mais pontos
       (result_type = 'normal' and forfeit_team is null and score_a <> score_b
          and greatest(score_a, score_b) >= target
          and winner = case when score_a > score_b then 'A' else 'B' end)
       or
       -- Encerramento extraordinário: vencedor pelo placar ou empate
       (result_type = 'extraordinario' and forfeit_team is null
          and (greatest(score_a, score_b) < target or score_a = score_b)
          and ((score_a = score_b and winner is null)
            or (score_a <> score_b and winner = case when score_a > score_b then 'A' else 'B' end)))
       or
       -- Desistência: a outra equipe vence, placar preservado
       (result_type = 'desistencia' and forfeit_team is not null
          and winner is not null and winner <> forfeit_team)
    ))
  )
);
create index if not exists matches_updated_at_idx on public.matches (updated_at);
create index if not exists matches_ended_at_idx on public.matches (ended_at);

-- Auditoria de todas as alterações.
create table if not exists public.audit_log (
  id               bigint generated always as identity primary key,
  entity           text not null,
  entity_id        text not null,
  action           text not null check (action in ('insert', 'update', 'delete')),
  changed_by       uuid,
  changed_by_name  text,
  changed_at       timestamptz not null default now(),
  old_data         jsonb,
  new_data         jsonb
);
create index if not exists audit_entity_idx on public.audit_log (entity, entity_id);

-- Conflitos de sincronização detectados pelos aparelhos (para o admin).
create table if not exists public.sync_conflicts (
  id            bigint generated always as identity primary key,
  match_id      uuid not null,
  reported_by   uuid default auth.uid(),
  reported_name text,
  local_data    jsonb not null,
  server_data   jsonb,
  resolved      boolean not null default false,
  resolved_by   uuid,
  resolved_at   timestamptz,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Funções auxiliares de permissão (SECURITY DEFINER evita recursão RLS)
-- ---------------------------------------------------------------------

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and active and role = 'admin');
$$;

create or replace function public.current_user_name()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(p.name, pr.email, 'Desconhecido')
  from public.profiles pr
  left join public.participants p on p.id = pr.participant_id
  where pr.id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- Gatilhos
-- ---------------------------------------------------------------------

-- Cria o perfil (inativo) sempre que uma conta for criada no Auth.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- updated_at genérico
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists participants_touch on public.participants;
create trigger participants_touch before update on public.participants
  for each row execute function public.touch_updated_at();

-- Perfis: impede que o sistema fique sem administrador ativo.
create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.id := old.id;
  if (old.role = 'admin' and old.active) and not (new.role = 'admin' and new.active) then
    if not exists (select 1 from public.profiles
                   where id <> old.id and role = 'admin' and active) then
      raise exception 'Não é possível remover o último administrador ativo.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

-- Partidas: validação, campos controlados pelo servidor e versionamento.
create or replace function public.matches_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  all_ids uuid[];
  n_found int;
  admin   boolean := public.is_admin();
begin
  all_ids := new.team_a || new.team_b;

  -- Sem jogadores repetidos
  if (select count(distinct x) from unnest(all_ids) x) <> cardinality(all_ids) then
    raise exception 'Um participante não pode aparecer duas vezes na mesma partida.';
  end if;

  -- Todos os participantes devem existir
  select count(*) into n_found from public.participants where id = any(all_ids);
  if n_found <> cardinality(all_ids) then
    raise exception 'Participante inexistente na partida.';
  end if;

  if tg_op = 'INSERT' then
    -- Em novas partidas (fora restauração pelo admin), somente participantes ativos
    if not admin and exists (select 1 from public.participants
                             where id = any(all_ids) and not active) then
      raise exception 'Participante desativado não pode ser selecionado.';
    end if;
    if not admin or new.created_by is null then
      new.created_by := auth.uid();
    end if;
    new.created_by_name := coalesce(
      (select coalesce(p.name, pr.email) from public.profiles pr
         left join public.participants p on p.id = pr.participant_id
        where pr.id = new.created_by),
      case when admin then new.created_by_name end,
      public.current_user_name());
    if not admin or new.created_at is null then
      new.created_at := now();
    end if;
    new.version := 1;
  else
    -- Campos imutáveis
    new.id := old.id;
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    new.version := old.version + 1;
  end if;

  new.updated_by := auth.uid();
  new.updated_by_name := public.current_user_name();
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists matches_before_write on public.matches;
create trigger matches_before_write before insert or update on public.matches
  for each row execute function public.matches_before_write();

-- Auditoria genérica
create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  rid text;
begin
  rid := coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id'));
  insert into public.audit_log (entity, entity_id, action, changed_by, changed_by_name, old_data, new_data)
  values (tg_table_name, rid, lower(tg_op), auth.uid(), public.current_user_name(),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;

drop trigger if exists matches_audit on public.matches;
create trigger matches_audit after insert or update or delete on public.matches
  for each row execute function public.audit_trigger();
drop trigger if exists participants_audit on public.participants;
create trigger participants_audit after insert or update or delete on public.participants
  for each row execute function public.audit_trigger();
drop trigger if exists profiles_audit on public.profiles;
create trigger profiles_audit after update or delete on public.profiles
  for each row execute function public.audit_trigger();

-- Nome de quem relatou o conflito
create or replace function public.sync_conflicts_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.reported_by := auth.uid();
  new.reported_name := public.current_user_name();
  new.resolved := false;
  new.resolved_by := null;
  new.resolved_at := null;
  return new;
end $$;

drop trigger if exists sync_conflicts_before_insert on public.sync_conflicts;
create trigger sync_conflicts_before_insert before insert on public.sync_conflicts
  for each row execute function public.sync_conflicts_before_insert();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------

alter table public.participants   enable row level security;
alter table public.profiles       enable row level security;
alter table public.matches        enable row level security;
alter table public.audit_log      enable row level security;
alter table public.sync_conflicts enable row level security;

-- participants
drop policy if exists participants_select on public.participants;
create policy participants_select on public.participants
  for select to authenticated using (public.is_active_user());
drop policy if exists participants_insert on public.participants;
create policy participants_insert on public.participants
  for insert to authenticated with check (public.is_admin());
drop policy if exists participants_update on public.participants;
create policy participants_update on public.participants
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- (sem política de DELETE: participantes nunca são apagados)

-- profiles
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- matches
drop policy if exists matches_select on public.matches;
create policy matches_select on public.matches
  for select to authenticated using (public.is_active_user());

drop policy if exists matches_insert on public.matches;
create policy matches_insert on public.matches
  for insert to authenticated
  with check (public.is_active_user() and (public.is_admin() or created_by = auth.uid()));

-- Familiar: altera apenas a própria partida enquanto estiver em andamento
-- (atualizar placar, finalizar ou descartar). Admin: qualquer partida.
drop policy if exists matches_update on public.matches;
create policy matches_update on public.matches
  for update to authenticated
  using (public.is_admin() or (public.is_active_user() and created_by = auth.uid()
                               and status = 'em_andamento' and not deleted))
  with check (public.is_admin() or (public.is_active_user() and created_by = auth.uid()));
-- (sem DELETE físico: a exclusão é lógica, campo "deleted", e fica auditada)

-- audit_log: somente leitura para o admin
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log
  for select to authenticated using (public.is_admin());

-- sync_conflicts
drop policy if exists conflicts_insert on public.sync_conflicts;
create policy conflicts_insert on public.sync_conflicts
  for insert to authenticated with check (public.is_active_user());
drop policy if exists conflicts_select on public.sync_conflicts;
create policy conflicts_select on public.sync_conflicts
  for select to authenticated using (public.is_admin() or reported_by = auth.uid());
drop policy if exists conflicts_update on public.sync_conflicts;
create policy conflicts_update on public.sync_conflicts
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Permissões de tabela (RLS continua valendo). Usuários anônimos: nada.
revoke all on public.participants, public.profiles, public.matches,
              public.audit_log, public.sync_conflicts from anon;
grant select, insert, update on public.participants to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.matches to authenticated;
grant select on public.audit_log to authenticated;
grant select, insert, update on public.sync_conflicts to authenticated;

-- Perfis: o usuário não pode alterar e-mail/ID por coluna (apenas admin via RLS)
revoke update on public.profiles from authenticated;
grant update (participant_id, role, active) on public.profiles to authenticated;

-- ---------------------------------------------------------------------
-- Participantes iniciais
-- ---------------------------------------------------------------------
insert into public.participants (name) values
  ('Igor'), ('Giovana Irina'), ('Anddré'), ('Izadora Azmynne'),
  ('Sandra Mesquita'), ('Laís'), ('Leonardo'), ('Fernando')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Keep-alive: consulta mínima chamada pelo GitHub Actions para evitar a
-- pausa automática do plano gratuito. Não lê nenhum dado.
-- ---------------------------------------------------------------------
create or replace function public.ping()
returns timestamptz language sql stable as $$ select now() $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
