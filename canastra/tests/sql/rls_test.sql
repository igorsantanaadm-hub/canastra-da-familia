\set ON_ERROR_STOP 1
-- Contas
insert into auth.users values
 ('00000000-0000-0000-0000-00000000000a','igor@x'),
 ('00000000-0000-0000-0000-00000000000b','gi@x'),
 ('00000000-0000-0000-0000-00000000000c','inativo@x');
select count(*) as perfis_criados from public.profiles;
-- Bootstrap do admin (como no manual)
update public.profiles set role='admin', active=true,
  participant_id=(select id from participants where name='Igor') where email='igor@x';
update public.profiles set active=true,
  participant_id=(select id from participants where name='Giovana Irina') where email='gi@x';

create temp table ids as select name, id from participants;
grant select on ids to authenticated;

-- ===== Como familiar (Giovana)
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
select count(*) as participantes_visiveis from participants;
select count(*) as perfis_visiveis_familiar from profiles;

-- Não pode criar participante
do $$ begin
  insert into participants(name) values ('Hacker');
  raise exception 'FALHA: familiar criou participante';
exception when insufficient_privilege then raise notice 'OK familiar não cria participante'; end $$;

-- Não pode se promover
update profiles set role='admin' where id=auth.uid();
select role as role_giovana from profiles where id=auth.uid();

-- Cria partida em andamento
insert into matches(id, mode, team_a, team_b, created_by) values
 ('11111111-1111-1111-1111-111111111111','duplas',
  array[(select id from ids where name='Igor'),(select id from ids where name='Laís')],
  array[(select id from ids where name='Anddré'),(select id from ids where name='Fernando')],
  '00000000-0000-0000-0000-00000000000a');  -- tenta falsificar created_by
select created_by_name, version from matches;

-- Atualiza placar e finaliza normalmente
update matches set score_a=3050, score_b=2100 where id='11111111-1111-1111-1111-111111111111';
update matches set status='finalizada', result_type='normal', winner='A', ended_at=now()
 where id='11111111-1111-1111-1111-111111111111' and version=2;
select status, winner, version from matches;

-- Depois de finalizada, familiar não altera mais (0 linhas)
update matches set score_a=1 where id='11111111-1111-1111-1111-111111111111';
select score_a as score_inalterado from matches;

-- Resultado inconsistente é rejeitado
do $$ begin
  insert into matches(id, mode, team_a, team_b, score_a, score_b, status, result_type, winner, ended_at)
  values (gen_random_uuid(),'duplas',
    array[(select id from ids where name='Igor'),(select id from ids where name='Laís')],
    array[(select id from ids where name='Anddré'),(select id from ids where name='Fernando')],
    1000, 900, 'finalizada', 'normal', 'A', now());
  raise exception 'FALHA: aceitou vitória normal sem meta';
exception when check_violation then raise notice 'OK vitória normal sem meta rejeitada'; end $$;

-- Mesmo jogador nas duas equipes
do $$ begin
  insert into matches(id, mode, team_a, team_b) values (gen_random_uuid(),'duplas',
    array[(select id from ids where name='Igor'),(select id from ids where name='Laís')],
    array[(select id from ids where name='Igor'),(select id from ids where name='Fernando')]);
  raise exception 'FALHA: aceitou jogador nas duas equipes';
exception when check_violation or raise_exception then raise notice 'OK jogador duplicado rejeitado'; end $$;

-- Trio com tamanho errado
do $$ begin
  insert into matches(id, mode, team_a, team_b) values (gen_random_uuid(),'trios',
    array[(select id from ids where name='Igor'),(select id from ids where name='Laís')],
    array[(select id from ids where name='Anddré'),(select id from ids where name='Fernando')]);
  raise exception 'FALHA: aceitou trio com 2';
exception when check_violation then raise notice 'OK tamanho de trio validado'; end $$;

-- Empate extraordinário e desistência
insert into matches(id, mode, team_a, team_b, score_a, score_b, status, result_type, winner, end_reason, ended_at) values
 (gen_random_uuid(),'trios',
  array[(select id from ids where name='Igor'),(select id from ids where name='Laís'),(select id from ids where name='Leonardo')],
  array[(select id from ids where name='Anddré'),(select id from ids where name='Fernando'),(select id from ids where name='Sandra Mesquita')],
  1500,1500,'finalizada','extraordinario',null,'Acabou o tempo',now());
insert into matches(id, mode, team_a, team_b, score_a, score_b, status, result_type, winner, forfeit_team, ended_at) values
 (gen_random_uuid(),'duplas',
  array[(select id from ids where name='Igor'),(select id from ids where name='Laís')],
  array[(select id from ids where name='Anddré'),(select id from ids where name='Fernando')],
  800,1200,'finalizada','desistencia','A','B',now());
select count(*) as auditoria_visivel_familiar from audit_log;

-- ===== Como admin
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
select count(*) as perfis_visiveis_admin from profiles;
update matches set score_a=3100 where id='11111111-1111-1111-1111-111111111111' and version=3;
select score_a, version, updated_by_name from matches where id='11111111-1111-1111-1111-111111111111';
-- conflito de versão: update com versão antiga não afeta nada
update matches set score_a=9999 where id='11111111-1111-1111-1111-111111111111' and version=3;
select score_a as continua_3100 from matches where id='11111111-1111-1111-1111-111111111111';
-- exclusão lógica
update matches set deleted=true, delete_reason='Teste' where id='11111111-1111-1111-1111-111111111111';
-- DELETE físico bloqueado
do $$ begin
  delete from matches;
  raise exception 'FALHA: delete físico';
exception when insufficient_privilege then raise notice 'OK delete físico bloqueado'; end $$;
-- desativar participante
update participants set active=false where name='Fernando';
select count(*) as auditoria_total from audit_log;
-- último admin não pode se remover
do $$ begin
  update profiles set active=false where id=auth.uid();
  raise exception 'FALHA: removeu último admin';
exception when raise_exception then
  if sqlerrm like 'FALHA%' then raise; end if;
  raise notice 'OK último admin protegido';
end $$;

-- ===== Familiar não usa participante desativado
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
do $$ begin
  insert into matches(id, mode, team_a, team_b) values (gen_random_uuid(),'duplas',
    array[(select id from ids where name='Igor'),(select id from ids where name='Laís')],
    array[(select id from ids where name='Anddré'),(select id from ids where name='Fernando')]);
  raise exception 'FALHA: aceitou desativado';
exception when raise_exception then
  if sqlerrm like 'FALHA%' then raise; end if;
  raise notice 'OK participante desativado bloqueado: %', sqlerrm;
end $$;

-- ===== Conta inativa não vê nada
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c',false);
select count(*) as partidas_visiveis_inativo from matches;
select count(*) as participantes_visiveis_inativo from participants;

-- ===== Anônimo
reset role; set role anon;
do $$ begin
  perform count(*) from matches;
  raise exception 'FALHA: anon leu';
exception when insufficient_privilege then raise notice 'OK anon bloqueado'; end $$;
