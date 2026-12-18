begin;
create schema if not exists ecopath_private;
revoke all on schema ecopath_private from public, anon, authenticated;
create table ecopath_private.dispatch (
    owner text primary key,
    school_id uuid unique references public.schools(id) on delete cascade,
    service_day text not null,
    touched double precision not null,
    state jsonb not null check(jsonb_typeof(state)='object')
);
create index dispatch_due on ecopath_private.dispatch(service_day);
create table ecopath_private.access_links (
    digest text primary key,
    owner text not null references ecopath_private.dispatch on delete cascade,
    role text not null check(role in ('parent','student','driver')),
    subject integer not null,
    expires double precision not null,
    unique(owner, role, subject)
);
create index dispatch_expiry on ecopath_private.access_links(expires);
alter table ecopath_private.dispatch enable row level security;
alter table ecopath_private.access_links enable row level security;
revoke all on all tables in schema ecopath_private from public, anon, authenticated;
commit;
