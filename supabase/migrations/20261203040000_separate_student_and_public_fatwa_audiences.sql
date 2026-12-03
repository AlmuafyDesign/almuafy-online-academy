-- Route public site questions to public answers and student portal questions
-- to answers readable only by currently active registered students.
alter table public.fatwa_questions
  add column if not exists source text not null default 'public'
    check (source in ('public', 'students'));

alter table public.fatwa_public_answers
  add column if not exists audience text not null default 'public'
    check (audience in ('public', 'students'));

drop policy if exists fatwa_questions_anonymous_submit on public.fatwa_questions;
create policy fatwa_questions_anonymous_submit on public.fatwa_questions
  for insert to anon, authenticated
  with check (
    source = 'public'
    and status = 'pending'
    and answer_text is null
    and answered_by is null
    and answered_at is null
    and published_answer_id is null
  );

drop policy if exists fatwa_questions_student_submit on public.fatwa_questions;
create policy fatwa_questions_student_submit on public.fatwa_questions
  for insert to authenticated
  with check (
    source = 'students'
    and status = 'pending'
    and answer_text is null
    and answered_by is null
    and answered_at is null
    and published_answer_id is null
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'student' and p.status = 'active'
    )
  );

drop policy if exists fatwa_public_answers_read on public.fatwa_public_answers;
create policy fatwa_public_answers_read on public.fatwa_public_answers
  for select to anon, authenticated
  using (
    audience = 'public'
    or public.is_academy_admin()
    or (
      audience = 'students'
      and exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.role = 'student' and p.status = 'active'
      )
    )
  );

create or replace function public.publish_fatwa_answer(p_question_id uuid, p_answer_text text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_answer_id uuid;
  v_audience text;
  v_answer text := btrim(coalesce(p_answer_text, ''));
begin
  if not public.is_academy_admin() then
    raise exception 'Only an academy administrator can publish answers';
  end if;
  if char_length(v_answer) < 5 or char_length(v_answer) > 8000 then
    raise exception 'Answer must contain between 5 and 8000 characters';
  end if;

  select published_answer_id,
         case when source = 'students' then 'students' else 'public' end
    into v_answer_id, v_audience
    from public.fatwa_questions
    where id = p_question_id
    for update;
  if not found then
    raise exception 'Question was not found';
  end if;

  if v_answer_id is null then
    insert into public.fatwa_public_answers(answer_text, audience)
      values (v_answer, v_audience) returning id into v_answer_id;
  else
    update public.fatwa_public_answers
      set answer_text = v_answer, audience = v_audience, published_at = now()
      where id = v_answer_id;
    if not found then
      insert into public.fatwa_public_answers(answer_text, audience)
        values (v_answer, v_audience) returning id into v_answer_id;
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

revoke all on public.fatwa_questions from anon, authenticated;
grant insert (question_text, asker_name, asker_address, source) on public.fatwa_questions to anon, authenticated;
grant select, update, delete on public.fatwa_questions to authenticated;
grant select on public.fatwa_public_answers to anon, authenticated;
