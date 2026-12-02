create table public.categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid,
  name text not null check (name = btrim(name) and name ~ '[^[:space:]]' and char_length(name) <= 60),
  unique (owner_id, id),
  constraint categories_sibling_name unique nulls not distinct (owner_id, parent_id, name),
  foreign key (owner_id, parent_id) references public.categories(owner_id, id)
);
alter table public.categories enable row level security;
revoke all on public.categories from anon, authenticated;
grant select on public.categories to authenticated;
create policy categories_owner on public.categories for select to authenticated
  using (owner_id = (select auth.uid()));

alter table public.questions
  add column category_id uuid,
  add column tags text[] not null default '{}'
    check (cardinality(tags) <= 20 and array_position(tags, null) is null and array_position(tags, '') is null),
  add column note text not null default '',
  add column review_due_on date,
  add column review_streak smallint not null default 0 check (review_streak between 0 and 4),
  add constraint questions_category_fk foreign key (owner_id, category_id) references public.categories(owner_id, id);
create index questions_category_idx on public.questions(owner_id, category_id);
create index questions_due_idx on public.questions(owner_id, review_due_on) where review_due_on is not null;
grant insert (category_id, tags, note), update (category_id, tags, note) on public.questions to authenticated;

-- App users write through this RPC so same-account tree mutations are serialized.
create function public.change_category(target uuid, parent uuid, label text, remove boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  account uuid := auth.uid();
  parent_depth integer := 0;
  branch_height integer := 1;
  cycle_found boolean := false;
begin
  if account is null then raise exception '请先登录。'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 301));
  if target is not null and not exists (select 1 from public.categories where id = target and owner_id = account) then
    raise exception '分类已删除或不存在，请刷新后重试。';
  end if;

  if remove then
    delete from public.categories where id = target and owner_id = account;
    return target;
  end if;

  if parent is not null then
    with recursive ancestors as (
      select id, parent_id, 1 as depth from public.categories where id = parent and owner_id = account
      union all
      select p.id, p.parent_id, a.depth + 1 from ancestors a
        join public.categories p on p.id = a.parent_id and p.owner_id = account
    )
    select coalesce(max(depth), 0), coalesce(bool_or(id = target), false)
      into parent_depth, cycle_found from ancestors;
    if parent_depth = 0 then raise exception '上级分类不存在，请重新选择。'; end if;
    if cycle_found then raise exception '不能移动到自身或子分类下。'; end if;
  end if;

  if target is not null then
    with recursive branch as (
      select target as id, 1 as depth
      union all
      select c.id, b.depth + 1 from branch b
        join public.categories c on c.parent_id = b.id and c.owner_id = account
    )
    select max(depth) into branch_height from branch;
  end if;
  if parent_depth + branch_height > 3 then raise exception '移动或新增后最多只能有三级分类。'; end if;

  if target is null then
    insert into public.categories(owner_id, parent_id, name) values (account, parent, btrim(label)) returning id into target;
  else
    update public.categories set parent_id = parent, name = btrim(label) where id = target and owner_id = account;
  end if;
  return target;
exception
  when unique_violation then raise exception '同级分类中已有这个名称。';
  when foreign_key_violation then raise exception '请先移走分类里的题目和子分类，再删除。';
end;
$$;
revoke all on function public.change_category(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.change_category(uuid, uuid, text, boolean) to authenticated;

create function public.beijing_review_day(instant timestamptz)
returns date language sql immutable strict set search_path = '' as $$
  select (instant at time zone 'Asia/Shanghai')::date;
$$;
revoke all on function public.beijing_review_day(timestamptz) from public, anon;
grant execute on function public.beijing_review_day(timestamptz) to authenticated, service_role;

update public.questions set review_due_on = public.beijing_review_day(statement_timestamp())
  where answer_text ~ '[^[:space:]]' or answer_image_path is not null;

create function public.sync_question_review() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.answer_text !~ '[^[:space:]]' and new.answer_image_path is null then
    new.review_streak := 0;
    new.review_due_on := null;
  elsif tg_op = 'INSERT' or (old.answer_text !~ '[^[:space:]]' and old.answer_image_path is null) then
    new.review_streak := 0;
    new.review_due_on := public.beijing_review_day(statement_timestamp());
  end if;
  return new;
end;
$$;
create trigger questions_review before insert or update of answer_text, answer_image_path on public.questions
  for each row execute function public.sync_question_review();

create function public.rate_question(target uuid, expected_revision integer, correct boolean)
returns table (review_due_on date, review_streak smallint, revision integer)
language sql security definer set search_path = '' as $$
  with clock as (select public.beijing_review_day(statement_timestamp()) as today)
  update public.questions q set
    review_streak = case
      when q.review_due_on > clock.today then q.review_streak
      when not correct then 0
      when q.review_due_on is null then q.review_streak
      else q.review_streak + 1
    end,
    review_due_on = case
      when q.review_due_on > clock.today then q.review_due_on
      when not correct then clock.today + 1
      when q.review_due_on is null or q.review_streak = 3 then null
      else clock.today + (array[1, 3, 7])[q.review_streak + 1]
    end
  from clock
  where q.owner_id = (select auth.uid()) and q.id = target and q.revision = expected_revision
    and correct is not null and (q.review_due_on is not null or q.review_streak = 4)
  returning q.review_due_on, q.review_streak, q.revision;
$$;
revoke all on function public.rate_question(uuid, integer, boolean) from public, anon;
grant execute on function public.rate_question(uuid, integer, boolean) to authenticated;

create function public.list_question_tags()
returns text[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct tag order by tag), '{}')
  from public.questions q cross join lateral unnest(q.tags) as tags(tag)
  where q.owner_id = (select auth.uid());
$$;
revoke all on function public.list_question_tags() from public, anon;
grant execute on function public.list_question_tags() to authenticated;

drop function public.search_questions(text, integer);
create function public.search_questions(term text, page_offset integer, category uuid default null,
  uncategorized boolean default false, tag text default null, state text default null, today_only boolean default false)
returns table (
  id uuid, title text, preview text, question_image_path text, has_answer boolean, created_at timestamptz,
  category_path text[], tags text[], review_due_on date, review_streak smallint
)
language sql stable security invoker set search_path = '' as $$
  with recursive tree as (
    select c.id, array[c.id] as ancestors, array[c.name] as path from public.categories c
      where c.parent_id is null and c.owner_id = (select auth.uid())
    union all
    select c.id, t.ancestors || c.id, t.path || c.name from tree t
      join public.categories c on c.parent_id = t.id and c.owner_id = (select auth.uid())
  )
  select q.id, q.title, left(q.body, 180), q.question_image_path,
    (q.review_due_on is not null or q.review_streak = 4), q.created_at,
    coalesce(t.path, '{}'), q.tags, q.review_due_on, q.review_streak
  from public.questions q left join tree t on t.id = q.category_id
  where q.owner_id = (select auth.uid())
    and (strpos(lower(q.title), lower(coalesce(term, ''))) > 0 or strpos(lower(q.body), lower(coalesce(term, ''))) > 0)
    and (category is null or category = any(t.ancestors))
    and (not uncategorized or q.category_id is null)
    and (tag is null or tag = any(q.tags))
    and (state is null or state = case
      when q.review_streak = 4 then 'mastered' when q.review_due_on is not null then 'review' else 'missing' end)
    and (not today_only or q.review_due_on <= public.beijing_review_day(statement_timestamp()))
  order by case when today_only then q.review_due_on end, q.created_at desc, q.id desc
  limit 31 offset greatest(page_offset, 0);
$$;
revoke all on function public.search_questions(text, integer, uuid, boolean, text, text, boolean) from public, anon;
grant execute on function public.search_questions(text, integer, uuid, boolean, text, text, boolean) to authenticated;
