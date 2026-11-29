\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','igor@x'),('00000000-0000-0000-0000-0000000000c1','novo@x'),('00000000-0000-0000-0000-0000000000c2','outro@x');
select id as lais_id from participants where name='Laís' \gset
update public.profiles set role='admin', active=true, participant_id=(select id from participants where name='Igor') where email='igor@x';
set role authenticated;
-- Novo usuário antes do código: não vê nada
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select count(*) = 0 as sem_acesso from participants;
do $$ begin perform public.list_unlinked_participants('QUALQUER'); raise exception 'FALHA: sem código definido';
exception when raise_exception then if sqlerrm like 'FALHA%' then raise; end if; raise notice 'OK sem código definido ninguém entra'; end $$;
-- não pode definir código
do $$ begin perform public.set_family_code('ABCDEF'); raise exception 'FALHA: familiar definiu código';
exception when raise_exception then if sqlerrm like 'FALHA%' then raise; end if; raise notice 'OK só admin define código'; end $$;
-- Admin define código
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
select public.set_family_code('canastra2026');
select public.family_code_info() is not null as admin_ve_info;
-- Código errado é registrado e não libera
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false);
select public.join_family('errado', null, 'Fulano')->>'ok' as join_errado;
select public.family_code_info() is null as familiar_nao_ve_info;
-- Código certo (maiúsc./minúsc. e espaços ignorados): lista nomes sem conta (Igor já tem)
select jsonb_array_length(public.list_unlinked_participants(' Canastra2026 ')->'people') as livres;
select public.join_family('canastra2026', :'lais_id'::uuid, null)->>'ok' as join_lais;
select count(*) > 0 as agora_ve_partidas_participantes from participants;
-- outro usuário não pode pegar Laís; cria nome novo
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c2',false);
select not (public.list_unlinked_participants('canastra2026')->'people')::text like '%Laís%' as lais_sumiu_da_lista;
select public.join_family('canastra2026', :'lais_id'::uuid, null)->>'error' as lais_ocupada;
select public.join_family('canastra2026', null, 'Tia Rosa')->>'ok' as novo_nome;
-- brute force: 5 erros bloqueiam
reset role;
insert into auth.users values ('00000000-0000-0000-0000-0000000000c3','bf@x');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c3',false);
select public.join_family('x1', null, 'A'), public.join_family('x2', null, 'A'), public.join_family('x3', null, 'A'), public.join_family('x4', null, 'A'), public.join_family('x5', null, 'A');
do $$ begin perform public.join_family('canastra2026', null, 'Hacker'); raise exception 'FALHA: sem bloqueio';
exception when raise_exception then if sqlerrm like 'FALHA%' then raise; end if; raise notice 'OK bloqueio após 5 erros: %', sqlerrm; end $$;
-- tabelas internas inacessíveis
do $$ begin perform * from public.app_settings; raise exception 'FALHA: leu app_settings';
exception when insufficient_privilege then raise notice 'OK app_settings protegida'; end $$;
