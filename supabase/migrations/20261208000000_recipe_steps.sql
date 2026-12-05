-- Recipe steps (issue #74): a recipe may keep its cooking steps, privately,
-- for the user's own cooking view. This replaces #56's "never the
-- instructions" rule. Steps are only readable by their owner (the recipes
-- RLS policies), never in the demo account, seed data, eval cases or the
-- repo, and the recipe's original link is shown next to them.
--
-- An array of strings, one step each, as written in the recipe.

alter table public.recipes
  add column steps jsonb check (
    steps is null
    or (
      jsonb_typeof(steps) = 'array'
      and jsonb_array_length(steps) <= 60
      and octet_length(steps::text) <= 30000
    )
  );

-- save_recipe gains p_steps. Null keeps the recipe's current steps (so
-- re-saving to fix an ingredient never drops them); an empty array clears
-- them. The old signature is dropped; callers that don't pass p_steps get
-- the default.
drop function public.save_recipe(uuid, text, text, text, numeric, jsonb, text, text, text, jsonb, numeric, numeric);

-- Saves a recipe and its saved meal in one transaction, as the caller (RLS
-- applies). p_recipe_id null creates a recipe; otherwise that recipe is
-- updated. The serving's meal is the recipe's active saved meal, else an
-- active saved meal with the same match key and no recipe yet (one made
-- before recipes existed), else a new one. A changed meal gets a new version,
-- so logs that used the old one keep their numbers. p_nickname null keeps the
-- current nickname and p_steps null the current steps. Returns
-- {recipe_id, saved_meal_id}.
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
  p_protein_g numeric,
  p_steps jsonb default null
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
      (user_id, title, source_url, yield_text, servings, ingredients, notes, steps)
    values
      (v_user, p_title, p_source_url, p_yield_text, p_servings, p_ingredients, p_notes, p_steps)
    returning id into v_recipe;
  else
    update public.recipes
    set title = p_title,
        source_url = p_source_url,
        yield_text = p_yield_text,
        servings = p_servings,
        ingredients = p_ingredients,
        notes = p_notes,
        steps = coalesce(p_steps, steps),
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

revoke all on function public.save_recipe(uuid, text, text, text, numeric, jsonb, text, text, text, jsonb, numeric, numeric, jsonb) from public, anon;
grant execute on function public.save_recipe(uuid, text, text, text, numeric, jsonb, text, text, text, jsonb, numeric, numeric, jsonb) to authenticated;
