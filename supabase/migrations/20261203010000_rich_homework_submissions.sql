-- Support student text, links, and private file uploads for homework submissions.

alter table public.homework_submissions
  add column if not exists answer_links jsonb not null default '[]'::jsonb,
  add column if not exists attachments jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'homework_submissions_answer_links_array'
      and conrelid = 'public.homework_submissions'::regclass
  ) then
    alter table public.homework_submissions
      add constraint homework_submissions_answer_links_array
      check (jsonb_typeof(answer_links) = 'array');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'homework_submissions_attachments_array'
      and conrelid = 'public.homework_submissions'::regclass
  ) then
    alter table public.homework_submissions
      add constraint homework_submissions_attachments_array
      check (jsonb_typeof(attachments) = 'array');
  end if;
end;
$$;

create or replace function public.protect_submission_review_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_academy_admin() then
    if new.status is distinct from old.status
      or new.teacher_feedback is distinct from old.teacher_feedback
      or new.marks is distinct from old.marks
      or new.reviewed_at is distinct from old.reviewed_at
      or new.student_id is distinct from old.student_id
      or new.homework_id is distinct from old.homework_id then
      raise exception 'Only an academy administrator can review a submission';
    end if;

    if (
      new.answer_text is distinct from old.answer_text
      or new.answer_url is distinct from old.answer_url
      or new.answer_links is distinct from old.answer_links
      or new.attachments is distinct from old.attachments
    ) and not (
      old.status = 'needs_revision'
      or (old.status = 'submitted' and exists (
        select 1 from public.homework h
        where h.id = old.homework_id
          and h.status = 'published'
          and (h.due_at is null or h.due_at > now())
      ))
    ) then
      raise exception 'This submission can no longer be changed';
    end if;
  end if;
  return new;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'homework-submissions',
  'homework-submissions',
  false,
  10485760,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif',
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain'
  ]::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists homework_submission_files_student_upload on storage.objects;
create policy homework_submission_files_student_upload on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'homework-submissions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.homework h
      join public.class_enrollments e on e.class_id = h.class_id
      where h.id::text = (storage.foldername(name))[2]
        and e.student_id = (select auth.uid())
        and e.status = 'active'
        and (
          (h.status = 'published' and (h.due_at is null or h.due_at > now()))
          or exists (
            select 1 from public.homework_submissions s
            where s.homework_id = h.id
              and s.student_id = (select auth.uid())
              and s.status = 'needs_revision'
          )
        )
    )
  );

drop policy if exists homework_submission_files_student_or_admin_read on storage.objects;
create policy homework_submission_files_student_or_admin_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'homework-submissions'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_academy_admin()
    )
  );

drop policy if exists homework_submission_files_student_or_admin_delete on storage.objects;
create policy homework_submission_files_student_or_admin_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'homework-submissions'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_academy_admin()
    )
  );
