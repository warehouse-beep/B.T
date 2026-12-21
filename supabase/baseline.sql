-- =============================================================================
-- Tracking System (بستانة تراك) — Clean Baseline Schema
-- =============================================================================
-- هذا هو المرجع الأساسي الوحيد والنظيف لقاعدة البيانات (بدون تكرار للأقسام أو الدوال).
-- • عند إنشاء مشروع Supabase جديد أو بيئة اختبار: شغّل هذا الملف مرة واحدة فقط.
-- • عند أي تعديل مستقبلي على قاعدة البيانات الحالية: لا تعِد تشغيل التاريخ كله؛
--   بل أنشئ ملفاً صغيراً مرقّماً داخل supabase/migrations/ ونفّذه مرة واحدة فقط.
-- • لا يحذف هذا الملف أي بيانات موجودة؛ جميع الأوامر آمنة وقابلة لإعادة التشغيل.
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Roles Enum
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 2. Tables (Final Schema Definitions — 10 Core Tables)
-- -----------------------------------------------------------------------------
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

create table if not exists public.role_permissions (
  role app_role not null,
  permission_key text not null,
  primary key (role, permission_key)
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  sku text unique not null,
  name text not null,
  category text not null,
  unit text not null check (unit in ('كجم', 'لتر', 'وحدة', 'كرتونة')),
  shelf_life_days integer not null default 365,
  min_alert_qty numeric(14,2) not null default 0,
  unit_cost numeric(14,2) default 0,
  created_at timestamptz not null default now()
);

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
  max_capacity_qty numeric(14,2),
  brix numeric(6,2),
  pesticides_tested boolean not null default false,
  pesticides jsonb not null default '[]'::jsonb,
  status text not null check (status in ('received', 'manufacturing', 'packaging', 'completed', 'on_hold')),
  hold_reason text,
  routing text not null default 'WAITING',
  routing_note text,
  routing_updated_at timestamptz,
  routing_updated_by_name text,
  parent_batch_ids uuid[] default '{}',
  source_type text default 'received',
  allocated_qty numeric(14,2) default 0,
  allocation_order_code text,
  stop_ship_active boolean default false,
  stop_ship_reason text,
  stop_ship_at timestamptz,
  stop_ship_by_name text,
  doc_version integer default 1,
  production_date date not null,
  expiry_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

create table if not exists public.stage_movements (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete restrict,
  stage text not null check (stage in ('receiving', 'manufacturing', 'packaging')),
  quantity numeric(14,2) not null check (quantity > 0),
  item_nature text,
  grade text,
  location text,
  work_order_code text,
  line_name text,
  shift text check (shift in ('صباحية', 'مسائية', 'ليلية')),
  reference_no text,
  notes text,
  performed_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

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

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_ref text not null,
  details text not null,
  created_at timestamptz not null default now()
);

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
  expires_at timestamptz not null,
  is_active boolean not null default true,
  created_by_name text not null,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. Indexes
-- -----------------------------------------------------------------------------
create index if not exists idx_stage_movements_location on public.stage_movements (location);
create index if not exists idx_stage_movements_grade on public.stage_movements (grade);
create index if not exists idx_stage_movements_item_nature on public.stage_movements (item_nature);
create index if not exists idx_audit_rooms_expires_at on public.audit_rooms (expires_at);

-- -----------------------------------------------------------------------------
-- 4. Core Helper Functions
-- -----------------------------------------------------------------------------
create or replace function public.has_app_permission(perm text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    left join public.role_permissions rp on rp.role = p.role and rp.permission_key = perm
    where p.id = auth.uid()
      and p.is_active = true
      and (p.role = 'system_admin' or rp.permission_key is not null)
  );
$$;

create or replace function public.needs_admin_setup()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select not exists (select 1 from public.profiles);
$$;

grant execute on function public.needs_admin_setup() to anon, authenticated;

create or replace function public.purge_expired_audit_rooms()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  delete from public.audit_rooms
  where expires_at <= now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

grant execute on function public.purge_expired_audit_rooms() to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Row Level Security (RLS) & Policies
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.items enable row level security;
alter table public.batches enable row level security;
alter table public.work_orders enable row level security;
alter table public.stage_movements enable row level security;
alter table public.workflow_issues enable row level security;
alter table public.audit_logs enable row level security;
alter table public.stop_ship_orders enable row level security;
alter table public.audit_rooms enable row level security;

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
create policy "Update items" on public.items for update to authenticated
  using (public.has_app_permission('create_item') or public.has_app_permission('edit_item_name'))
  with check (public.has_app_permission('create_item') or public.has_app_permission('edit_item_name'));

drop policy if exists "Read batches" on public.batches;
create policy "Read batches" on public.batches for select to authenticated using (true);
drop policy if exists "Receiving insert batches" on public.batches;
create policy "Receiving insert batches" on public.batches for insert to authenticated with check (
  public.has_app_permission('create_receiving')
  or public.has_app_permission('manage_batch_genealogy')
);
drop policy if exists "Authorized update batches" on public.batches;
create policy "Authorized update batches" on public.batches for update to authenticated using (
  public.has_app_permission('create_receiving')
  or public.has_app_permission('create_manufacturing')
  or public.has_app_permission('create_packaging')
  or public.has_app_permission('manage_batch_routing')
  or public.has_app_permission('toggle_quality_hold')
  or public.has_app_permission('manage_batch_genealogy')
  or public.has_app_permission('manage_allocations')
  or public.has_app_permission('trigger_stop_ship')
);

drop policy if exists "Read movements" on public.stage_movements;
create policy "Read movements" on public.stage_movements for select to authenticated using (true);
drop policy if exists "Insert movements by stage permission" on public.stage_movements;
create policy "Insert movements by stage permission" on public.stage_movements for insert to authenticated with check (
  (stage = 'receiving' and public.has_app_permission('create_receiving')) or
  (stage = 'manufacturing' and public.has_app_permission('create_manufacturing')) or
  (stage = 'packaging' and public.has_app_permission('create_packaging'))
);
drop policy if exists "Update stage movements" on public.stage_movements;
create policy "Update stage movements" on public.stage_movements for update to authenticated
  using (
    public.has_app_permission('edit_operations')
    or public.has_app_permission('edit_operation_date')
  )
  with check (
    public.has_app_permission('edit_operations')
    or public.has_app_permission('edit_operation_date')
  );

drop policy if exists "Read work orders" on public.work_orders;
create policy "Read work orders" on public.work_orders for select to authenticated using (true);
drop policy if exists "Manage work orders" on public.work_orders;
create policy "Manage work orders" on public.work_orders for all to authenticated
  using (public.has_app_permission('manage_work_orders') or public.has_app_permission('create_packaging'))
  with check (public.has_app_permission('manage_work_orders') or public.has_app_permission('create_packaging'));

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

drop policy if exists "Read stop ship orders" on public.stop_ship_orders;
create policy "Read stop ship orders" on public.stop_ship_orders for select to authenticated using (true);
drop policy if exists "Manage stop ship orders" on public.stop_ship_orders;
create policy "Manage stop ship orders" on public.stop_ship_orders for all to authenticated using (public.has_app_permission('trigger_stop_ship'));

drop policy if exists "Read audit rooms" on public.audit_rooms;
create policy "Read audit rooms" on public.audit_rooms for select to authenticated using (public.has_app_permission('manage_audit_rooms'));
drop policy if exists "Manage audit rooms" on public.audit_rooms;
create policy "Manage audit rooms" on public.audit_rooms for all to authenticated using (public.has_app_permission('manage_audit_rooms'));

-- -----------------------------------------------------------------------------
-- 6. Default Role Permissions Matrix
-- -----------------------------------------------------------------------------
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
  ('general_supervisor', 'manage_batch_max_limit'),
  ('general_supervisor', 'manage_batch_genealogy'),
  ('general_supervisor', 'manage_allocations'),
  ('general_supervisor', 'manage_work_orders'),
  ('general_supervisor', 'toggle_quality_hold'),
  ('general_supervisor', 'trigger_stop_ship'),
  ('general_supervisor', 'resolve_issues'),
  ('general_supervisor', 'view_reports'),
  ('general_supervisor', 'export_data'),
  ('general_supervisor', 'manage_audit_rooms'),
  ('general_supervisor', 'view_audit_log'),
  ('viewer', 'view_dashboard'),
  ('viewer', 'view_reports'),
  ('system_admin', 'view_dashboard'),
  ('system_admin', 'create_item'),
  ('system_admin', 'create_receiving'),
  ('system_admin', 'create_manufacturing'),
  ('system_admin', 'create_packaging'),
  ('system_admin', 'manage_batch_routing'),
  ('system_admin', 'manage_batch_max_limit'),
  ('system_admin', 'manage_batch_genealogy'),
  ('system_admin', 'manage_allocations'),
  ('system_admin', 'manage_work_orders'),
  ('system_admin', 'toggle_quality_hold'),
  ('system_admin', 'trigger_stop_ship'),
  ('system_admin', 'resolve_issues'),
  ('system_admin', 'view_reports'),
  ('system_admin', 'view_financial_impact'),
  ('system_admin', 'export_data'),
  ('system_admin', 'manage_audit_rooms'),
  ('system_admin', 'manage_users'),
  ('system_admin', 'manage_permissions'),
  ('system_admin', 'view_audit_log'),
  ('system_admin', 'edit_item_name'),
  ('system_admin', 'edit_operations'),
  ('system_admin', 'edit_operation_date')
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- 7. Realtime Publication
-- -----------------------------------------------------------------------------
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
do $$ begin
  alter publication supabase_realtime add table public.stop_ship_orders;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.audit_rooms;
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- 8. Public Timed Audit Room Report RPC
-- -----------------------------------------------------------------------------
create or replace function public.get_public_audit_room_report(p_access_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_access_code, '')));
  v_room public.audit_rooms%rowtype;
  v_batches jsonb := '[]'::jsonb;
  v_movements jsonb := '[]'::jsonb;
begin
  delete from public.audit_rooms where expires_at <= now();

  if v_code = '' or length(v_code) > 64 then
    return jsonb_build_object('valid', false, 'reason', 'not_found_or_expired');
  end if;

  select *
  into v_room
  from public.audit_rooms
  where upper(access_code) = v_code
    and is_active = true
    and expires_at > now()
  limit 1;

  if not found then
    return jsonb_build_object('valid', false, 'reason', 'not_found_or_expired');
  end if;

  with scoped_batches as (
    select
      b.id,
      b.batch_code,
      b.item_id,
      b.warehouse_location,
      b.received_qty,
      b.manufactured_qty,
      b.packaged_qty,
      b.remaining_qty,
      b.max_capacity_qty,
      b.brix,
      b.pesticides_tested,
      b.pesticides,
      b.status,
      coalesce(nullif(trim(b.routing), ''), 'WAITING') as routing,
      coalesce(b.doc_version, 1) as doc_version,
      b.production_date,
      b.expiry_date,
      b.created_at,
      i.name as item_name,
      i.sku as item_sku,
      i.unit as item_unit
    from public.batches b
    join public.items i on i.id = b.item_id
    where (
      v_room.routing_filter is null
      or upper(coalesce(nullif(trim(b.routing), ''), 'WAITING')) = upper(v_room.routing_filter)
    )
    and (
      coalesce(array_length(v_room.batch_codes, 1), 0) = 0
      or upper(b.batch_code) = any(
        select upper(x) from unnest(v_room.batch_codes) as x
      )
    )
    order by b.created_at desc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', sb.id,
        'batchCode', sb.batch_code,
        'itemId', sb.item_id,
        'warehouseLocation', sb.warehouse_location,
        'receivedQty', sb.received_qty,
        'manufacturedQty', sb.manufactured_qty,
        'packagedQty', sb.packaged_qty,
        'remainingQty', sb.remaining_qty,
        'maxCapacityQty', sb.max_capacity_qty,
        'brix', sb.brix,
        'pesticidesTested', sb.pesticides_tested,
        'pesticides', sb.pesticides,
        'status', sb.status,
        'routing', sb.routing,
        'docVersion', sb.doc_version,
        'productionDate', sb.production_date,
        'expiryDate', sb.expiry_date,
        'itemName', sb.item_name,
        'itemSku', sb.item_sku,
        'itemUnit', sb.item_unit
      )
    ),
    '[]'::jsonb
  )
  into v_batches
  from scoped_batches sb;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', mv.id,
        'batchId', mv.batch_id,
        'batchCode', b.batch_code,
        'itemId', mv.item_id,
        'stage', mv.stage,
        'quantity', mv.quantity,
        'unit', coalesce(i.unit, ''),
        'itemNature', mv.item_nature,
        'grade', mv.grade,
        'location', coalesce(nullif(trim(mv.location), ''), b.warehouse_location),
        'workOrderCode', mv.work_order_code,
        'lineName', mv.line_name,
        'shift', mv.shift,
        'performedByName', coalesce(p.full_name, 'فريق التشغيل'),
        'createdAt', mv.created_at
      )
      order by mv.created_at desc
    ),
    '[]'::jsonb
  )
  into v_movements
  from public.stage_movements mv
  join public.batches b on b.id = mv.batch_id
  join public.items i on i.id = mv.item_id
  left join public.profiles p on p.id = mv.performed_by
  where (
    v_room.routing_filter is null
    or upper(coalesce(nullif(trim(b.routing), ''), 'WAITING')) = upper(v_room.routing_filter)
  )
  and (
    coalesce(array_length(v_room.batch_codes, 1), 0) = 0
    or upper(b.batch_code) = any(
      select upper(x) from unnest(v_room.batch_codes) as x
    )
  );

  return jsonb_build_object(
    'valid', true,
    'room', jsonb_build_object(
      'id', v_room.id,
      'title', v_room.title,
      'inspectorName', v_room.inspector_name,
      'accessCode', v_room.access_code,
      'routingFilter', v_room.routing_filter,
      'batchCodes', coalesce(to_jsonb(v_room.batch_codes), '[]'::jsonb),
      'expiresAt', v_room.expires_at,
      'active', v_room.is_active,
      'createdByName', v_room.created_by_name,
      'createdAt', v_room.created_at
    ),
    'batches', v_batches,
    'movements', v_movements
  );
end;
$$;

grant execute on function public.get_public_audit_room_report(text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 9. Atomic Stage & Edit RPC Transactions (Single Final Versions)
-- -----------------------------------------------------------------------------
create or replace function public.update_item_name_tx(
  p_item_id uuid,
  p_new_name text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_item public.items%rowtype;
  v_clean_name text := trim(coalesce(p_new_name, ''));
begin
  if v_uid is null or not public.has_app_permission('edit_item_name') then
    raise exception 'ليس لديك صلاحية تعديل اسم الصنف.';
  end if;
  if v_clean_name = '' then
    raise exception 'يرجى إدخال اسم صحيح للصنف.';
  end if;

  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'الصنف غير موجود.';
  end if;

  update public.items
  set name = v_clean_name
  where id = p_item_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_ref, details)
  values (
    v_uid,
    'تعديل اسم الصنف',
    'item',
    v_item.sku,
    format('من "%s" إلى "%s"', v_item.name, v_clean_name)
  );

  return jsonb_build_object('item_id', p_item_id, 'name', v_clean_name);
end;
$$;

grant execute on function public.update_item_name_tx(uuid, text) to authenticated;

create or replace function public.record_receiving_tx(
  p_batch_code text,
  p_item_id uuid,
  p_supplier text,
  p_warehouse_location text,
  p_quantity numeric,
  p_production_date date,
  p_expiry_date date,
  p_shift text default null,
  p_reference_no text default null,
  p_notes text default null,
  p_max_capacity_qty numeric default null,
  p_grade text default null,
  p_operation_at timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_batch_code, '')));
  v_existing public.batches%rowtype;
  v_batch_id uuid;
  v_is_existing boolean := false;
  v_item_name text;
  v_clean_max numeric;
  v_effective_max numeric;
  v_next_received numeric;
  v_location text;
  v_grade text := nullif(trim(coalesce(p_grade, '')), '');
  v_op_at timestamptz := coalesce(p_operation_at, now());
begin
  if v_uid is null or not public.has_app_permission('create_receiving') then
    raise exception 'ليس لديك صلاحية تسجيل الاستلام.';
  end if;
  if p_operation_at is not null and not public.has_app_permission('edit_operation_date') then
    raise exception 'ليس لديك صلاحية تحديد تاريخ مخصص للعملية (غير تاريخ اليوم).';
  end if;
  if v_code = '' then
    raise exception 'يرجى إدخال رقم الباتش.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'يجب أن تكون الكمية المستلمة أكبر من صفر.';
  end if;

  if p_max_capacity_qty is not null then
    if not public.has_app_permission('manage_batch_max_limit') then
      raise exception 'ليس لديك صلاحية تحديد أو تعديل الحد الأقصى للباتش.';
    end if;
    if p_max_capacity_qty <= 0 then
      raise exception 'الحد الأقصى للباتش يجب أن يكون أكبر من صفر.';
    end if;
    v_clean_max := round(p_max_capacity_qty::numeric, 2);
  end if;

  select name into v_item_name from public.items where id = p_item_id;
  if v_item_name is null then
    raise exception 'الصنف المختار غير موجود.';
  end if;

  select * into v_existing from public.batches where upper(batch_code) = v_code for update;
  if found then
    if v_existing.item_id <> p_item_id then
      raise exception 'رقم الباتش مستخدم بالفعل لصنف آخر.';
    end if;
    v_is_existing := true;
    v_batch_id := v_existing.id;
    v_effective_max := coalesce(v_clean_max, v_existing.max_capacity_qty);
    v_next_received := round((v_existing.received_qty + p_quantity)::numeric, 2);
    v_location := coalesce(nullif(trim(p_warehouse_location), ''), v_existing.warehouse_location, 'منطقة الاستلام الرئيسية');

    if v_effective_max is not null and v_next_received > v_effective_max then
      raise exception 'الكمية تتجاوز الحد الأقصى للباتش (%). المتبقي لإتمام الحد الأقصى: %.',
        v_effective_max, greatest(0, round((v_effective_max - v_existing.received_qty)::numeric, 2));
    end if;

    update public.batches
    set received_qty = v_next_received,
        max_capacity_qty = v_effective_max,
        warehouse_location = v_location,
        updated_at = now()
    where id = v_batch_id;
  else
    if v_clean_max is not null and round(p_quantity::numeric, 2) > v_clean_max then
      raise exception 'الكمية المستلمة تتجاوز الحد الأقصى المحدد للباتش (%).', v_clean_max;
    end if;
    v_location := coalesce(nullif(trim(p_warehouse_location), ''), 'منطقة الاستلام الرئيسية');

    insert into public.batches (
      batch_code, item_id, supplier, warehouse_location,
      received_qty, manufactured_qty, packaged_qty, max_capacity_qty,
      status, routing, production_date, expiry_date
    ) values (
      v_code,
      p_item_id,
      coalesce(nullif(trim(p_supplier), ''), 'مورد معتمد'),
      v_location,
      round(p_quantity::numeric, 2),
      0,
      0,
      v_clean_max,
      'received',
      'WAITING',
      p_production_date,
      p_expiry_date
    )
    returning id into v_batch_id;
  end if;

  insert into public.stage_movements (
    batch_id, item_id, stage, quantity, grade, location, shift, reference_no, notes, performed_by, created_at
  ) values (
    v_batch_id,
    p_item_id,
    'receiving',
    round(p_quantity::numeric, 2),
    v_grade,
    v_location,
    nullif(trim(coalesce(p_shift, '')), ''),
    nullif(trim(coalesce(p_reference_no, '')), ''),
    nullif(trim(coalesce(p_notes, '')), ''),
    v_uid,
    v_op_at
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_ref, details)
  values (
    v_uid,
    case when v_is_existing then 'إضافة كمية مستلمة لباتش قائم' else 'تسجيل استلام باتش جديد' end,
    'batch',
    v_code,
    format('استلام كمية %s من %s%s — الموقع: %s%s',
      round(p_quantity::numeric, 2),
      v_item_name,
      case when v_grade is not null then ' (' || v_grade || ')' else '' end,
      v_location,
      case when p_operation_at is not null then ' — تاريخ العملية: ' || to_char(p_operation_at, 'YYYY-MM-DD') else '' end
    )
  );

  return jsonb_build_object('batch_id', v_batch_id, 'batch_code', v_code);
end;
$$;

grant execute on function public.record_receiving_tx(text, uuid, text, text, numeric, date, date, text, text, text, numeric, text, timestamptz) to authenticated;

create or replace function public.record_manufacturing_tx(
  p_batch_id uuid,
  p_quantity numeric,
  p_line_name text,
  p_shift text,
  p_notes text default null,
  p_location text default null,
  p_grade text default null,
  p_item_nature text default null,
  p_operation_at timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.batches%rowtype;
  v_new_mfg numeric;
  v_next_status text;
  v_location text;
  v_grade text := nullif(trim(coalesce(p_grade, '')), '');
  v_nature text := nullif(trim(coalesce(p_item_nature, '')), '');
  v_label text := '';
  v_op_at timestamptz := coalesce(p_operation_at, now());
begin
  if v_uid is null or not public.has_app_permission('create_manufacturing') then
    raise exception 'ليس لديك صلاحية تسجيل التصنيع.';
  end if;
  if p_operation_at is not null and not public.has_app_permission('edit_operation_date') then
    raise exception 'ليس لديك صلاحية تحديد تاريخ مخصص للعملية (غير تاريخ اليوم).';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'يجب أن تكون الكمية المصنعة أكبر من صفر.';
  end if;

  select * into v_batch from public.batches where id = p_batch_id for update;
  if not found then
    raise exception 'الباتش المحدد غير موجود.';
  end if;
  if v_batch.status = 'on_hold' then
    raise exception 'هذا الباتش موقوف للجودة ولا يمكن التصنيع عليه حالياً.';
  end if;

  v_location := coalesce(nullif(trim(coalesce(p_location, '')), ''), v_batch.warehouse_location, 'الموقع الرئيسي');
  v_new_mfg := round((v_batch.manufactured_qty + p_quantity)::numeric, 2);
  v_next_status := case
    when v_batch.packaged_qty >= v_new_mfg and v_new_mfg > 0 then 'completed'
    when v_batch.packaged_qty > 0 then 'packaging'
    else 'manufacturing'
  end;

  update public.batches
  set manufactured_qty = v_new_mfg,
      status = v_next_status,
      updated_at = now()
  where id = v_batch.id;

  insert into public.stage_movements (
    batch_id, item_id, stage, quantity, item_nature, grade, location, line_name, shift, notes, performed_by, created_at
  ) values (
    v_batch.id,
    v_batch.item_id,
    'manufacturing',
    round(p_quantity::numeric, 2),
    v_nature,
    v_grade,
    v_location,
    coalesce(nullif(trim(p_line_name), ''), 'خط التصنيع الرئيسي'),
    nullif(trim(coalesce(p_shift, '')), ''),
    nullif(trim(coalesce(p_notes, '')), ''),
    v_uid,
    v_op_at
  );

  if v_batch.received_qty > 0 and (v_new_mfg > v_batch.received_qty * 1.02 or v_new_mfg < v_batch.received_qty * 0.85) then
    insert into public.workflow_issues (batch_id, title, description, severity, status, reported_by)
    values (
      v_batch.id,
      format('فارق كمية في التصنيع للباتش %s', v_batch.batch_code),
      format('الكمية المستلمة %s مقابل المصنّع التراكمي %s.', v_batch.received_qty, v_new_mfg),
      case when v_new_mfg > v_batch.received_qty * 1.02 then 'high' else 'medium' end,
      'open',
      v_uid
    );
  end if;

  if v_nature is not null and v_grade is not null then
    v_label := format(' (%s · %s)', v_nature, v_grade);
  elsif v_nature is not null then
    v_label := format(' (%s)', v_nature);
  elsif v_grade is not null then
    v_label := format(' (%s)', v_grade);
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_ref, details)
  values (
    v_uid,
    'تسجيل كمية تصنيع',
    'movement',
    v_batch.batch_code,
    format('تصنيع %s%s على %s (%s) — الموقع: %s%s',
      round(p_quantity::numeric, 2),
      v_label,
      coalesce(nullif(trim(p_line_name), ''), 'خط التصنيع الرئيسي'),
      coalesce(p_shift, ''),
      v_location,
      case when p_operation_at is not null then ' — تاريخ العملية: ' || to_char(p_operation_at, 'YYYY-MM-DD') else '' end
    )
  );

  return jsonb_build_object('batch_id', v_batch.id, 'manufactured_qty', v_new_mfg);
end;
$$;

grant execute on function public.record_manufacturing_tx(uuid, numeric, text, text, text, text, text, text, timestamptz) to authenticated;

create or replace function public.record_packaging_tx(
  p_batch_id uuid,
  p_work_order_code text,
  p_quantity numeric,
  p_line_name text default null,
  p_shift text default null,
  p_notes text default null,
  p_location text default null,
  p_grade text default null,
  p_item_nature text default null,
  p_operation_at timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.batches%rowtype;
  v_wo public.work_orders%rowtype;
  v_wo_code text := upper(trim(coalesce(p_work_order_code, '')));
  v_avail numeric;
  v_new_pkg numeric;
  v_next_status text;
  v_next_fulfilled numeric;
  v_clean_line text := coalesce(nullif(trim(p_line_name), ''), 'خط التعبئة الرئيسي');
  v_location text;
  v_grade text := nullif(trim(coalesce(p_grade, '')), '');
  v_nature text := nullif(trim(coalesce(p_item_nature, '')), '');
  v_combo_mfg numeric := 0;
  v_combo_pkg numeric := 0;
  v_has_nature_mfg boolean := false;
  v_grade_mfg numeric := 0;
  v_grade_pkg numeric := 0;
  v_label text := '';
  v_op_at timestamptz := coalesce(p_operation_at, now());
begin
  if v_uid is null or not public.has_app_permission('create_packaging') then
    raise exception 'ليس لديك صلاحية صرف وتعبئة الباتشات.';
  end if;
  if p_operation_at is not null and not public.has_app_permission('edit_operation_date') then
    raise exception 'ليس لديك صلاحية تحديد تاريخ مخصص للعملية (غير تاريخ اليوم).';
  end if;
  if v_wo_code = '' then
    raise exception 'يجب ربط عملية الصرف برقم أمر الشغل.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'يجب أن تكون الكمية المنصرفة أكبر من صفر.';
  end if;

  select * into v_batch from public.batches where id = p_batch_id for update;
  if not found then
    raise exception 'الباتش المحدد غير موجود.';
  end if;
  if v_batch.status = 'on_hold' then
    raise exception 'محظور أمنياً: هذا الباتش موقوف للجودة حالياً.';
  end if;
  if v_batch.manufactured_qty <= 0 then
    raise exception 'لا يمكن الصرف قبل تسجيل الكمية المصنعة من مهندس التصنيع.';
  end if;

  v_avail := round((v_batch.manufactured_qty - v_batch.packaged_qty)::numeric, 2);
  if p_quantity > v_avail then
    raise exception 'الكمية المطلوبة تتجاوز الرصيد المتاح للتعبئة.';
  end if;

  select exists(
    select 1 from public.stage_movements
    where batch_id = v_batch.id
      and stage = 'manufacturing'
      and nullif(trim(coalesce(item_nature, '')), '') is not null
  ) into v_has_nature_mfg;

  if v_nature is not null and v_has_nature_mfg then
    if v_grade is not null then
      select coalesce(sum(quantity), 0) into v_combo_mfg
      from public.stage_movements
      where batch_id = v_batch.id
        and stage = 'manufacturing'
        and lower(trim(coalesce(item_nature, ''))) = lower(v_nature)
        and lower(trim(coalesce(grade, ''))) = lower(v_grade);

      select coalesce(sum(quantity), 0) into v_combo_pkg
      from public.stage_movements
      where batch_id = v_batch.id
        and stage = 'packaging'
        and lower(trim(coalesce(item_nature, ''))) = lower(v_nature)
        and lower(trim(coalesce(grade, ''))) = lower(v_grade);

      if p_quantity > round((v_combo_mfg - v_combo_pkg)::numeric, 2) then
        raise exception 'الكمية المطلوبة تتجاوز الرصيد المتاح لـ (% · %): %.', v_nature, v_grade, greatest(0, round((v_combo_mfg - v_combo_pkg)::numeric, 2));
      end if;
    else
      select coalesce(sum(quantity), 0) into v_combo_mfg
      from public.stage_movements
      where batch_id = v_batch.id
        and stage = 'manufacturing'
        and lower(trim(coalesce(item_nature, ''))) = lower(v_nature);

      select coalesce(sum(quantity), 0) into v_combo_pkg
      from public.stage_movements
      where batch_id = v_batch.id
        and stage = 'packaging'
        and lower(trim(coalesce(item_nature, ''))) = lower(v_nature);

      if p_quantity > round((v_combo_mfg - v_combo_pkg)::numeric, 2) then
        raise exception 'الكمية المطلوبة تتجاوز الرصيد المتاح للطبيعة (%): %.', v_nature, greatest(0, round((v_combo_mfg - v_combo_pkg)::numeric, 2));
      end if;
    end if;
  elsif v_grade is not null then
    select coalesce(sum(quantity), 0) into v_grade_mfg
    from public.stage_movements
    where batch_id = v_batch.id and stage = 'manufacturing' and lower(trim(coalesce(grade, ''))) = lower(v_grade);

    if v_grade_mfg > 0 then
      select coalesce(sum(quantity), 0) into v_grade_pkg
      from public.stage_movements
      where batch_id = v_batch.id and stage = 'packaging' and lower(trim(coalesce(grade, ''))) = lower(v_grade);

      if p_quantity > round((v_grade_mfg - v_grade_pkg)::numeric, 2) then
        raise exception 'الكمية المطلوبة تتجاوز الرصيد المتاح من الدرجة (%): %.', v_grade, greatest(0, round((v_grade_mfg - v_grade_pkg)::numeric, 2));
      end if;
    end if;
  end if;

  v_location := coalesce(nullif(trim(coalesce(p_location, '')), ''), v_batch.warehouse_location, 'الموقع الرئيسي');
  v_new_pkg := round((v_batch.packaged_qty + p_quantity)::numeric, 2);
  v_next_status := case when v_new_pkg >= v_batch.manufactured_qty then 'completed' else 'packaging' end;

  update public.batches
  set packaged_qty = v_new_pkg,
      status = v_next_status,
      updated_at = now()
  where id = v_batch.id;

  insert into public.stage_movements (
    batch_id, item_id, stage, quantity, item_nature, grade, location, work_order_code, line_name, shift, notes, performed_by, created_at
  ) values (
    v_batch.id,
    v_batch.item_id,
    'packaging',
    round(p_quantity::numeric, 2),
    v_nature,
    v_grade,
    v_location,
    v_wo_code,
    v_clean_line,
    nullif(trim(coalesce(p_shift, '')), ''),
    nullif(trim(coalesce(p_notes, '')), ''),
    v_uid,
    v_op_at
  );

  select * into v_wo from public.work_orders where upper(order_code) = v_wo_code for update;
  if found then
    v_next_fulfilled := round((v_wo.fulfilled_qty + p_quantity)::numeric, 2);
    update public.work_orders
    set fulfilled_qty = v_next_fulfilled,
        status = case when v_next_fulfilled >= target_qty then 'completed' else 'in_progress' end
    where id = v_wo.id;
  else
    insert into public.work_orders (
      order_code, item_id, target_qty, fulfilled_qty, customer_or_line, due_date, status
    ) values (
      v_wo_code,
      v_batch.item_id,
      round(p_quantity::numeric, 2),
      round(p_quantity::numeric, 2),
      v_clean_line,
      current_date,
      'in_progress'
    );
  end if;

  if v_nature is not null and v_grade is not null then
    v_label := format(' (%s · %s)', v_nature, v_grade);
  elsif v_nature is not null then
    v_label := format(' (%s)', v_nature);
  elsif v_grade is not null then
    v_label := format(' (%s)', v_grade);
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_ref, details)
  values (
    v_uid,
    'صرف باتش وربط بأمر شغل',
    'movement',
    format('%s / %s', v_batch.batch_code, v_wo_code),
    format('صرف %s%s لأمر الشغل %s على %s — الموقع: %s%s',
      round(p_quantity::numeric, 2),
      v_label,
      v_wo_code,
      v_clean_line,
      v_location,
      case when p_operation_at is not null then ' — تاريخ العملية: ' || to_char(p_operation_at, 'YYYY-MM-DD') else '' end
    )
  );

  return jsonb_build_object('batch_id', v_batch.id, 'packaged_qty', v_new_pkg, 'work_order_code', v_wo_code);
end;
$$;

grant execute on function public.record_packaging_tx(uuid, text, numeric, text, text, text, text, text, text, timestamptz) to authenticated;

create or replace function public.update_stage_movement_tx(
  p_movement_id uuid,
  p_quantity numeric,
  p_grade text default null,
  p_location text default null,
  p_work_order_code text default null,
  p_line_name text default null,
  p_shift text default null,
  p_reference_no text default null,
  p_notes text default null,
  p_item_nature text default null,
  p_operation_at timestamptz default null,
  p_target_batch_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_can_edit_ops boolean := public.has_app_permission('edit_operations');
  v_can_edit_date boolean := public.has_app_permission('edit_operation_date');
  v_mv public.stage_movements%rowtype;
  v_source public.batches%rowtype;
  v_target public.batches%rowtype;
  v_lock_first uuid;
  v_lock_second uuid;
  v_target_id uuid;
  v_is_moving boolean := false;
  v_old_qty numeric;
  v_new_qty numeric;
  v_delta numeric;
  v_src_new_rec numeric;
  v_src_new_mfg numeric;
  v_src_new_pkg numeric;
  v_src_next_status text;
  v_tgt_new_rec numeric;
  v_tgt_new_mfg numeric;
  v_tgt_new_pkg numeric;
  v_tgt_next_status text;
  v_clean_grade text := nullif(trim(coalesce(p_grade, '')), '');
  v_clean_nature text := nullif(trim(coalesce(p_item_nature, '')), '');
  v_clean_loc text := nullif(trim(coalesce(p_location, '')), '');
  v_clean_line text := nullif(trim(coalesce(p_line_name, '')), '');
  v_clean_shift text := nullif(trim(coalesce(p_shift, '')), '');
  v_clean_ref text := nullif(trim(coalesce(p_reference_no, '')), '');
  v_clean_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_clean_wo text := nullif(upper(trim(coalesce(p_work_order_code, ''))), '');
  v_old_wo text;
  v_wo public.work_orders%rowtype;
  v_next_fulfilled numeric;
  v_date_changed boolean := false;
  v_ops_changed boolean := false;
  v_check_batch_id uuid;
  v_check_batch_code text;
  v_has_nature_mfg boolean;
  v_has_grade_mfg boolean;
  v_bad_nature text;
  v_bad_grade text;
  v_bad_pkg numeric;
  v_bad_mfg numeric;
  v_affected_batches uuid[];
begin
  if v_uid is null or (not v_can_edit_ops and not v_can_edit_date) then
    raise exception 'ليس لديك صلاحية تعديل العمليات أو تاريخها.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'يجب أن تكون الكمية أكبر من صفر.';
  end if;

  select * into v_mv from public.stage_movements where id = p_movement_id for update;
  if not found then
    raise exception 'العملية غير موجودة.';
  end if;

  v_target_id := coalesce(p_target_batch_id, v_mv.batch_id);
  v_is_moving := (v_target_id <> v_mv.batch_id);

  -- Lock both batches in deterministic id order to prevent deadlocks
  if v_is_moving then
    if v_mv.batch_id < v_target_id then
      v_lock_first := v_mv.batch_id;
      v_lock_second := v_target_id;
    else
      v_lock_first := v_target_id;
      v_lock_second := v_mv.batch_id;
    end if;
    perform 1 from public.batches where id = v_lock_first for update;
    perform 1 from public.batches where id = v_lock_second for update;
  end if;

  select * into v_source from public.batches where id = v_mv.batch_id for update;
  if not found then
    raise exception 'الباتش المرتبط بالعملية غير موجود.';
  end if;

  if v_is_moving then
    select * into v_target from public.batches where id = v_target_id for update;
    if not found then
      raise exception 'الباتش الهدف المختار غير موجود.';
    end if;
  else
    v_target := v_source;
  end if;

  v_old_qty := v_mv.quantity;
  v_new_qty := round(p_quantity::numeric, 2);
  v_delta := round((v_new_qty - v_old_qty)::numeric, 2);
  v_old_wo := nullif(upper(trim(coalesce(v_mv.work_order_code, ''))), '');

  v_date_changed := p_operation_at is not null and p_operation_at <> v_mv.created_at;
  if v_date_changed and not v_can_edit_date then
    raise exception 'ليس لديك صلاحية تعديل تاريخ العملية.';
  end if;

  v_ops_changed :=
    v_is_moving
    or v_new_qty <> v_old_qty
    or coalesce(v_clean_nature, '') <> coalesce(nullif(trim(coalesce(v_mv.item_nature, '')), ''), '')
    or coalesce(v_clean_grade, '') <> coalesce(nullif(trim(coalesce(v_mv.grade, '')), ''), '')
    or coalesce(v_clean_loc, coalesce(v_mv.location, '')) <> coalesce(v_mv.location, '')
    or (v_mv.stage = 'packaging' and coalesce(v_clean_wo, '') <> coalesce(v_old_wo, ''))
    or coalesce(v_clean_line, '') <> coalesce(nullif(trim(coalesce(v_mv.line_name, '')), ''), '')
    or coalesce(v_clean_shift, '') <> coalesce(nullif(trim(coalesce(v_mv.shift, '')), ''), '')
    or coalesce(v_clean_ref, '') <> coalesce(nullif(trim(coalesce(v_mv.reference_no, '')), ''), '')
    or coalesce(v_clean_notes, '') <> coalesce(nullif(trim(coalesce(v_mv.notes, '')), ''), '');

  if v_ops_changed and not v_can_edit_ops then
    raise exception 'ليس لديك صلاحية تعديل بيانات العملية أو تغيير الباتش؛ يمكنك تعديل التاريخ فقط.';
  end if;

  if v_mv.stage = 'packaging' and v_clean_wo is null then
    raise exception 'عملية التعبئة يجب أن تظل مرتبطة بأمر شغل.';
  end if;

  if not v_is_moving then
    v_src_new_rec := v_source.received_qty;
    v_src_new_mfg := v_source.manufactured_qty;
    v_src_new_pkg := v_source.packaged_qty;

    if v_mv.stage = 'receiving' then
      v_src_new_rec := round((v_source.received_qty + v_delta)::numeric, 2);
      if v_src_new_rec < 0 then
        raise exception 'التعديل يؤدي إلى رصيد استلام سالب للباتش %.', v_source.batch_code;
      end if;
      if v_source.max_capacity_qty is not null and v_src_new_rec > v_source.max_capacity_qty then
        raise exception 'الكمية المعدلة (%) تتجاوز الحد الأقصى للباتش (%).', v_src_new_rec, v_source.max_capacity_qty;
      end if;
      if v_src_new_rec < v_source.manufactured_qty then
        raise exception 'لا يمكن تقليل الاستلام إلى % لأن هناك كمية مصنّعة (%) مسجلة بالفعل — عدّل مرحلة التصنيع أولاً.', v_src_new_rec, v_source.manufactured_qty;
      end if;
      if v_src_new_rec < v_source.packaged_qty then
        raise exception 'لا يمكن تقليل الاستلام إلى % لأن هناك كمية معبأة (%) مسجلة بالفعل — عدّل المراحل اللاحقة أولاً.', v_src_new_rec, v_source.packaged_qty;
      end if;
    elsif v_mv.stage = 'manufacturing' then
      if v_source.received_qty <= 0 then
        raise exception 'لا يمكن تعديل مرحلة التصنيع لعدم وجود استلام مسجل على الباتش % — عدّل أو سجّل مرحلة الاستلام أولاً.', v_source.batch_code;
      end if;
      v_src_new_mfg := round((v_source.manufactured_qty + v_delta)::numeric, 2);
      if v_src_new_mfg < 0 then
        raise exception 'التعديل يؤدي إلى رصيد تصنيع سالب للباتش %.', v_source.batch_code;
      end if;
      if v_src_new_mfg < v_source.packaged_qty then
        raise exception 'لا يمكن تقليل الكمية المصنعة إلى % لأقل من الكمية المعبأة بالفعل (%) — عدّل مرحلة التعبئة أولاً.', v_src_new_mfg, v_source.packaged_qty;
      end if;
    elsif v_mv.stage = 'packaging' then
      if v_source.received_qty <= 0 or v_source.manufactured_qty <= 0 then
        raise exception 'لا يمكن تعديل التعبئة لعدم اكتمال المراحل السابقة (الاستلام والتصنيع) للباتش % — عدّل المراحل السابقة أولاً.', v_source.batch_code;
      end if;
      v_src_new_pkg := round((v_source.packaged_qty + v_delta)::numeric, 2);
      if v_src_new_pkg < 0 then
        raise exception 'التعديل يؤدي إلى رصيد تعبئة سالب للباتش %.', v_source.batch_code;
      end if;
      if v_src_new_pkg > v_source.manufactured_qty then
        raise exception 'الكمية المعبأة (%) تتجاوز إجمالي المصنّع (%) — عدّل مرحلة التصنيع أولاً.', v_src_new_pkg, v_source.manufactured_qty;
      end if;
    end if;

    v_src_next_status := case
      when v_source.status = 'on_hold' then 'on_hold'
      when v_src_new_mfg > 0 and v_src_new_pkg >= v_src_new_mfg then 'completed'
      when v_src_new_pkg > 0 then 'packaging'
      when v_src_new_mfg > 0 then 'manufacturing'
      else 'received'
    end;
    v_affected_batches := array[v_source.id];
  else
    if v_target.status = 'on_hold' then
      raise exception 'الباتش الهدف (%) موقوف للجودة ولا يمكن نقل العملية إليه حالياً.', v_target.batch_code;
    end if;

    v_src_new_rec := case when v_mv.stage = 'receiving' then round((v_source.received_qty - v_old_qty)::numeric, 2) else v_source.received_qty end;
    v_src_new_mfg := case when v_mv.stage = 'manufacturing' then round((v_source.manufactured_qty - v_old_qty)::numeric, 2) else v_source.manufactured_qty end;
    v_src_new_pkg := case when v_mv.stage = 'packaging' then round((v_source.packaged_qty - v_old_qty)::numeric, 2) else v_source.packaged_qty end;

    if v_src_new_rec < 0 or v_src_new_mfg < 0 or v_src_new_pkg < 0 then
      raise exception 'نقل العملية يؤدي إلى رصيد سالب في الباتش %.', v_source.batch_code;
    end if;
    if v_mv.stage = 'receiving' and v_src_new_rec < v_source.manufactured_qty then
      raise exception 'لا يمكن نقل الاستلام من الباتش % لأن هناك كمية مصنّعة (%) مرتبطة به — عدّل أو انقل مرحلة التصنيع أولاً.', v_source.batch_code, v_source.manufactured_qty;
    end if;
    if v_mv.stage = 'receiving' and v_src_new_rec < v_source.packaged_qty then
      raise exception 'لا يمكن نقل الاستلام من الباتش % لأن هناك كمية معبأة (%) مرتبطة به — عدّل المراحل اللاحقة أولاً.', v_source.batch_code, v_source.packaged_qty;
    end if;
    if v_mv.stage = 'manufacturing' and v_src_new_mfg < v_src_new_pkg then
      raise exception 'لا يمكن نقل التصنيع من الباتش % لأن هناك كمية معبأة (%) مرتبطة به — عدّل أو انقل مرحلة التعبئة أولاً.', v_source.batch_code, v_src_new_pkg;
    end if;

    v_tgt_new_rec := case when v_mv.stage = 'receiving' then round((v_target.received_qty + v_new_qty)::numeric, 2) else v_target.received_qty end;
    v_tgt_new_mfg := case when v_mv.stage = 'manufacturing' then round((v_target.manufactured_qty + v_new_qty)::numeric, 2) else v_target.manufactured_qty end;
    v_tgt_new_pkg := case when v_mv.stage = 'packaging' then round((v_target.packaged_qty + v_new_qty)::numeric, 2) else v_target.packaged_qty end;

    if v_mv.stage = 'receiving' and v_target.max_capacity_qty is not null and v_tgt_new_rec > v_target.max_capacity_qty then
      raise exception 'نقل الكمية إلى الباتش % يجعل المستلم (%) يتجاوز الحد الأقصى للباتش (%).', v_target.batch_code, v_tgt_new_rec, v_target.max_capacity_qty;
    end if;
    if v_mv.stage = 'manufacturing' and v_target.received_qty <= 0 then
      raise exception 'لا يمكن نقل التصنيع إلى الباتش % لأنه لم يُسجَّل له استلام بعد — عدّل أو سجّل مرحلة الاستلام أولاً.', v_target.batch_code;
    end if;
    if v_mv.stage = 'packaging' then
      if v_target.received_qty <= 0 or v_target.manufactured_qty <= 0 then
        raise exception 'لا يمكن نقل التعبئة إلى الباتش % لعدم اكتمال المراحل السابقة (الاستلام والتصنيع) — عدّل المراحل السابقة أولاً.', v_target.batch_code;
      end if;
      if v_tgt_new_pkg > v_tgt_new_mfg then
        raise exception 'نقل التعبئة إلى الباتش % يجعل إجمالي المعبأ (%) يتجاوز المصنّع (%) — عدّل مرحلة التصنيع أولاً.', v_target.batch_code, v_tgt_new_pkg, v_tgt_new_mfg;
      end if;
    end if;

    v_src_next_status := case
      when v_source.status = 'on_hold' then 'on_hold'
      when v_src_new_mfg > 0 and v_src_new_pkg >= v_src_new_mfg then 'completed'
      when v_src_new_pkg > 0 then 'packaging'
      when v_src_new_mfg > 0 then 'manufacturing'
      else 'received'
    end;
    v_tgt_next_status := case
      when v_target.status = 'on_hold' then 'on_hold'
      when v_tgt_new_mfg > 0 and v_tgt_new_pkg >= v_tgt_new_mfg then 'completed'
      when v_tgt_new_pkg > 0 then 'packaging'
      when v_tgt_new_mfg > 0 then 'manufacturing'
      else 'received'
    end;
    v_affected_batches := array[v_source.id, v_target.id];
  end if;

  update public.stage_movements
  set batch_id = v_target.id,
      item_id = v_target.item_id,
      quantity = v_new_qty,
      item_nature = v_clean_nature,
      grade = v_clean_grade,
      location = coalesce(v_clean_loc, case when v_is_moving then v_target.warehouse_location else location end),
      work_order_code = case when v_mv.stage = 'packaging' then v_clean_wo else work_order_code end,
      line_name = v_clean_line,
      shift = v_clean_shift,
      reference_no = v_clean_ref,
      notes = v_clean_notes,
      created_at = coalesce(p_operation_at, created_at)
  where id = p_movement_id;

  -- Check (item_nature, grade) or (grade) balance atomically across affected batches
  if v_ops_changed and v_mv.stage in ('manufacturing', 'packaging') then
    foreach v_check_batch_id in array v_affected_batches loop
      v_check_batch_code := case when v_check_batch_id = v_source.id then v_source.batch_code else v_target.batch_code end;

      select exists (
        select 1 from public.stage_movements
        where batch_id = v_check_batch_id
          and stage = 'manufacturing'
          and nullif(trim(coalesce(item_nature, '')), '') is not null
          and quantity > 0
      ) into v_has_nature_mfg;

      if v_has_nature_mfg then
        select grp.nat, grp.grd, grp.pkg_qty, grp.mfg_qty
          into v_bad_nature, v_bad_grade, v_bad_pkg, v_bad_mfg
        from (
          select
            coalesce(nullif(trim(coalesce(item_nature, '')), ''), '') as nat,
            coalesce(nullif(trim(coalesce(grade, '')), ''), '') as grd,
            round(coalesce(sum(case when stage = 'manufacturing' then quantity else 0 end), 0)::numeric, 2) as mfg_qty,
            round(coalesce(sum(case when stage = 'packaging' then quantity else 0 end), 0)::numeric, 2) as pkg_qty
          from public.stage_movements
          where batch_id = v_check_batch_id and stage in ('manufacturing', 'packaging')
          group by 1, 2
        ) grp
        where grp.pkg_qty > grp.mfg_qty
        limit 1;

        if found then
          raise exception 'الكمية المعبأة لـ(% · %) في الباتش % (%) تتجاوز المصنّع لها (%) — عدّل مرحلة التصنيع أو التعبئة أولاً.',
            coalesce(nullif(v_bad_nature, ''), 'بدون طبيعة'),
            coalesce(nullif(v_bad_grade, ''), 'بدون درجة'),
            v_check_batch_code,
            v_bad_pkg,
            v_bad_mfg;
        end if;
      else
        select exists (
          select 1 from public.stage_movements
          where batch_id = v_check_batch_id
            and stage = 'manufacturing'
            and nullif(trim(coalesce(grade, '')), '') is not null
            and quantity > 0
        ) into v_has_grade_mfg;

        if v_has_grade_mfg then
          select grp.grd, grp.pkg_qty, grp.mfg_qty
            into v_bad_grade, v_bad_pkg, v_bad_mfg
          from (
            select
              coalesce(nullif(trim(coalesce(grade, '')), ''), '') as grd,
              round(coalesce(sum(case when stage = 'manufacturing' then quantity else 0 end), 0)::numeric, 2) as mfg_qty,
              round(coalesce(sum(case when stage = 'packaging' then quantity else 0 end), 0)::numeric, 2) as pkg_qty
            from public.stage_movements
            where batch_id = v_check_batch_id and stage in ('manufacturing', 'packaging')
            group by 1
          ) grp
          where grp.pkg_qty > grp.mfg_qty
          limit 1;

          if found then
            raise exception 'الكمية المعبأة للدرجة (%) في الباتش % (%) تتجاوز المصنّع لها (%) — عدّل مرحلة التصنيع أو التعبئة أولاً.',
              coalesce(nullif(v_bad_grade, ''), 'بدون درجة'),
              v_check_batch_code,
              v_bad_pkg,
              v_bad_mfg;
          end if;
        end if;
      end if;
    end loop;
  end if;

  if v_ops_changed then
    update public.batches
    set received_qty = v_src_new_rec,
        manufactured_qty = v_src_new_mfg,
        packaged_qty = v_src_new_pkg,
        warehouse_location = case when not v_is_moving and v_mv.stage = 'receiving' and v_clean_loc is not null then v_clean_loc else warehouse_location end,
        status = v_src_next_status,
        doc_version = coalesce(doc_version, 1) + 1,
        updated_at = now()
    where id = v_source.id;

    if v_is_moving then
      update public.batches
      set received_qty = v_tgt_new_rec,
          manufactured_qty = v_tgt_new_mfg,
          packaged_qty = v_tgt_new_pkg,
          warehouse_location = case when v_mv.stage = 'receiving' and v_clean_loc is not null then v_clean_loc else warehouse_location end,
          status = v_tgt_next_status,
          doc_version = coalesce(doc_version, 1) + 1,
          updated_at = now()
      where id = v_target.id;
    end if;

    if v_mv.stage = 'packaging' then
      if v_old_wo is not null and v_clean_wo is not null and v_old_wo <> v_clean_wo then
        select * into v_wo from public.work_orders where upper(order_code) = v_old_wo for update;
        if found then
          v_next_fulfilled := greatest(0, round((v_wo.fulfilled_qty - v_old_qty)::numeric, 2));
          update public.work_orders
          set fulfilled_qty = v_next_fulfilled,
              status = case when v_next_fulfilled >= target_qty then 'completed' when v_next_fulfilled > 0 then 'in_progress' else 'open' end
          where id = v_wo.id;
        end if;

        select * into v_wo from public.work_orders where upper(order_code) = v_clean_wo for update;
        if found then
          v_next_fulfilled := round((v_wo.fulfilled_qty + v_new_qty)::numeric, 2);
          update public.work_orders
          set fulfilled_qty = v_next_fulfilled,
              status = case when v_next_fulfilled >= target_qty then 'completed' else 'in_progress' end
          where id = v_wo.id;
        else
          insert into public.work_orders (
            order_code, item_id, target_qty, fulfilled_qty, customer_or_line, due_date, status
          ) values (
            v_clean_wo,
            v_target.item_id,
            v_new_qty,
            v_new_qty,
            coalesce(v_clean_line, 'خط الإنتاج'),
            current_date,
            'in_progress'
          );
        end if;
      elsif v_old_wo is not null and v_delta <> 0 then
        select * into v_wo from public.work_orders where upper(order_code) = v_old_wo for update;
        if found then
          v_next_fulfilled := greatest(0, round((v_wo.fulfilled_qty + v_delta)::numeric, 2));
          update public.work_orders
          set fulfilled_qty = v_next_fulfilled,
              status = case when v_next_fulfilled >= target_qty then 'completed' when v_next_fulfilled > 0 then 'in_progress' else 'open' end
          where id = v_wo.id;
        end if;
      end if;
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_ref, details)
  values (
    v_uid,
    case when v_is_moving then 'نقل وتعديل عملية بين باتشين' else 'تعديل عملية مسجلة' end,
    'movement',
    case when v_is_moving then format('%s ← %s', v_source.batch_code, v_target.batch_code) else v_source.batch_code end,
    format('%s (%s): الكمية %s → %s · الطبيعة: %s · الدرجة: %s · الموقع: %s%s',
      case when v_is_moving then format('نقل الباتش: %s ← %s', v_source.batch_code, v_target.batch_code) else 'تعديل' end,
      v_mv.stage,
      v_old_qty,
      v_new_qty,
      coalesce(v_clean_nature, '—'),
      coalesce(v_clean_grade, '—'),
      coalesce(v_clean_loc, case when v_is_moving then v_target.warehouse_location else v_mv.location end, '—'),
      case when v_date_changed then format(' · التاريخ: %s → %s', to_char(v_mv.created_at, 'YYYY-MM-DD'), to_char(p_operation_at, 'YYYY-MM-DD')) else '' end
    )
  );

  return jsonb_build_object(
    'movement_id', p_movement_id,
    'batch_id', v_target.id,
    'source_batch_id', v_source.id,
    'moved', v_is_moving
  );
end;
$$;

grant execute on function public.update_stage_movement_tx(uuid, numeric, text, text, text, text, text, text, text, text, timestamptz, uuid) to authenticated;
