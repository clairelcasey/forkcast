-- Recipes (issue #56). A recipe keeps its link, title, yield, ingredient lines
-- (with per-line numbers computed by the app from USDA entries) and the
-- user's notes; never the recipe's instructions. Each recipe has one active
-- saved meal holding a serving's items, so logging, type-ahead and stats work
-- as for any saved meal.

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  source_url text check (
    source_url is null
    or (source_url ~ '^https://' and char_length(source_url) <= 500)
  ),
  -- The recipe's own wording, e.g. "4 servings" or "8 to 12 cookies".
  yield_text text check (yield_text is null or char_length(yield_text) <= 60),
  -- How the user actually splits it.
  servings numeric not null check (servings > 0 and servings <= 24),
  -- [{line, name, status: matched|skipped, food, label, amount, unit, kept,
  --   calories, protein_g, carbs_g, fat_g, reason}], whole-recipe amounts.
  ingredients jsonb not null check (
    jsonb_typeof(ingredients) = 'array'
    and jsonb_array_length(ingredients) between 1 and 30
  ),
  notes text check (notes is null or char_length(notes) <= 1000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index recipes_user_title_idx on public.recipes (user_id, lower(title));

alter table public.recipes enable row level security;

create policy "Owner can select" on public.recipes for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Owner can insert" on public.recipes for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Owner can update" on public.recipes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Owner can delete" on public.recipes for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.recipes to authenticated;

create trigger set_updated_at
  before update on public.recipes
  for each row execute function public.set_updated_at();

alter table public.saved_meals
  add column recipe_id uuid references public.recipes (id) on delete set null;

-- One active saved meal per recipe.
create unique index saved_meals_active_recipe_key
  on public.saved_meals (recipe_id)
  where recipe_id is not null and superseded_by is null and archived = false;

-- New versions keep their recipe link.
create or replace function public.version_saved_meal(
  p_id uuid,
  p_items jsonb,
  p_calories numeric,
  p_protein_g numeric
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old public.saved_meals%rowtype;
  v_new uuid;
begin
  select * into v_old
  from public.saved_meals
  where id = p_id
    and user_id = (select auth.uid())
    and superseded_by is null
    and archived = false
  for update;

  if not found then
    return null;
  end if;

  -- Insert without the unique keys, retire the old version, then move them.
  insert into public.saved_meals
    (user_id, name, items, calories, protein_g, place_id,
     use_count, last_used_at, version)
  values
    (v_old.user_id, v_old.name, p_items, p_calories, p_protein_g, v_old.place_id,
     v_old.use_count + 1, now(), v_old.version + 1)
  returning id into v_new;

  update public.saved_meals set superseded_by = v_new where id = v_old.id;

  update public.saved_meals
  set match_key = v_old.match_key,
      nickname = v_old.nickname,
      recipe_id = v_old.recipe_id
  where id = v_new;

  return v_new;
end;
$$;

-- Saves a recipe and its saved meal in one transaction, as the caller (RLS
-- applies). p_recipe_id null creates a recipe; otherwise that recipe is
-- updated. The serving's meal is the recipe's active saved meal, else an
-- active saved meal with the same match key and no recipe yet (one made
-- before recipes existed), else a new one. A changed meal gets a new version,
-- so logs that used the old one keep their numbers. p_nickname null keeps the
-- current nickname. Returns {recipe_id, saved_meal_id}.
create or replace function public.save_recipe(
  p_recipe_id uuid,
  p_title text,
  p_source_url text,
  p_yield_text text,
  p_servings numeric,
  p_ingredients jsonb,
  p_notes text,
  p_match_key text,
  p_nickname text,
  p_items jsonb,
  p_calories numeric,
  p_protein_g numeric
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_recipe uuid;
  v_meal public.saved_meals%rowtype;
  v_new uuid;
begin
  if v_user is null then
    raise exception 'not signed in';
  end if;

  if p_recipe_id is null then
    insert into public.recipes
      (user_id, title, source_url, yield_text, servings, ingredients, notes)
    values
      (v_user, p_title, p_source_url, p_yield_text, p_servings, p_ingredients, p_notes)
    returning id into v_recipe;
  else
    update public.recipes
    set title = p_title,
        source_url = p_source_url,
        yield_text = p_yield_text,
        servings = p_servings,
        ingredients = p_ingredients,
        notes = p_notes,
        archived = false
    where id = p_recipe_id and user_id = v_user
    returning id into v_recipe;
    if v_recipe is null then
      return null;
    end if;
  end if;

  select * into v_meal
  from public.saved_meals
  where user_id = v_user
    and superseded_by is null
    and archived = false
    and (recipe_id = v_recipe or (recipe_id is null and match_key = p_match_key))
  order by (recipe_id = v_recipe) desc nulls last
  limit 1
  for update;

  if not found then
    insert into public.saved_meals
      (user_id, name, match_key, nickname, items, calories, protein_g, recipe_id)
    values
      (v_user, p_title, p_match_key, p_nickname, p_items, p_calories, p_protein_g, v_recipe)
    returning id into v_new;
  elsif v_meal.items = p_items
        and v_meal.calories = p_calories
        and v_meal.protein_g = p_protein_g then
    -- Same serving: just link and rename.
    update public.saved_meals
    set recipe_id = v_recipe,
        name = p_title,
        match_key = p_match_key,
        nickname = coalesce(p_nickname, nickname)
    where id = v_meal.id;
    v_new := v_meal.id;
  else
    insert into public.saved_meals
      (user_id, name, items, calories, protein_g, place_id,
       use_count, last_used_at, version)
    values
      (v_user, p_title, p_items, p_calories, p_protein_g, v_meal.place_id,
       v_meal.use_count, v_meal.last_used_at, v_meal.version + 1)
    returning id into v_new;

    update public.saved_meals set superseded_by = v_new where id = v_meal.id;

    update public.saved_meals
    set match_key = p_match_key,
        nickname = coalesce(p_nickname, v_meal.nickname),
        recipe_id = v_recipe
    where id = v_new;
  end if;

  return jsonb_build_object('recipe_id', v_recipe, 'saved_meal_id', v_new);
end;
$$;

revoke all on function public.save_recipe(uuid, text, text, text, numeric, jsonb, text, text, text, jsonb, numeric, numeric) from public, anon;
grant execute on function public.save_recipe(uuid, text, text, text, numeric, jsonb, text, text, text, jsonb, numeric, numeric) to authenticated;
