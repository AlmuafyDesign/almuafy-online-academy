-- Anonymous question submissions are private to academy administrators.
-- Public pages can read only the separate answer-only table.

create table if not exists public.fatwa_public_answers (
  id uuid primary key default gen_random_uuid(),
  answer_text text not null check (char_length(btrim(answer_text)) between 5 and 8000),
  published_at timestamptz not null default now()
);

create table if not exists public.fatwa_questions (
  id uuid primary key default gen_random_uuid(),
  question_text text not null check (char_length(btrim(question_text)) between 10 and 4000),
  status text not null default 'pending' check (status in ('pending', 'answered', 'archived')),
  answer_text text,
  created_at timestamptz not null default now(),
  answered_by uuid references public.profiles(id) on delete set null,
  answered_at timestamptz,
  published_answer_id uuid references public.fatwa_public_answers(id) on delete set null
);

create index if not exists fatwa_questions_created_idx on public.fatwa_questions(created_at desc);
create index if not exists fatwa_answers_published_idx on public.fatwa_public_answers(published_at desc);

alter table public.fatwa_questions enable row level security;
alter table public.fatwa_public_answers enable row level security;

revoke all on public.fatwa_questions from anon, authenticated;
revoke all on public.fatwa_public_answers from anon, authenticated;
grant insert (question_text) on public.fatwa_questions to anon, authenticated;
grant select on public.fatwa_questions to authenticated;
grant update, delete on public.fatwa_questions to authenticated;
grant select on public.fatwa_public_answers to anon, authenticated;

drop policy if exists fatwa_questions_admin_read on public.fatwa_questions;
create policy fatwa_questions_admin_read on public.fatwa_questions
  for select to authenticated using (public.is_academy_admin());
drop policy if exists fatwa_questions_anonymous_submit on public.fatwa_questions;
create policy fatwa_questions_anonymous_submit on public.fatwa_questions
  for insert to anon, authenticated
  with check (
    status = 'pending'
    and answer_text is null
    and answered_by is null
    and answered_at is null
    and published_answer_id is null
  );
drop policy if exists fatwa_questions_admin_update on public.fatwa_questions;
create policy fatwa_questions_admin_update on public.fatwa_questions
  for update to authenticated using (public.is_academy_admin())
  with check (public.is_academy_admin());
drop policy if exists fatwa_questions_admin_delete on public.fatwa_questions;
create policy fatwa_questions_admin_delete on public.fatwa_questions
  for delete to authenticated using (public.is_academy_admin());

drop policy if exists fatwa_public_answers_read on public.fatwa_public_answers;
create policy fatwa_public_answers_read on public.fatwa_public_answers
  for select to anon, authenticated using (true);
drop policy if exists fatwa_public_answers_admin_manage on public.fatwa_public_answers;
create policy fatwa_public_answers_admin_manage on public.fatwa_public_answers
  for all to authenticated using (public.is_academy_admin())
  with check (public.is_academy_admin());

create or replace function public.publish_fatwa_answer(p_question_id uuid, p_answer_text text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_answer_id uuid;
  v_answer text := btrim(coalesce(p_answer_text, ''));
begin
  if not public.is_academy_admin() then
    raise exception 'Only an academy administrator can publish answers';
  end if;
  if char_length(v_answer) < 5 or char_length(v_answer) > 8000 then
    raise exception 'Answer must contain between 5 and 8000 characters';
  end if;

  select published_answer_id into v_answer_id
    from public.fatwa_questions
    where id = p_question_id
    for update;
  if not found then
    raise exception 'Question was not found';
  end if;

  if v_answer_id is null then
    insert into public.fatwa_public_answers(answer_text)
      values (v_answer) returning id into v_answer_id;
  else
    update public.fatwa_public_answers
      set answer_text = v_answer, published_at = now()
      where id = v_answer_id;
    if not found then
      insert into public.fatwa_public_answers(answer_text)
        values (v_answer) returning id into v_answer_id;
    end if;
  end if;

  update public.fatwa_questions
    set answer_text = v_answer,
        status = 'answered',
        answered_by = (select auth.uid()),
        answered_at = now(),
        published_answer_id = v_answer_id
    where id = p_question_id;
  return v_answer_id;
end;
$$;

revoke all on function public.publish_fatwa_answer(uuid, text) from public, anon;
grant execute on function public.publish_fatwa_answer(uuid, text) to authenticated;
