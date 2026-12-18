begin;
create table public.buses (
 school_id uuid references public.schools not null,
 code text not null,
 driver text not null,
 seats integer not null check (seats between 1 and 100),
 mileage numeric not null check (mileage between 0.1 and 50),
 active boolean not null default true,
 primary key(school_id,code)
);
create unique index active_driver on public.buses(school_id, lower(trim(driver))) where active;

create table public.pickup_stops (
 school_id uuid not null,
 code integer not null,
 bus text not null,
 name text not null,
 pickup time not null check (pickup between '06:45' and '08:05'),
 primary key(school_id,code),
 foreign key(school_id,bus) references public.buses(school_id,code),
 unique(school_id,bus,pickup),
 unique(school_id,bus,name)
);

create table public.students (
 school_id uuid not null,
 code integer not null,
 name text not null,
 grade text not null,
 stop integer not null,
 archived boolean not null default false,
 primary key(school_id,code),
 foreign key(school_id,stop) references public.pickup_stops(school_id,code)
);
create index students_stop on public.students(school_id,stop);

-- Only scoped reads until transactional assignment writes are available.
do $$
declare t text;
begin
 foreach t in array array['students','buses','pickup_stops'] loop
 execute format('alter table public.%I enable row level security', t);
 execute format('revoke all on public.%I from anon, authenticated', t);
 execute format('grant select on public.%I to authenticated', t);
 execute format('create policy school_admin on public.%I for select to authenticated
 using (school_id in (select p.school_id from public.profiles p where p.id=(select auth.uid()) and p.role=''admin''))',t);
 end loop;
end $$;
commit;
