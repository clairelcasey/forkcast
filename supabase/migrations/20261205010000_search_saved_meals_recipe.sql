-- search_saved_meals also returns recipe_id, so suggestions can mark recipe
-- meals (issue #56). Same search otherwise; the return type changes, so the
-- function is dropped and recreated.

drop function public.search_saved_meals(text, integer);

create function public.search_saved_meals(p_query text, p_limit integer default 5)
returns table (
  id uuid,
  name text,
  nickname text,
  items jsonb,
  calories numeric,
  protein_g numeric,
  use_count integer,
  last_used_at timestamptz,
  recipe_id uuid,
  score real
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    s.id, s.name, s.nickname, s.items, s.calories, s.protein_g,
    s.use_count, s.last_used_at, s.recipe_id,
    greatest(
      case
        when starts_with(s.match_key, p_query)
          or starts_with(lower(coalesce(s.nickname, '')), p_query)
        then 1
        else 0
      end,
      extensions.word_similarity(p_query, s.match_key),
      coalesce(extensions.word_similarity(p_query, lower(s.nickname)), 0)
    )::real as score
  from public.saved_meals s
  where s.user_id = (select auth.uid())
    and s.superseded_by is null
    and s.archived = false
    and s.match_key is not null
    and length(p_query) > 0
  order by score desc, s.use_count desc, s.last_used_at desc nulls last
  limit least(greatest(p_limit, 1), 10);
$$;

revoke all on function public.search_saved_meals(text, integer) from public, anon;
grant execute on function public.search_saved_meals(text, integer) to authenticated;
