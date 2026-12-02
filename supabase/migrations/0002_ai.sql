alter table public.questions
  add column answer_ai boolean not null default false,
  add column explanation_ai boolean not null default false;

grant insert (answer_ai, explanation_ai), update (answer_ai, explanation_ai)
  on public.questions to authenticated;

create table public.ai_providers (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  base_url text not null,
  protocol text not null check (protocol in ('chat', 'responses')),
  model text not null,
  vision boolean not null,
  is_default boolean not null default false,
  encrypted_key text not null,
  revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create unique index ai_providers_one_default on public.ai_providers(owner_id) where is_default;
create index ai_providers_owner_idx on public.ai_providers(owner_id);

create table public.ai_request_leases (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  lease_id uuid not null,
  expires_at timestamptz not null
);

alter table public.ai_providers enable row level security;
alter table public.ai_request_leases enable row level security;
revoke all on public.ai_providers, public.ai_request_leases from anon, authenticated;
grant select, insert, update, delete on public.ai_providers, public.ai_request_leases to service_role;

create function public.set_default_ai_provider(account uuid, provider uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(account::text, 201));
  perform 1 from public.ai_providers p where p.owner_id = account and p.id = provider for update;
  if not found then return false; end if;
  update public.ai_providers set is_default = false where owner_id = account and is_default and id <> provider;
  update public.ai_providers set is_default = true where owner_id = account and id = provider;
  return true;
end;
$$;

create function public.reserve_ai_request(account uuid, lease uuid)
returns boolean language sql security invoker set search_path = '' as $$
  with reservation as (
    insert into public.ai_request_leases (owner_id, lease_id, expires_at)
    values (account, lease, now() + interval '60 seconds')
    on conflict (owner_id) do update
      set lease_id = excluded.lease_id, expires_at = excluded.expires_at
      where ai_request_leases.expires_at <= now()
    returning owner_id
  )
  select exists (select 1 from reservation);
$$;

revoke all on function public.set_default_ai_provider(uuid, uuid), public.reserve_ai_request(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.set_default_ai_provider(uuid, uuid), public.reserve_ai_request(uuid, uuid)
  to service_role;
