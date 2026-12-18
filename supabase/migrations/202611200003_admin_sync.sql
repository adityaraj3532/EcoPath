begin;
alter table public.schools add column revision integer not null default 0;

-- Atomic snapshot for the eight-bus competition scenario. Scope is derived
-- from auth.uid(). No client-supplied school id or role is trusted.
create function public.transport_snapshot(expected integer default null, payload jsonb default null)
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
   if jsonb_array_length(payload->'buses') is distinct from 8
      or jsonb_typeof(payload->'pupils') is distinct from 'array'
      or jsonb_typeof(payload->'stops') is distinct from 'array'
      then raise exception 'Incomplete dataset'; end if;
   delete from public.students where school_id=sid;
   delete from public.pickup_stops where school_id=sid;
   delete from public.buses where school_id=sid;
   insert into public.buses
    select sid, 'Bus 0'||ord, x->>'driver',(x->>'seats')::int,(x->>'mileage')::numeric,(x->>'active')::boolean
    from jsonb_array_elements(payload->'buses') with ordinality as a(x,ord);
   insert into public.pickup_stops
    select sid,id,'Bus 0'||(bus+1),name,"time"::time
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
 'buses',(select jsonb_agg(jsonb_build_object('driver',driver,'active',active,'seats',seats,'mileage',mileage) order by code) from public.buses where school_id=sid),
 'stops',(select jsonb_agg(jsonb_build_object('id',code,'name',name,'time',to_char(pickup,'HH24:MI'),'bus',right(bus,1)::int-1) order by code) from public.pickup_stops where school_id=sid),
 'pupils',(select coalesce(jsonb_agg(jsonb_build_object('id',code,'name',name,'grade',grade,'stop',stop,'archived',archived) order by code),'[]'::jsonb) from public.students where school_id=sid));
end $$;
revoke all on function public.transport_snapshot(integer,jsonb) from public, anon;
grant execute on function public.transport_snapshot(integer,jsonb) to authenticated;
commit;
