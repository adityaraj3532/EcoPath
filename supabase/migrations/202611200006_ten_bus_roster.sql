begin;
alter table public.buses
 add column phone text not null default '',
 add column area text not null default '',
 add column service date,
 add column notes text not null default '';
-- Keep existing eight-vehicle rosters readable. Admins must explicitly save
-- ten slots before the new dispatch engine can use the additional buses.
create or replace function public.transport_snapshot(expected integer default null, payload jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 sid uuid;
 rev integer;
begin
 select school_id into sid from public.profiles where id=auth.uid() and role='admin';
 if sid is null then raise exception 'Admin access required'; end if;
 select revision into rev from public.schools where id=sid for update;
 if payload is not null then
   if expected is distinct from rev then raise exception 'Version conflict. Reload before saving.'; end if;
   if jsonb_array_length(payload->'buses') is distinct from 10
      or jsonb_typeof(payload->'pupils') is distinct from 'array'
      or jsonb_typeof(payload->'stops') is distinct from 'array'
      then raise exception 'Incomplete dataset'; end if;
   if exists(select from jsonb_array_elements(payload->'stops') s where (s->>'bus')::integer not between 0 and 9)
      then raise exception 'Invalid bus slot'; end if;
   delete from public.students where school_id=sid;
   delete from public.pickup_stops where school_id=sid;
   delete from public.buses where school_id=sid;
   insert into public.buses(school_id,code,driver,seats,mileage,active,phone,area,service,notes)
    select sid, 'Bus '||lpad(ord::text,2,'0'), x->>'driver',(x->>'seats')::int,(x->>'mileage')::numeric,(x->>'active')::boolean,
      coalesce(x->>'phone',''),coalesce(x->>'area',''),nullif(x->>'service','')::date,coalesce(x->>'notes','')
    from jsonb_array_elements(payload->'buses') with ordinality as a(x,ord);
   insert into public.pickup_stops
    select sid,id,'Bus '||lpad((bus+1)::text,2,'0'),name,"time"::time
    from jsonb_to_recordset(payload->'stops') as a(id int,bus int,name text,"time" text);
   insert into public.students
    select sid,id,name,grade,stop,archived
    from jsonb_to_recordset(payload->'pupils') as a(id int,name text,grade text,stop int,archived boolean);
   if exists (
    select b.code from public.buses b
    join public.pickup_stops p on p.school_id=b.school_id and p.bus=b.code
    join public.students s on s.school_id=p.school_id and s.stop=p.code and not s.archived
    where b.school_id=sid group by b.code,b.active,b.seats
    having not b.active or count(*)>b.seats
   ) then raise exception 'Bus unavailable or over capacity'; end if;
   update public.schools set revision=revision+1 where id=sid returning revision into rev;
 end if;
 return jsonb_build_object('revision',rev,
 'buses',(select jsonb_agg(jsonb_build_object('driver',driver,'phone',phone,'area',area,'service',coalesce(service::text,''),'notes',notes,'active',active,'seats',seats,'mileage',mileage) order by code) from public.buses where school_id=sid),
 'stops',(select coalesce(jsonb_agg(jsonb_build_object('id',code,'name',name,'time',to_char(pickup,'HH24:MI'),'bus',right(bus,2)::int-1) order by code),'[]'::jsonb) from public.pickup_stops where school_id=sid),
 'pupils',(select coalesce(jsonb_agg(jsonb_build_object('id',code,'name',name,'grade',grade,'stop',stop,'archived',archived) order by code),'[]'::jsonb) from public.students where school_id=sid));
end $$;
revoke all on function public.transport_snapshot(integer,jsonb) from public, anon;
grant execute on function public.transport_snapshot(integer,jsonb) to authenticated;
commit;
