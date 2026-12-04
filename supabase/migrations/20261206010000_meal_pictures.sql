-- Pictures for saved meals (issue #31). Two sources:
--  * an upload (photo or screenshot), resized on the phone, kept in the
--    private meal-pictures bucket at <user_id>/<random id>.webp|jpg and
--    shown through short-lived signed URLs;
--  * a recipe's own picture: the link Claude read on the recipe page,
--    stored as a link only (Forkcast never fetches recipe pages).
-- An upload wins over the recipe's picture.

alter table public.saved_meals
  add column photo_path text check (
    photo_path is null
    or (
      photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$'
      and split_part(photo_path, '/', 1) = user_id::text
    )
  );

alter table public.recipes
  add column image_url text check (
    image_url is null
    or (image_url ~ '^https://' and char_length(image_url) <= 1000)
  );

-- New versions of a saved meal keep the picture, whichever function made
-- them (record_saved_meal, version_saved_meal, save_recipe): every one
-- retires the old row by setting superseded_by.
create or replace function public.carry_saved_meal_photo()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.superseded_by is not null
     and old.superseded_by is null
     and old.photo_path is not null then
    update public.saved_meals
    set photo_path = old.photo_path
    where id = new.superseded_by
      and user_id = old.user_id
      and photo_path is null;
  end if;
  return new;
end;
$$;

create trigger carry_saved_meal_photo
  after update of superseded_by on public.saved_meals
  for each row execute function public.carry_saved_meal_photo();

-- Private bucket: small images only (the phone uploads ~512px).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meal-pictures', 'meal-pictures', false, 524288, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;

-- Each user reaches only their own folder. The shared demo account can't
-- upload (anyone can sign in to it).
create policy "Owner can read meal pictures" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'meal-pictures'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Owner can add meal pictures" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'meal-pictures'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (
      select 1 from public.profiles p
      where p.user_id = (select auth.uid()) and p.is_demo
    )
  );

create policy "Owner can delete meal pictures" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'meal-pictures'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
