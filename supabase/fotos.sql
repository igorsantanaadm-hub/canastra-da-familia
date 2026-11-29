-- =====================================================================
-- CANASTRA DA FAMÍLIA — Fotos de perfil (Supabase Storage)
-- Execute uma vez no SQL Editor, DEPOIS do schema.sql.
-- Pode ser executado novamente sem problemas.
-- =====================================================================

-- Bucket público "fotos" (somente imagens, até 1 MB; o app envia ~30 KB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Quem pode enviar: admin (qualquer participante) ou o próprio familiar
-- (somente na pasta com o id do participante vinculado à sua conta).
drop policy if exists fotos_insert on storage.objects;
create policy fotos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'fotos' and (
      public.is_admin()
      or (storage.foldername(name))[1] = (
        select participant_id::text from public.profiles where id = auth.uid() and active)
    )
  );

drop policy if exists fotos_delete on storage.objects;
create policy fotos_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'fotos' and (
      public.is_admin()
      or (storage.foldername(name))[1] = (
        select participant_id::text from public.profiles where id = auth.uid() and active)
    )
  );

-- Familiar altera a PRÓPRIA foto (a tabela participants só aceita alterações do admin).
create or replace function public.set_my_photo(p_url text)
returns void language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
begin
  select participant_id into pid from public.profiles where id = auth.uid() and active;
  if pid is null then
    raise exception 'Sua conta não está vinculada a um participante.';
  end if;
  if p_url is not null and p_url !~ ('^https://[^/]+/storage/v1/object/public/fotos/' || pid::text || '/') then
    raise exception 'Endereço de foto inválido.';
  end if;
  update public.participants set photo_url = p_url where id = pid;
end $$;

revoke all on function public.set_my_photo(text) from public, anon;
grant execute on function public.set_my_photo(text) to authenticated;
