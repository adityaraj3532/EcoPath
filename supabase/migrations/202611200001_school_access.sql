begin;
create table public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null
);
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  school_id uuid not null references public.schools,
  role text not null check (role in ('admin','operator','parent'))
);
create index profiles_school_idx on public.profiles(school_id);
alter table public.schools enable row level security;
alter table public.profiles enable row level security;
revoke all on public.schools, public.profiles from anon, authenticated;
grant select on public.schools, public.profiles to authenticated;
create policy own_profile on public.profiles for select to authenticated
using (id = (select auth.uid()));
create policy own_school on public.schools for select to authenticated
using (id in (select school_id from public.profiles where id = (select auth.uid())));
commit;
