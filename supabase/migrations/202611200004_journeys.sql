-- Extension for school deployments. Student and bus codes remain stable across
-- atomic roster replacements. Children are never looked up by code alone.
begin;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check(role in ('admin','operator','parent','student','driver'));
alter table public.profiles add unique(school_id,id);
create table public.school_links(
 school_id uuid references public.schools, user_id uuid, student integer,
 primary key(school_id,user_id,student),
 foreign key(school_id,user_id) references public.profiles(school_id,id) on delete cascade);
create table public.vehicles(
 school_id uuid references public.schools, code text, driver_id uuid,
 private boolean not null, opted_in boolean default false, fuel text not null,
 capacity integer check(capacity>0), mileage numeric check(mileage>0),
 available boolean default false, primary key(school_id,code),
 foreign key(school_id,driver_id) references public.profiles(school_id,id));
create table public.student_locations(
 school_id uuid references public.schools, student integer, pickup integer, dropoff integer,
 primary key(school_id,student));
create table public.trips(
 school_id uuid references public.schools, id uuid default gen_random_uuid(),vehicle text,
 day date not null, state text check(state in ('ready','active','completed')),
 primary key(school_id,id),foreign key(school_id,vehicle) references public.vehicles(school_id,code));
create unique index one_active_trip on public.trips(school_id,vehicle) where state='active';
create table public.route_stops(
 school_id uuid,trip uuid,sequence_no integer,stop integer,scheduled_at timestamptz,
 primary key(school_id,trip,sequence_no),foreign key(school_id,trip) references public.trips(school_id,id));
create table public.seat_reservations(
 school_id uuid,trip uuid,student integer,segment integer,seat integer check(seat>0),
 primary key(school_id,trip,segment,student),unique(school_id,trip,segment,seat),
 foreign key(school_id,trip,segment) references public.route_stops(school_id,trip,sequence_no));
create table public.vehicle_locations(
 school_id uuid,trip uuid,lat numeric check(lat between -90 and 90),lng numeric check(lng between -180 and 180),
 updated_at timestamptz not null default now(),primary key(school_id,trip),
 foreign key(school_id,trip) references public.trips(school_id,id) on delete cascade);
create table public.change_requests(
 school_id uuid references public.schools,id uuid default gen_random_uuid(),student integer not null,
 kind text check(kind in ('pickup','drop-off')),stop integer,stage text not null check(stage in ('parent','school','approved','rejected')),
 primary key(school_id,id));
create unique index pending_change on public.change_requests(school_id,student) where stage in ('parent','school');
create table public.change_approvals(
 school_id uuid,request_id uuid,stage text check(stage in ('parent','school')),actor uuid not null,approved boolean not null,
 reason text,created_at timestamptz default now(),primary key(school_id,request_id,stage),
 check(approved or coalesce(length(trim(reason)),0)>0),
 foreign key(school_id,request_id) references public.change_requests(school_id,id),
 foreign key(school_id,actor) references public.profiles(school_id,id));
create table public.journey_events(
 school_id uuid,trip uuid,id uuid default gen_random_uuid(),student integer,event text not null,
 created_at timestamptz default now(),primary key(school_id,id),
 foreign key(school_id,trip) references public.trips(school_id,id));
create table public.sustainability_reports(
 school_id uuid references public.schools,id uuid default gen_random_uuid(),created_at timestamptz default now(),
 source text check(source in ('estimated','measured','simulated')),metrics jsonb not null,primary key(school_id,id));
do $$
declare t text;
begin
 foreach t in array array['school_links','vehicles','student_locations','trips','route_stops','seat_reservations','vehicle_locations','change_requests','change_approvals','journey_events','sustainability_reports'] loop
 execute format('alter table public.%I enable row level security', t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy scoped_admin on public.%I for select to authenticated using (school_id in (select school_id from public.profiles where id=(select auth.uid()) and role=''admin''))',t);
 end loop;
end $$;
create policy own_links on public.school_links for select to authenticated using(user_id=(select auth.uid()));
create policy linked_events on public.journey_events for select to authenticated using(
 exists(select 1 from public.school_links l where l.school_id=journey_events.school_id and l.student=journey_events.student and l.user_id=(select auth.uid())));
commit;
