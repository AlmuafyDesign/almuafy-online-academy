-- Let active students submit work without a pre-created assignment.
-- Keep new work separate from legacy assignment-based homework submissions.
create table if not exists public.student_work_submissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 200),
  answer_text text not null default '' check (char_length(answer_text) <= 12000),
  answer_links jsonb not null default '[]'::jsonb check (jsonb_typeof(answer_links) = 'array'),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  created_at timestamptz not null default now(),
  constraint student_work_submissions_has_content check (
    char_length(btrim(title)) > 0
    or char_length(btrim(answer_text)) > 0
    or jsonb_array_length(answer_links) > 0
    or jsonb_array_length(attachments) > 0
  )
);

create index if not exists student_work_submissions_created_idx
  on public.student_work_submissions(created_at desc);
create index if not exists student_work_submissions_student_idx
  on public.student_work_submissions(student_id, created_at desc);

alter table public.student_work_submissions enable row level security;
revoke all on public.student_work_submissions from anon, authenticated;
grant insert, select on public.student_work_submissions to authenticated;
grant delete on public.student_work_submissions to authenticated;

drop policy if exists student_work_submissions_read_own_or_admin on public.student_work_submissions;
create policy student_work_submissions_read_own_or_admin
  on public.student_work_submissions for select to authenticated
  using (student_id = (select auth.uid()) or public.is_academy_admin());

drop policy if exists student_work_submissions_create_own on public.student_work_submissions;
create policy student_work_submissions_create_own
  on public.student_work_submissions for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'student' and p.status = 'active'
    )
  );

drop policy if exists student_work_submissions_admin_delete on public.student_work_submissions;
create policy student_work_submissions_admin_delete
  on public.student_work_submissions for delete to authenticated
  using (public.is_academy_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'student-work-submissions',
  'student-work-submissions',
  false,
  10485760,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif',
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain'
  ]::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists student_work_files_student_upload on storage.objects;
create policy student_work_files_student_upload on storage.objects
  for insert to authenticated with check (
    bucket_id = 'student-work-submissions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role = 'student' and p.status = 'active'
    )
  );

drop policy if exists student_work_files_student_or_admin_read on storage.objects;
create policy student_work_files_student_or_admin_read on storage.objects
  for select to authenticated using (
    bucket_id = 'student-work-submissions'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_academy_admin())
  );

drop policy if exists student_work_files_admin_delete on storage.objects;
create policy student_work_files_admin_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'student-work-submissions' and public.is_academy_admin()
  );

-- Collect identity privately for admins; the public answers table stays answer-only.
alter table public.fatwa_questions
  add column if not exists asker_name text not null default '',
  add column if not exists asker_address text not null default '';

revoke all on public.fatwa_questions from anon, authenticated;
grant insert (question_text, asker_name, asker_address) on public.fatwa_questions to anon, authenticated;
grant select, update, delete on public.fatwa_questions to authenticated;

create or replace function public.delete_fatwa_question(p_question_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_answer_id uuid;
begin
  if not public.is_academy_admin() then
    raise exception 'Only an academy administrator can delete questions';
  end if;

  select published_answer_id into v_answer_id
    from public.fatwa_questions
    where id = p_question_id
    for update;
  if not found then
    raise exception 'Question was not found';
  end if;

  delete from public.fatwa_questions where id = p_question_id;
  if v_answer_id is not null then
    delete from public.fatwa_public_answers where id = v_answer_id;
  end if;
end;
$$;

revoke all on function public.delete_fatwa_question(uuid) from public, anon;
grant execute on function public.delete_fatwa_question(uuid) to authenticated;
