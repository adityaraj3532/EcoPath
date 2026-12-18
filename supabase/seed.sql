-- Optional isolated demo school for a fresh local test database.
do $$
declare sid uuid := 'cb559384-1fe4-4b71-8374-4a8596f61241';
 i int; j int; k int := 0;
 riders int[] := array[28,26,31,22,25,23,26,19];
 sectors int[] := array[12,22,34,50,44,37,18,15];
begin
 insert into public.schools values(sid,'Greenfield School (Synthetic)','Noida') on conflict do nothing;
 if not found then return; end if;
 for i in 1..8 loop
 insert into public.buses values(sid,'Bus 0'||i,'Driver 0'||i,
 (array[32,32,35,30,30,32,35,30])[i],(array[6,6.2,5.8,6.5,6.3,6,5.7,6.4])[i],true);
 for j in 0..(riders[i]-1) loop
 if j%6=0 then
 insert into public.pickup_stops values(sid,(i-1)*100+j/6,'Bus 0'||i,
 'Sector '||sectors[i]||' · Stop '||(1+j/6),time '07:20'+j*interval '1 minute');
 end if;
 insert into public.students values(sid,k+1,'Student '||lpad((k+1)::text,3,'0'),(k%10+1)||'A',(i-1)*100+j/6,false);
 k:=k+1;
 end loop;
 end loop;
end $$;
