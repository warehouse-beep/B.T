-- Tracking System — Supabase PostgreSQL Schema & Row Level Security (RLS)
-- Execute this SQL in your Supabase SQL Editor when connecting your GitHub deployment to Supabase.

create extension if not exists "pgcrypto";

-- Note for existing databases created before the Viewer role existed:
-- Run this single line FIRST (alone), then run the rest of this file:
--   alter type app_role add value if not exists 'viewer';

-- 1. Roles enum
do $$ begin
  create type app_role as enum (
    'receiving_engineer',
    'manufacturing_engineer',
    'packaging_engineer',
    'general_supervisor',
    'viewer',
    'system_admin'
  );
exception
  when duplicate_object then null;
end $$;

-- 2. User profiles linked to Supabase Auth
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text,
  employee_code text unique not null,
  department text not null default '',
  role app_role not null default 'receiving_engineer',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists email text;

-- 3. Role permissions matrix (Granular RBAC)
create table if not exists public.role_permissions (
  role app_role not null,
  permission_key text not null,
  primary key (role, permission_key)
);

-- 4. Items catalog
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  sku text unique not null,
  name text not null,
  category text not null,
  unit text not null check (unit in ('كجم', 'لتر', 'وحدة', 'كرتونة')),
  shelf_life_days integer not null default 365,
  min_alert_qty numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

-- 5. Batches master table
create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text unique not null,
  item_id uuid not null references public.items(id) on delete restrict,
  supplier text not null,
  warehouse_location text not null,
  received_qty numeric(14,2) not null default 0 check (received_qty >= 0),
  manufactured_qty numeric(14,2) not null default 0 check (manufactured_qty >= 0),
  packaged_qty numeric(14,2) not null default 0 check (packaged_qty >= 0),
  remaining_qty numeric(14,2) generated always as (
    greatest(0, case when manufactured_qty > 0 then manufactured_qty else received_qty end - packaged_qty)
  ) stored,
  status text not null check (status in ('received', 'manufacturing', 'packaging', 'completed', 'on_hold')),
  hold_reason text,
  routing text not null default 'WAITING',
  routing_note text,
  routing_updated_at timestamptz,
  routing_updated_by_name text,
  production_date date not null,
  expiry_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade existing tables safely if already created
alter table public.batches add column if not exists routing text not null default 'WAITING';
alter table public.batches add column if not exists routing_note text;
alter table public.batches add column if not exists routing_updated_at timestamptz;
alter table public.batches add column if not exists routing_updated_by_name text;

-- 6. Work orders
create table if not exists public.work_orders (
  id uuid primary key default gen_random_uuid(),
  order_code text unique not null,
  item_id uuid not null references public.items(id) on delete restrict,
  target_qty numeric(14,2) not null check (target_qty > 0),
  fulfilled_qty numeric(14,2) not null default 0 check (fulfilled_qty >= 0),
  customer_or_line text not null,
  due_date date not null,
  status text not null check (status in ('open', 'in_progress', 'completed', 'paused')),
  created_at timestamptz not null default now()
);

-- 7. Stage movements ledger (Receiving / Manufacturing / Packaging)
create table if not exists public.stage_movements (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete restrict,
  stage text not null check (stage in ('receiving', 'manufacturing', 'packaging')),
  quantity numeric(14,2) not null check (quantity > 0),
  work_order_code text,
  line_name text,
  shift text check (shift in ('صباحية', 'مسائية', 'ليلية')),
  reference_no text,
  notes text,
  performed_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 8. Supervisor workflow issues
create table if not exists public.workflow_issues (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.batches(id) on delete set null,
  work_order_code text,
  title text not null,
  description text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null check (status in ('open', 'in_review', 'resolved')),
  reported_by uuid references public.profiles(id),
  resolved_by uuid references public.profiles(id),
  resolution_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- 9. Immutable audit log
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_ref text not null,
  details text not null,
  created_at timestamptz not null default now()
);

-- Helper function to check active role
create or replace function public.has_app_permission(perm text)
returns boolean
language sql stable security definer as $$
  select exists (
    select 1
    from public.profiles p
    left join public.role_permissions rp on rp.role = p.role and rp.permission_key = perm
    where p.id = auth.uid()
      and p.is_active = true
      and (p.role = 'system_admin' or rp.permission_key is not null)
  );
$$;

-- Enable RLS across all tables
alter table public.profiles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.items enable row level security;
alter table public.batches enable row level security;
alter table public.work_orders enable row level security;
alter table public.stage_movements enable row level security;
alter table public.workflow_issues enable row level security;
alter table public.audit_logs enable row level security;

-- Core Policies (re-runnable)
drop policy if exists "Read authenticated profiles" on public.profiles;
create policy "Read authenticated profiles" on public.profiles for select to authenticated using (true);
drop policy if exists "First admin bootstrap profile" on public.profiles;
create policy "First admin bootstrap profile" on public.profiles for insert to authenticated with check (
  id = auth.uid()
  and role = 'system_admin'
  and not exists (select 1 from public.profiles)
);
drop policy if exists "Admin manage profiles" on public.profiles;
create policy "Admin manage profiles" on public.profiles for all to authenticated using (public.has_app_permission('manage_users'));

drop policy if exists "Read role permissions" on public.role_permissions;
create policy "Read role permissions" on public.role_permissions for select to authenticated using (true);
drop policy if exists "Admin manage role permissions" on public.role_permissions;
create policy "Admin manage role permissions" on public.role_permissions for all to authenticated using (public.has_app_permission('manage_permissions'));

drop policy if exists "Read items" on public.items;
create policy "Read items" on public.items for select to authenticated using (true);
drop policy if exists "Insert items" on public.items;
create policy "Insert items" on public.items for insert to authenticated with check (public.has_app_permission('create_item'));
drop policy if exists "Update items" on public.items;
create policy "Update items" on public.items for update to authenticated using (public.has_app_permission('create_item'));

drop policy if exists "Read batches" on public.batches;
create policy "Read batches" on public.batches for select to authenticated using (true);
drop policy if exists "Receiving insert batches" on public.batches;
create policy "Receiving insert batches" on public.batches for insert to authenticated with check (public.has_app_permission('create_receiving'));
drop policy if exists "Authorized update batches" on public.batches;
create policy "Authorized update batches" on public.batches for update to authenticated using (
  public.has_app_permission('create_receiving')
  or public.has_app_permission('create_manufacturing')
  or public.has_app_permission('create_packaging')
  or public.has_app_permission('manage_batch_routing')
  or public.has_app_permission('toggle_quality_hold')
);

drop policy if exists "Read movements" on public.stage_movements;
create policy "Read movements" on public.stage_movements for select to authenticated using (true);
drop policy if exists "Insert movements by stage permission" on public.stage_movements;
create policy "Insert movements by stage permission" on public.stage_movements for insert to authenticated with check (
  (stage = 'receiving' and public.has_app_permission('create_receiving')) or
  (stage = 'manufacturing' and public.has_app_permission('create_manufacturing')) or
  (stage = 'packaging' and public.has_app_permission('create_packaging'))
);

drop policy if exists "Read work orders" on public.work_orders;
create policy "Read work orders" on public.work_orders for select to authenticated using (true);
drop policy if exists "Manage work orders" on public.work_orders;
create policy "Manage work orders" on public.work_orders for all to authenticated using (public.has_app_permission('manage_work_orders'));

drop policy if exists "Read issues" on public.workflow_issues;
create policy "Read issues" on public.workflow_issues for select to authenticated using (true);
drop policy if exists "Insert issues" on public.workflow_issues;
create policy "Insert issues" on public.workflow_issues for insert to authenticated with check (auth.uid() is not null);
drop policy if exists "Resolve issues" on public.workflow_issues;
create policy "Resolve issues" on public.workflow_issues for update to authenticated using (public.has_app_permission('resolve_issues'));

drop policy if exists "Read audit logs" on public.audit_logs;
create policy "Read audit logs" on public.audit_logs for select to authenticated using (public.has_app_permission('view_audit_log'));
drop policy if exists "Append audit logs only" on public.audit_logs;
create policy "Append audit logs only" on public.audit_logs for insert to authenticated with check (auth.uid() is not null);

-- 10. Default role permissions matrix
insert into public.role_permissions (role, permission_key) values
  ('receiving_engineer', 'view_dashboard'),
  ('receiving_engineer', 'create_item'),
  ('receiving_engineer', 'create_receiving'),
  ('receiving_engineer', 'view_reports'),
  ('manufacturing_engineer', 'view_dashboard'),
  ('manufacturing_engineer', 'create_manufacturing'),
  ('manufacturing_engineer', 'view_reports'),
  ('packaging_engineer', 'view_dashboard'),
  ('packaging_engineer', 'create_packaging'),
  ('packaging_engineer', 'view_reports'),
  ('general_supervisor', 'view_dashboard'),
  ('general_supervisor', 'manage_batch_routing'),
  ('general_supervisor', 'manage_work_orders'),
  ('general_supervisor', 'toggle_quality_hold'),
  ('general_supervisor', 'resolve_issues'),
  ('general_supervisor', 'view_reports'),
  ('general_supervisor', 'export_data'),
  ('general_supervisor', 'view_audit_log'),
  ('viewer', 'view_dashboard'),
  ('viewer', 'view_reports'),
  ('system_admin', 'view_dashboard'),
  ('system_admin', 'create_item'),
  ('system_admin', 'create_receiving'),
  ('system_admin', 'create_manufacturing'),
  ('system_admin', 'create_packaging'),
  ('system_admin', 'manage_batch_routing'),
  ('system_admin', 'manage_work_orders'),
  ('system_admin', 'toggle_quality_hold'),
  ('system_admin', 'resolve_issues'),
  ('system_admin', 'view_reports'),
  ('system_admin', 'export_data'),
  ('system_admin', 'manage_users'),
  ('system_admin', 'manage_permissions'),
  ('system_admin', 'view_audit_log')
on conflict do nothing;

-- 11. Enable live multi-device updates
do $$ begin
  alter publication supabase_realtime add table public.items;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.batches;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.work_orders;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.stage_movements;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.workflow_issues;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.role_permissions;
exception when duplicate_object then null; end $$;

-- 12. Enterprise extensions (unit cost, split/merge genealogy, soft allocations, stop-ship, audit rooms)
alter table public.items add column if not exists unit_cost numeric(14,2) default 0;
alter table public.batches add column if not exists parent_batch_ids uuid[] default '{}';
alter table public.batches add column if not exists source_type text default 'received';
alter table public.batches add column if not exists allocated_qty numeric(14,2) default 0;
alter table public.batches add column if not exists allocation_order_code text;
alter table public.batches add column if not exists stop_ship_active boolean default false;
alter table public.batches add column if not exists stop_ship_reason text;
alter table public.batches add column if not exists stop_ship_at timestamptz;
alter table public.batches add column if not exists stop_ship_by_name text;
alter table public.batches add column if not exists doc_version integer default 1;

create table if not exists public.stop_ship_orders (
  id uuid primary key default gen_random_uuid(),
  root_batch_id uuid references public.batches(id) on delete set null,
  root_batch_code text not null,
  affected_batch_ids uuid[] not null default '{}',
  affected_batch_codes text[] not null default '{}',
  reason text not null,
  value_at_risk numeric(14,2) not null default 0,
  triggered_by_name text not null,
  triggered_at timestamptz not null default now(),
  status text not null check (status in ('active', 'resolved')) default 'active',
  resolved_at timestamptz,
  resolved_by_name text,
  resolution_note text
);

create table if not exists public.audit_rooms (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  inspector_name text not null,
  access_code text unique not null,
  routing_filter text,
  batch_codes text[] not null default '{}',
  expires_at date not null,
  is_active boolean not null default true,
  created_by_name text not null,
  created_at timestamptz not null default now()
);

alter table public.stop_ship_orders enable row level security;
alter table public.audit_rooms enable row level security;

drop policy if exists "Read stop ship orders" on public.stop_ship_orders;
create policy "Read stop ship orders" on public.stop_ship_orders for select to authenticated using (true);
drop policy if exists "Manage stop ship orders" on public.stop_ship_orders;
create policy "Manage stop ship orders" on public.stop_ship_orders for all to authenticated using (public.has_app_permission('trigger_stop_ship'));

drop policy if exists "Read audit rooms" on public.audit_rooms;
create policy "Read audit rooms" on public.audit_rooms for select to authenticated using (public.has_app_permission('manage_audit_rooms'));
drop policy if exists "Manage audit rooms" on public.audit_rooms;
create policy "Manage audit rooms" on public.audit_rooms for all to authenticated using (public.has_app_permission('manage_audit_rooms'));

-- 13. Anonymous pre-login check to hide first-time admin setup once any account exists
create or replace function public.needs_admin_setup()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select not exists (select 1 from public.profiles);
$$;

grant execute on function public.needs_admin_setup() to anon, authenticated;

