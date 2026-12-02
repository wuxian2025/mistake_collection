create table public.questions (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default '',
  body text not null default '',
  source text not null default '',
  wrong_answer text not null default '',
  mistake_reason text not null default '',
  answer_text text not null default '',
  explanation_text text not null default '',
  question_image_path text,
  answer_image_path text,
  explanation_image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 1,
  check (body ~ '[^[:space:]]' or question_image_path is not null),
  check (question_image_path ~ ('^' || owner_id || '/' || id || '/question/[0-9a-f-]{36}\.jpg$')),
  check (answer_image_path ~ ('^' || owner_id || '/' || id || '/answer/[0-9a-f-]{36}\.jpg$')),
  check (explanation_image_path ~ ('^' || owner_id || '/' || id || '/explanation/[0-9a-f-]{36}\.jpg$'))
);

create index questions_owner_recent_idx on public.questions (owner_id, created_at desc, id desc);

alter table public.questions enable row level security;
revoke all on public.questions from anon, authenticated;
grant select, delete on public.questions to authenticated;
grant insert (id, owner_id, title, body, source, wrong_answer, mistake_reason, answer_text, explanation_text,
  question_image_path, answer_image_path, explanation_image_path) on public.questions to authenticated;
grant update (title, body, source, wrong_answer, mistake_reason, answer_text, explanation_text,
  question_image_path, answer_image_path, explanation_image_path) on public.questions to authenticated;

create policy questions_owner on public.questions for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create function public.advance_question_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := statement_timestamp();
  return new;
end;
$$;

create trigger questions_revision before update on public.questions
for each row execute function public.advance_question_revision();

create function public.search_questions(term text, page_offset integer)
returns table (
  id uuid, title text, preview text, question_image_path text,
  has_answer boolean, created_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  select q.id, q.title, left(q.body, 180), q.question_image_path,
    (q.answer_text ~ '[^[:space:]]' or q.answer_image_path is not null), q.created_at
  from public.questions q
  where q.owner_id = (select auth.uid()) and (
    strpos(lower(q.title), lower(coalesce(term, ''))) > 0 or
    strpos(lower(q.body), lower(coalesce(term, ''))) > 0
  )
  order by q.created_at desc, q.id desc
  limit 31 offset greatest(page_offset, 0);
$$;

revoke all on function public.search_questions(text, integer) from public;
grant execute on function public.search_questions(text, integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('question-images', 'question-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create policy question_images_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy question_images_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy question_images_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'question-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
