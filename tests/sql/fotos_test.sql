\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','igor@x'),('00000000-0000-0000-0000-00000000000b','gi@x');
update public.profiles set role='admin', active=true, participant_id=(select id from participants where name='Igor') where email='igor@x';
update public.profiles set active=true, participant_id=(select id from participants where name='Giovana Irina') where email='gi@x';
create temp table ids as select name, id from participants; grant select on ids to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b',false);
-- familiar envia para a própria pasta
insert into storage.objects(bucket_id, name) values ('fotos', (select id from ids where name='Giovana Irina') || '/1.jpg');
-- não pode enviar para a pasta de outro
do $$ begin
  insert into storage.objects(bucket_id, name) values ('fotos', (select id from ids where name='Igor') || '/1.jpg');
  raise exception 'FALHA: enviou foto de outro';
exception when insufficient_privilege then raise notice 'OK familiar não envia foto de outro'; end $$;
select public.set_my_photo('https://x.supabase.co/storage/v1/object/public/fotos/' || (select id from ids where name='Giovana Irina') || '/1.jpg');
select photo_url is not null as foto_ok from participants where name='Giovana Irina';
do $$ begin
  perform public.set_my_photo('https://evil.com/x.jpg');
  raise exception 'FALHA: aceitou URL externa';
exception when raise_exception then
  if sqlerrm like 'FALHA%' then raise; end if;
  raise notice 'OK URL externa rejeitada';
end $$;
select public.set_my_photo(null);
-- admin envia para qualquer pasta
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
insert into storage.objects(bucket_id, name) values ('fotos', (select id from ids where name='Laís') || '/1.jpg');
select 'OK admin envia foto de qualquer um';
