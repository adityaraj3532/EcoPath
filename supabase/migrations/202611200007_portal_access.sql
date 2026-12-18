begin;
-- A college operator verifies each account before binding it to one stable
-- student code or one 1-based bus number. Only privileged SQL can write this.
alter table public.profiles add column transport_subject integer;
alter table public.profiles add constraint transport_subject_valid check (
 transport_subject is null or
 (role in ('student','parent') and transport_subject > 0) or
 (role = 'driver' and transport_subject between 1 and 10)
);
create unique index one_driver_per_vehicle on public.profiles(school_id, transport_subject)
 where role='driver' and transport_subject is not null;
create unique index one_student_account on public.profiles(school_id, transport_subject)
 where role='student' and transport_subject is not null;
commit;
