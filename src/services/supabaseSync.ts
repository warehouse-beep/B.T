import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_META } from '../data/seed';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import type {
  AppDatabaseState,
  AppUser,
  AuditLogEntry,
  AuditRoomRecord,
  BatchRecord,
  BatchStatus,
  IssueSeverity,
  IssueStatus,
  ItemCatalog,
  MovementType,
  PermissionKey,
  PesticideEntry,
  PublicAuditBatch,
  PublicAuditMovement,
  PublicAuditReportData,
  StageMovement,
  StopShipOrder,
  UserRole,
  WorkflowIssue,
  WorkOrder,
  WorkOrderStatus,
} from '../types/domain';
import {
  computeMergedQualitySpecs,
  DEFAULT_ROUTING,
  isAuditRoomExpired,
  resolveOperationTimestamp,
  sanitizeAuditCode,
  sanitizePesticides,
  type BatchQualitySpecsUpdate,
  type UpdateMovementInput,
} from './dataService';

interface ProfileRow {
  id: string;
  full_name: string;
  email?: string | null;
  employee_code: string;
  department: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

interface RolePermissionRow {
  role: UserRole;
  permission_key: PermissionKey;
}

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: ItemCatalog['unit'];
  shelf_life_days: number;
  min_alert_qty: number | string;
  unit_cost?: number | string | null;
  created_at: string;
}

interface BatchRow {
  id: string;
  batch_code: string;
  item_id: string;
  supplier: string;
  warehouse_location: string;
  received_qty: number | string;
  manufactured_qty: number | string;
  packaged_qty: number | string;
  remaining_qty: number | string;
  max_capacity_qty?: number | string | null;
  brix?: number | string | null;
  pesticides_tested?: boolean | null;
  pesticides?: PesticideEntry[] | null;
  status: BatchStatus;
  hold_reason: string | null;
  routing?: string | null;
  routing_note?: string | null;
  routing_updated_at?: string | null;
  routing_updated_by_name?: string | null;
  parent_batch_ids?: string[] | null;
  source_type?: 'received' | 'split' | 'merged' | null;
  allocated_qty?: number | string | null;
  allocation_order_code?: string | null;
  stop_ship_active?: boolean | null;
  stop_ship_reason?: string | null;
  stop_ship_at?: string | null;
  stop_ship_by_name?: string | null;
  doc_version?: number | null;
  production_date: string;
  expiry_date: string;
  created_at: string;
  updated_at: string;
}

interface StopShipRow {
  id: string;
  root_batch_id: string | null;
  root_batch_code: string;
  affected_batch_ids: string[] | null;
  affected_batch_codes: string[] | null;
  reason: string;
  value_at_risk: number | string;
  triggered_by_name: string;
  triggered_at: string;
  status: 'active' | 'resolved';
  resolved_at: string | null;
  resolved_by_name: string | null;
  resolution_note: string | null;
}

interface AuditRoomRow {
  id: string;
  title: string;
  inspector_name: string;
  access_code: string;
  routing_filter: string | null;
  batch_codes: string[] | null;
  expires_at: string;
  is_active: boolean;
  created_by_name: string;
  created_at: string;
}

interface WorkOrderRow {
  id: string;
  order_code: string;
  item_id: string;
  target_qty: number | string;
  fulfilled_qty: number | string;
  customer_or_line: string;
  due_date: string;
  status: WorkOrderStatus;
  created_at: string;
}

interface MovementRow {
  id: string;
  batch_id: string;
  item_id: string;
  stage: MovementType;
  quantity: number | string;
  item_nature?: string | null;
  grade?: string | null;
  location?: string | null;
  work_order_code: string | null;
  line_name: string | null;
  shift: StageMovement['shift'] | null;
  reference_no: string | null;
  notes: string | null;
  performed_by: string;
  created_at: string;
}

interface IssueRow {
  id: string;
  batch_id: string | null;
  work_order_code: string | null;
  title: string;
  description: string;
  severity: IssueSeverity;
  status: IssueStatus;
  reported_by: string | null;
  resolved_by: string | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface AuditRow {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: AuditLogEntry['entityType'];
  entity_ref: string;
  details: string;
  created_at: string;
}

function toNum(value: number | string | null | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function isMissingRpcError(message?: string | null, code?: string | null): boolean {
  const m = (message || '').toLowerCase();
  const c = (code || '').toUpperCase();
  return (
    c === 'PGRST202' ||
    c === '42883' ||
    m.includes('could not find the function') ||
    (m.includes('function') && m.includes('does not exist'))
  );
}

function mapSupabaseErrorAr(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  if (m.includes('email rate limit') || m.includes('rate limit') || m.includes('too many requests')) {
    return 'تم تجاوز حد إرسال رسائل البريد المؤقت من Supabase. أوقف خيار تأكيد البريد الإلكتروني (Confirm email) من لوحة Supabase ثم أعد المحاولة، أو أضف الحساب مباشرة من قسم المستخدمين مع تفعيل Auto Confirm.';
  }
  if (m.includes('email not confirmed')) return 'يرجى تأكيد البريد الإلكتروني أولاً من لوحة Supabase أو تفعيل Auto Confirm للمستخدم.';
  if (m.includes('user already registered') || m.includes('already exists')) return 'هذا البريد الإلكتروني مسجل مسبقاً.';
  if (m.includes('duplicate key')) return 'هذا الرمز أو السجل مسجل مسبقاً.';
  if (m.includes('row-level security') || m.includes('permission denied')) {
    return 'لا تملك صلاحية تنفيذ هذه العملية على قاعدة البيانات.';
  }
  if (m.includes('password')) return 'كلمة المرور يجب أن تتكون من 6 أحرف أو أرقام على الأقل.';
  return message;
}

function createIsolatedAuthClient(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!isSupabaseConfigured || !url || !key) return null;
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function requireClient(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('لم يتم ضبط إعدادات الاتصال بقاعدة البيانات المشتركة.');
  }
  return client;
}

export async function signInSupabase(
  email: string,
  password: string
): Promise<{ userId?: string; error?: string }> {
  try {
    const client = requireClient();
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error || !data.user) {
      return { error: mapSupabaseErrorAr(error?.message || 'تعذر تسجيل الدخول.') };
    }
    return { userId: data.user.id };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.') };
  }
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

export async function checkNeedsAdminSetupSupabase(): Promise<boolean | null> {
  try {
    const client = getSupabaseClient();
    if (!client) return null;
    const { data, error } = await client.rpc('needs_admin_setup');
    if (error || typeof data !== 'boolean') return null;
    return data;
  } catch {
    return null;
  }
}

export async function bootstrapAdminSupabase(input: {
  name: string;
  email: string;
  employeeCode: string;
  password: string;
}): Promise<{ userId?: string; error?: string; alreadyInitialized?: boolean }> {
  try {
    const client = requireClient();
    const cleanEmail = input.email.trim().toLowerCase();

    let userId: string | undefined;

    // 1. Try signing in FIRST so existing Supabase Auth users never trigger confirmation emails / rate limits
    const existingLogin = await client.auth.signInWithPassword({
      email: cleanEmail,
      password: input.password,
    });

    if (existingLogin.data.user && !existingLogin.error) {
      userId = existingLogin.data.user.id;
    } else {
      // 2. Otherwise register a new Supabase Auth user
      const signUpRes = await client.auth.signUp({
        email: cleanEmail,
        password: input.password,
        options: {
          data: {
            full_name: input.name.trim(),
            employee_code: input.employeeCode.trim().toUpperCase(),
          },
        },
      });

      if (signUpRes.error) {
        return { error: mapSupabaseErrorAr(signUpRes.error.message) };
      }

      userId = signUpRes.data.user?.id;
      if (!signUpRes.data.session) {
        return {
          error:
            'تم إنشاء الحساب، يرجى تأكيد البريد الإلكتروني أو إيقاف خيار Confirm email من إعدادات Supabase → Authentication → Sign In / Providers ثم تسجيل الدخول.',
        };
      }
    }

    if (!userId) {
      return { error: 'تعذر إتمام إنشاء حساب مدير النظام.' };
    }

    const { error: profileErr } = await client.from('profiles').insert({
      id: userId,
      full_name: input.name.trim(),
      email: cleanEmail,
      employee_code: input.employeeCode.trim().toUpperCase(),
      department: ROLE_META.system_admin.department,
      role: 'system_admin',
      is_active: true,
    });

    if (profileErr && !profileErr.message.toLowerCase().includes('duplicate key')) {
      const lowerMsg = profileErr.message.toLowerCase();
      if (lowerMsg.includes('row-level security')) {
        await client.auth.signOut();
        return {
          error: 'تم إعداد حساب مدير النظام مسبقاً. يرجى تسجيل الدخول بالبريد الإلكتروني وكلمة المرور.',
          alreadyInitialized: true,
        };
      }
      return { error: mapSupabaseErrorAr(profileErr.message) };
    }

    return { userId };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر إعداد الحساب.') };
  }
}

export async function ensureOwnProfileCount(): Promise<number | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { count, error } = await client
    .from('profiles')
    .select('id', { count: 'exact', head: true });
  if (error) return null;
  return count ?? 0;
}

export async function fetchSupabaseDatabaseState(): Promise<{
  state?: AppDatabaseState;
  error?: string;
}> {
  try {
    const client = requireClient();
    await client.rpc('purge_expired_audit_rooms').then(undefined, () => undefined);
    const [
      profilesRes,
      permsRes,
      itemsRes,
      batchesRes,
      workOrdersRes,
      movementsRes,
      issuesRes,
      auditRes,
      stopShipRes,
      auditRoomsRes,
    ] = await Promise.all([
      client.from('profiles').select('*').order('created_at', { ascending: true }),
      client.from('role_permissions').select('*'),
      client.from('items').select('*').order('created_at', { ascending: false }),
      client.from('batches').select('*').order('created_at', { ascending: false }),
      client.from('work_orders').select('*').order('created_at', { ascending: false }),
      client.from('stage_movements').select('*').order('created_at', { ascending: false }).limit(500),
      client.from('workflow_issues').select('*').order('created_at', { ascending: false }).limit(300),
      client.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(300),
      client.from('stop_ship_orders').select('*').order('triggered_at', { ascending: false }).limit(100),
      client.from('audit_rooms').select('*').order('created_at', { ascending: false }).limit(100),
    ]);

    const firstErr =
      profilesRes.error ||
      permsRes.error ||
      itemsRes.error ||
      batchesRes.error ||
      workOrdersRes.error ||
      movementsRes.error ||
      issuesRes.error;

    if (firstErr) {
      return { error: mapSupabaseErrorAr(firstErr.message) };
    }

    const profileRows = (profilesRes.data || []) as ProfileRow[];
    const userById = new Map<string, AppUser>();
    const users: AppUser[] = profileRows.map((p) => {
      const mapped: AppUser = {
        id: p.id,
        name: p.full_name,
        email: p.email || p.employee_code,
        employeeCode: p.employee_code,
        role: p.role,
        active: p.is_active,
        department: p.department || ROLE_META[p.role]?.department || '',
        passwordHash: '', // Never store passwords client-side in Supabase mode
        lastLoginAt: p.created_at,
        createdAt: p.created_at,
      };
      userById.set(mapped.id, mapped);
      return mapped;
    });

    const rolePermissions: Record<UserRole, PermissionKey[]> = {
      receiving_engineer: [...DEFAULT_ROLE_PERMISSIONS.receiving_engineer],
      manufacturing_engineer: [...DEFAULT_ROLE_PERMISSIONS.manufacturing_engineer],
      packaging_engineer: [...DEFAULT_ROLE_PERMISSIONS.packaging_engineer],
      general_supervisor: [...DEFAULT_ROLE_PERMISSIONS.general_supervisor],
      viewer: [...DEFAULT_ROLE_PERMISSIONS.viewer],
      system_admin: [...DEFAULT_ROLE_PERMISSIONS.system_admin],
    };

    const permRows = (permsRes.data || []) as RolePermissionRow[];
    if (permRows.length > 0) {
      const grouped = new Map<UserRole, PermissionKey[]>();
      for (const r of permRows) {
        const list = grouped.get(r.role) || [];
        list.push(r.permission_key);
        grouped.set(r.role, list);
      }
      for (const [role, list] of grouped.entries()) {
        if (role !== 'system_admin') {
          rolePermissions[role] = list;
        }
      }
    }

    const itemRows = (itemsRes.data || []) as ItemRow[];
    const itemById = new Map<string, ItemCatalog>();
    const items: ItemCatalog[] = itemRows.map((it) => {
      const mapped: ItemCatalog = {
        id: it.id,
        sku: it.sku,
        name: it.name,
        category: it.category,
        unit: it.unit,
        shelfLifeDays: it.shelf_life_days,
        minAlertQty: toNum(it.min_alert_qty),
        unitCost: it.unit_cost !== undefined && it.unit_cost !== null ? toNum(it.unit_cost) : undefined,
        createdAt: it.created_at,
      };
      itemById.set(mapped.id, mapped);
      return mapped;
    });

    const batchRows = (batchesRes.data || []) as BatchRow[];
    const batchById = new Map<string, BatchRecord>();
    const batches: BatchRecord[] = batchRows.map((b) => {
      const mapped: BatchRecord = {
        id: b.id,
        batchCode: b.batch_code,
        itemId: b.item_id,
        supplier: b.supplier,
        warehouseLocation: b.warehouse_location,
        receivedQty: toNum(b.received_qty),
        manufacturedQty: toNum(b.manufactured_qty),
        packagedQty: toNum(b.packaged_qty),
        remainingQty: toNum(b.remaining_qty),
        maxCapacityQty:
          b.max_capacity_qty !== undefined && b.max_capacity_qty !== null
            ? toNum(b.max_capacity_qty)
            : undefined,
        brix: b.brix !== undefined && b.brix !== null ? toNum(b.brix) : undefined,
        pesticidesTested: Boolean(b.pesticides_tested) || (Array.isArray(b.pesticides) && b.pesticides.length > 0),
        pesticides: Array.isArray(b.pesticides) ? sanitizePesticides(b.pesticides) : [],
        status: b.status,
        holdReason: b.hold_reason || undefined,
        routing: (b.routing || DEFAULT_ROUTING).trim() || DEFAULT_ROUTING,
        routingNote: b.routing_note || undefined,
        routingUpdatedAt: b.routing_updated_at || undefined,
        routingUpdatedByName: b.routing_updated_by_name || undefined,
        parentBatchIds: Array.isArray(b.parent_batch_ids) && b.parent_batch_ids.length > 0 ? b.parent_batch_ids : undefined,
        sourceType: b.source_type || undefined,
        allocatedQty: b.allocated_qty !== undefined && b.allocated_qty !== null ? toNum(b.allocated_qty) : undefined,
        allocationOrderCode: b.allocation_order_code || undefined,
        stopShipActive: Boolean(b.stop_ship_active),
        stopShipReason: b.stop_ship_reason || undefined,
        stopShipAt: b.stop_ship_at || undefined,
        stopShipByName: b.stop_ship_by_name || undefined,
        docVersion: b.doc_version ?? 1,
        productionDate: b.production_date,
        expiryDate: b.expiry_date,
        createdAt: b.created_at,
        updatedAt: b.updated_at,
      };
      batchById.set(mapped.id, mapped);
      return mapped;
    });

    const workOrders: WorkOrder[] = ((workOrdersRes.data || []) as WorkOrderRow[]).map((wo) => ({
      id: wo.id,
      orderCode: wo.order_code,
      itemId: wo.item_id,
      targetQty: toNum(wo.target_qty),
      fulfilledQty: toNum(wo.fulfilled_qty),
      customerOrLine: wo.customer_or_line,
      dueDate: wo.due_date,
      status: wo.status,
      createdAt: wo.created_at,
    }));

    const movements: StageMovement[] = ((movementsRes.data || []) as MovementRow[]).map((mv) => {
      const batch = batchById.get(mv.batch_id);
      const item = itemById.get(mv.item_id);
      const actor = userById.get(mv.performed_by);
      return {
        id: mv.id,
        batchId: mv.batch_id,
        batchCode: batch?.batchCode || '—',
        itemId: mv.item_id,
        stage: mv.stage,
        quantity: toNum(mv.quantity),
        unit: item?.unit || '',
        itemNature: mv.item_nature || undefined,
        grade: mv.grade || undefined,
        location: mv.location || batch?.warehouseLocation || undefined,
        workOrderCode: mv.work_order_code || undefined,
        lineName: mv.line_name || undefined,
        shift: mv.shift || undefined,
        referenceNo: mv.reference_no || undefined,
        notes: mv.notes || undefined,
        performedById: mv.performed_by,
        performedByName: actor?.name || 'مستخدم',
        performedByRole: actor?.role || 'viewer',
        createdAt: mv.created_at,
      };
    });

    const issues: WorkflowIssue[] = ((issuesRes.data || []) as IssueRow[]).map((iss) => {
      const batch = iss.batch_id ? batchById.get(iss.batch_id) : undefined;
      const reporter = iss.reported_by ? userById.get(iss.reported_by) : undefined;
      const resolver = iss.resolved_by ? userById.get(iss.resolved_by) : undefined;
      return {
        id: iss.id,
        batchId: iss.batch_id || undefined,
        batchCode: batch?.batchCode || undefined,
        workOrderCode: iss.work_order_code || undefined,
        title: iss.title,
        description: iss.description,
        severity: iss.severity,
        status: iss.status,
        reportedByName: reporter?.name || 'النظام',
        reportedByRole: reporter?.role || 'general_supervisor',
        resolvedByName: resolver?.name || undefined,
        resolutionNote: iss.resolution_note || undefined,
        createdAt: iss.created_at,
        resolvedAt: iss.resolved_at || undefined,
      };
    });

    // Audit logs may be restricted by RLS for non-admin/non-supervisor roles
    const auditLogs: AuditLogEntry[] = auditRes.error
      ? []
      : ((auditRes.data || []) as AuditRow[]).map((a) => {
          const actor = a.actor_id ? userById.get(a.actor_id) : undefined;
          return {
            id: a.id,
            actorId: a.actor_id || '',
            actorName: actor?.name || 'النظام',
            actorRole: actor?.role || 'system_admin',
            action: a.action,
            entityType: a.entity_type,
            entityRef: a.entity_ref,
            details: a.details,
            createdAt: a.created_at,
          };
        });

    const stopShipOrders: StopShipOrder[] = stopShipRes.error
      ? []
      : ((stopShipRes.data || []) as StopShipRow[]).map((ss) => ({
          id: ss.id,
          rootBatchId: ss.root_batch_id || '',
          rootBatchCode: ss.root_batch_code,
          affectedBatchIds: ss.affected_batch_ids || [],
          affectedBatchCodes: ss.affected_batch_codes || [],
          reason: ss.reason,
          valueAtRisk: toNum(ss.value_at_risk),
          triggeredByName: ss.triggered_by_name,
          triggeredAt: ss.triggered_at,
          status: ss.status,
          resolvedAt: ss.resolved_at || undefined,
          resolvedByName: ss.resolved_by_name || undefined,
          resolutionNote: ss.resolution_note || undefined,
        }));

    const mappedRooms: AuditRoomRecord[] = auditRoomsRes.error
      ? []
      : ((auditRoomsRes.data || []) as AuditRoomRow[]).map((rm) => ({
          id: rm.id,
          title: rm.title,
          inspectorName: rm.inspector_name,
          accessCode: rm.access_code,
          routingFilter: rm.routing_filter || undefined,
          batchCodes: rm.batch_codes || [],
          expiresAt: rm.expires_at,
          active: rm.is_active,
          createdByName: rm.created_by_name,
          createdAt: rm.created_at,
        }));

    const expiredRoomIds = mappedRooms.filter((r) => isAuditRoomExpired(r)).map((r) => r.id);
    if (expiredRoomIds.length > 0) {
      void client.from('audit_rooms').delete().in('id', expiredRoomIds).then(undefined, () => undefined);
    }
    const auditRooms = mappedRooms.filter((r) => !isAuditRoomExpired(r));

    return {
      state: {
        version: 2,
        items,
        batches,
        movements,
        workOrders,
        issues,
        auditLogs,
        users,
        rolePermissions,
        stopShipOrders,
        auditRooms,
      },
    };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحميل البيانات.') };
  }
}

export function subscribeToSupabaseChanges(onChange: () => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => undefined;

  let timer: number | undefined;
  const trigger = () => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => onChange(), 280);
  };

  const channel = client
    .channel('tracking-system-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'batches' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'work_orders' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stage_movements' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'workflow_issues' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'role_permissions' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stop_ship_orders' }, trigger)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'audit_rooms' }, trigger)
    .subscribe();

  return () => {
    if (timer) window.clearTimeout(timer);
    void client.removeChannel(channel);
  };
}

async function writeAuditSupabase(
  actorId: string,
  action: string,
  entityType: AuditLogEntry['entityType'],
  entityRef: string,
  details: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.from('audit_logs').insert({
    actor_id: actorId,
    action,
    entity_type: entityType,
    entity_ref: entityRef,
    details,
  });
}

export async function dbCreateItem(
  actor: AppUser,
  item: Omit<ItemCatalog, 'id' | 'createdAt'>
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const { error } = await client.from('items').insert({
      sku: item.sku.trim().toUpperCase(),
      name: item.name.trim(),
      category: item.category.trim(),
      unit: item.unit,
      shelf_life_days: item.shelfLifeDays,
      min_alert_qty: item.minAlertQty,
      unit_cost: item.unitCost ?? 0,
    });
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(actor.id, 'إضافة صنف جديد', 'item', item.sku.trim().toUpperCase(), item.name.trim());
    return { message: `تم إضافة الصنف ${item.name} بكود ${item.sku.trim().toUpperCase()} وحفظه في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر إضافة الصنف.') };
  }
}

export async function dbRecordReceiving(
  actor: AppUser,
  input: {
    batchCode: string;
    itemId: string;
    supplier: string;
    warehouseLocation: string;
    quantity: number;
    maxCapacityQty?: number;
    grade?: string;
    productionDate: string;
    expiryDate: string;
    shift?: 'صباحية' | 'مسائية' | 'ليلية';
    referenceNo?: string;
    operationDate?: string;
    notes?: string;
  }
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const code = input.batchCode.trim().toUpperCase();
    const cleanGrade = input.grade?.trim() || null;
    const opDate = resolveOperationTimestamp(input.operationDate);
    if (opDate.error) return { error: opDate.error };

    // Try atomic SQL transaction RPC first
    const { error: rpcErr } = await client.rpc('record_receiving_tx', {
      p_batch_code: code,
      p_item_id: input.itemId,
      p_supplier: input.supplier.trim(),
      p_warehouse_location: input.warehouseLocation.trim(),
      p_quantity: input.quantity,
      p_production_date: input.productionDate,
      p_expiry_date: input.expiryDate,
      p_shift: input.shift || null,
      p_reference_no: input.referenceNo?.trim() || null,
      p_notes: input.notes?.trim() || null,
      p_max_capacity_qty: input.maxCapacityQty ?? null,
      p_grade: cleanGrade,
      p_operation_at: opDate.isChangedOrCustom ? opDate.iso : null,
    });

    if (!rpcErr) {
      return { message: `تم تسجيل استلام الباتش ${code} وحفظه في السحابة.` };
    }
    if (!isMissingRpcError(rpcErr.message, rpcErr.code)) {
      return { error: mapSupabaseErrorAr(rpcErr.message) };
    }

    // Fallback when SQL RPC function has not been deployed yet (with rollback safety)
    const { data: existingBatch } = await client
      .from('batches')
      .select('id, item_id, received_qty, warehouse_location')
      .ilike('batch_code', code)
      .maybeSingle();

    let batchId: string;
    let createdNewBatch = false;
    let prevReceivedQty = 0;
    let prevLocation = '';

    if (existingBatch) {
      if (existingBatch.item_id !== input.itemId) {
        return { error: 'رقم الباتش مستخدم بالفعل لصنف آخر.' };
      }
      batchId = existingBatch.id as string;
      prevReceivedQty = toNum(existingBatch.received_qty);
      prevLocation = String(existingBatch.warehouse_location || '');
      const updatePayload: Record<string, unknown> = {
        received_qty: Number((prevReceivedQty + input.quantity).toFixed(2)),
        warehouse_location: input.warehouseLocation.trim() || prevLocation,
        updated_at: new Date().toISOString(),
      };
      if (input.maxCapacityQty !== undefined) {
        updatePayload.max_capacity_qty = Number(input.maxCapacityQty.toFixed(2));
      }
      const { error: updErr } = await client
        .from('batches')
        .update(updatePayload)
        .eq('id', batchId);
      if (updErr) return { error: mapSupabaseErrorAr(updErr.message) };
    } else {
      const insertPayload: Record<string, unknown> = {
        batch_code: code,
        item_id: input.itemId,
        supplier: input.supplier.trim() || 'مورد معتمد',
        warehouse_location: input.warehouseLocation.trim() || 'منطقة الاستلام الرئيسية',
        received_qty: input.quantity,
        manufactured_qty: 0,
        packaged_qty: 0,
        status: 'received',
        routing: DEFAULT_ROUTING,
        production_date: input.productionDate,
        expiry_date: input.expiryDate,
      };
      if (input.maxCapacityQty !== undefined) {
        insertPayload.max_capacity_qty = Number(input.maxCapacityQty.toFixed(2));
      }
      const { data: batchData, error: batchErr } = await client
        .from('batches')
        .insert(insertPayload)
        .select('id')
        .single();

      if (batchErr || !batchData) {
        return { error: mapSupabaseErrorAr(batchErr?.message || 'تعذر تسجيل الباتش.') };
      }
      batchId = batchData.id as string;
      createdNewBatch = true;
    }

    const resolvedRecLoc = input.warehouseLocation.trim() || prevLocation || 'منطقة الاستلام الرئيسية';
    const mvRecPayload: Record<string, unknown> = {
      batch_id: batchId,
      item_id: input.itemId,
      stage: 'receiving',
      quantity: input.quantity,
      location: resolvedRecLoc,
      shift: input.shift || null,
      reference_no: input.referenceNo?.trim() || null,
      notes: input.notes?.trim() || null,
      performed_by: actor.id,
    };
    if (cleanGrade) mvRecPayload.grade = cleanGrade;
    if (opDate.isChangedOrCustom) mvRecPayload.created_at = opDate.iso;
    const { error: mvErr } = await client.from('stage_movements').insert(mvRecPayload);

    if (mvErr) {
      if (createdNewBatch) {
        await client.from('batches').delete().eq('id', batchId);
      } else {
        await client
          .from('batches')
          .update({ received_qty: prevReceivedQty, warehouse_location: prevLocation })
          .eq('id', batchId);
      }
      return { error: mapSupabaseErrorAr(mvErr.message) };
    }

    await writeAuditSupabase(
      actor.id,
      createdNewBatch ? 'تسجيل استلام باتش' : 'إضافة كمية مستلمة لباتش قائم',
      'batch',
      code,
      `استلام كمية ${input.quantity} من ${input.supplier.trim() || 'مورد معتمد'}`
    );
    return { message: `تم تسجيل استلام الباتش ${code} وحفظه في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تسجيل الاستلام.') };
  }
}

export async function dbRecordManufacturing(
  actor: AppUser,
  batch: BatchRecord,
  input: {
    quantity: number;
    itemNature?: string;
    grade?: string;
    location?: string;
    lineName: string;
    shift: 'صباحية' | 'مسائية' | 'ليلية';
    operationDate?: string;
    notes?: string;
  }
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const resolvedLocation = input.location?.trim() || batch.warehouseLocation || 'الموقع الرئيسي';
    const cleanNature = input.itemNature?.trim() || null;
    const cleanGrade = input.grade?.trim() || null;
    const opDate = resolveOperationTimestamp(input.operationDate);
    if (opDate.error) return { error: opDate.error };

    const { error: rpcErr } = await client.rpc('record_manufacturing_tx', {
      p_batch_id: batch.id,
      p_quantity: input.quantity,
      p_line_name: input.lineName.trim(),
      p_shift: input.shift,
      p_notes: input.notes?.trim() || null,
      p_location: resolvedLocation,
      p_grade: cleanGrade,
      p_item_nature: cleanNature,
      p_operation_at: opDate.isChangedOrCustom ? opDate.iso : null,
    });

    if (!rpcErr) {
      return { message: `تم تحديث كمية التصنيع للباتش ${batch.batchCode} وحفظها في السحابة.` };
    }
    if (!isMissingRpcError(rpcErr.message, rpcErr.code)) {
      return { error: mapSupabaseErrorAr(rpcErr.message) };
    }

    // Fallback with rollback safety
    const newMfgQty = Number((batch.manufacturedQty + input.quantity).toFixed(2));
    const nextStatus: BatchStatus =
      batch.packagedQty >= newMfgQty && newMfgQty > 0
        ? 'completed'
        : batch.packagedQty > 0
        ? 'packaging'
        : 'manufacturing';

    const { error: batchErr } = await client
      .from('batches')
      .update({
        manufactured_qty: newMfgQty,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', batch.id);
    if (batchErr) return { error: mapSupabaseErrorAr(batchErr.message) };

    const mvMfgPayload: Record<string, unknown> = {
      batch_id: batch.id,
      item_id: batch.itemId,
      stage: 'manufacturing',
      quantity: input.quantity,
      location: resolvedLocation,
      line_name: input.lineName.trim() || 'خط التصنيع الرئيسي',
      shift: input.shift,
      notes: input.notes?.trim() || null,
      performed_by: actor.id,
    };
    if (cleanNature) mvMfgPayload.item_nature = cleanNature;
    if (cleanGrade) mvMfgPayload.grade = cleanGrade;
    if (opDate.isChangedOrCustom) mvMfgPayload.created_at = opDate.iso;
    const { error: mvErr } = await client.from('stage_movements').insert(mvMfgPayload);
    if (mvErr) {
      await client
        .from('batches')
        .update({
          manufactured_qty: batch.manufacturedQty,
          status: batch.status,
          updated_at: batch.updatedAt,
        })
        .eq('id', batch.id);
      return { error: mapSupabaseErrorAr(mvErr.message) };
    }

    if (batch.receivedQty > 0 && (newMfgQty > batch.receivedQty * 1.02 || newMfgQty < batch.receivedQty * 0.85)) {
      await client.from('workflow_issues').insert({
        batch_id: batch.id,
        title: `فارق كمية في التصنيع للباتش ${batch.batchCode}`,
        description: `الكمية المستلمة ${batch.receivedQty} مقابل المصنّع التراكمي ${newMfgQty}.`,
        severity: newMfgQty > batch.receivedQty * 1.02 ? 'high' : 'medium',
        status: 'open',
        reported_by: actor.id,
      });
    }

    await writeAuditSupabase(
      actor.id,
      'تسجيل كمية تصنيع',
      'movement',
      batch.batchCode,
      `تصنيع ${input.quantity} على ${input.lineName.trim()} (${input.shift})`
    );
    return { message: `تم تحديث كمية التصنيع للباتش ${batch.batchCode} وحفظها في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تسجيل التصنيع.') };
  }
}

export async function dbRecordPackaging(
  actor: AppUser,
  batch: BatchRecord,
  workOrder: WorkOrder | undefined,
  input: {
    quantity: number;
    itemNature?: string;
    grade?: string;
    workOrderCode: string;
    location?: string;
    lineName?: string;
    shift?: 'صباحية' | 'مسائية' | 'ليلية';
    operationDate?: string;
    notes?: string;
  }
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const woCode = input.workOrderCode.trim().toUpperCase();
    const cleanLine = input.lineName?.trim() || 'خط التعبئة الرئيسي';
    const resolvedLocation = input.location?.trim() || batch.warehouseLocation || 'الموقع الرئيسي';
    const cleanNature = input.itemNature?.trim() || null;
    const cleanGrade = input.grade?.trim() || null;
    const opDate = resolveOperationTimestamp(input.operationDate);
    if (opDate.error) return { error: opDate.error };

    // 1. Try atomic PostgreSQL RPC transaction first
    const { error: rpcErr } = await client.rpc('record_packaging_tx', {
      p_batch_id: batch.id,
      p_work_order_code: woCode,
      p_quantity: input.quantity,
      p_line_name: cleanLine,
      p_shift: input.shift || null,
      p_notes: input.notes?.trim() || null,
      p_location: resolvedLocation,
      p_grade: cleanGrade,
      p_item_nature: cleanNature,
      p_operation_at: opDate.isChangedOrCustom ? opDate.iso : null,
    });

    if (!rpcErr) {
      return { message: `تم صرف ${input.quantity} من الباتش ${batch.batchCode} وربطه بأمر الشغل ${woCode} وحفظه في السحابة.` };
    }
    if (!isMissingRpcError(rpcErr.message, rpcErr.code)) {
      return { error: mapSupabaseErrorAr(rpcErr.message) };
    }

    // 2. Fallback flow with rollback protection + work order upsert + line/shift persistence
    const newPkgQty = Number((batch.packagedQty + input.quantity).toFixed(2));
    const maxAllowed = batch.manufacturedQty > 0 ? batch.manufacturedQty : batch.receivedQty;
    const nextStatus: BatchStatus = newPkgQty >= maxAllowed ? 'completed' : 'packaging';

    const { error: batchErr } = await client
      .from('batches')
      .update({
        packaged_qty: newPkgQty,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', batch.id);
    if (batchErr) return { error: mapSupabaseErrorAr(batchErr.message) };

    const mvPkgPayload: Record<string, unknown> = {
      batch_id: batch.id,
      item_id: batch.itemId,
      stage: 'packaging',
      quantity: input.quantity,
      location: resolvedLocation,
      work_order_code: woCode,
      line_name: cleanLine,
      shift: input.shift || null,
      notes: input.notes?.trim() || null,
      performed_by: actor.id,
    };
    if (cleanNature) mvPkgPayload.item_nature = cleanNature;
    if (cleanGrade) mvPkgPayload.grade = cleanGrade;
    if (opDate.isChangedOrCustom) mvPkgPayload.created_at = opDate.iso;
    const { data: mvInserted, error: mvErr } = await client
      .from('stage_movements')
      .insert(mvPkgPayload)
      .select('id')
      .single();

    if (mvErr || !mvInserted) {
      await client
        .from('batches')
        .update({
          packaged_qty: batch.packagedQty,
          status: batch.status,
          updated_at: batch.updatedAt,
        })
        .eq('id', batch.id);
      return { error: mapSupabaseErrorAr(mvErr?.message || 'تعذر حفظ حركة التعبئة في قاعدة البيانات.') };
    }

    // Ensure Work Order exists and is updated in Supabase
    let woErrMsg: string | undefined;
    if (workOrder) {
      const nextFulfilled = Number((workOrder.fulfilledQty + input.quantity).toFixed(2));
      const nextWoStatus: WorkOrderStatus =
        nextFulfilled >= workOrder.targetQty ? 'completed' : 'in_progress';
      const { error: woErr } = await client
        .from('work_orders')
        .update({ fulfilled_qty: nextFulfilled, status: nextWoStatus })
        .eq('id', workOrder.id);
      if (woErr) woErrMsg = woErr.message;
    } else {
      const { data: dbWo } = await client
        .from('work_orders')
        .select('id, target_qty, fulfilled_qty')
        .ilike('order_code', woCode)
        .maybeSingle();

      if (dbWo) {
        const nextFulfilled = Number((toNum(dbWo.fulfilled_qty) + input.quantity).toFixed(2));
        const nextWoStatus: WorkOrderStatus =
          nextFulfilled >= toNum(dbWo.target_qty) ? 'completed' : 'in_progress';
        const { error: woErr } = await client
          .from('work_orders')
          .update({ fulfilled_qty: nextFulfilled, status: nextWoStatus })
          .eq('id', dbWo.id);
        if (woErr) woErrMsg = woErr.message;
      } else {
        const { error: woErr } = await client.from('work_orders').insert({
          order_code: woCode,
          item_id: batch.itemId,
          target_qty: input.quantity,
          fulfilled_qty: input.quantity,
          customer_or_line: cleanLine,
          due_date: new Date().toISOString().slice(0, 10),
          status: 'in_progress',
        });
        if (woErr) woErrMsg = woErr.message;
      }
    }

    if (woErrMsg) {
      // Roll back movement & batch so state never diverges
      await client.from('stage_movements').delete().eq('id', mvInserted.id);
      await client
        .from('batches')
        .update({
          packaged_qty: batch.packagedQty,
          status: batch.status,
          updated_at: batch.updatedAt,
        })
        .eq('id', batch.id);
      return { error: mapSupabaseErrorAr(woErrMsg) };
    }

    await writeAuditSupabase(
      actor.id,
      'صرف باتش وربط بأمر شغل',
      'movement',
      `${batch.batchCode} / ${woCode}`,
      `صرف ${input.quantity} لأمر الشغل ${woCode} على ${cleanLine}`
    );
    return { message: `تم صرف ${input.quantity} من الباتش ${batch.batchCode} وربطه بأمر الشغل ${woCode} وحفظه في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تسجيل التعبئة.') };
  }
}

export async function dbUpdateBatchesRouting(
  actor: AppUser,
  batchIds: string[],
  batchCodes: string[],
  rawRouting: string,
  note?: string,
  specs?: BatchQualitySpecsUpdate
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const cleaned = rawRouting.trim() ? rawRouting.trim().toUpperCase() : DEFAULT_ROUTING;
    const now = new Date().toISOString();

    const updatePayload: Record<string, unknown> = {
      routing: cleaned,
      routing_note: note?.trim() || null,
      routing_updated_at: now,
      routing_updated_by_name: actor.name,
      updated_at: now,
    };

    const cleanPesticides = specs?.pesticides !== undefined ? sanitizePesticides(specs.pesticides) : undefined;
    if (specs?.brix !== undefined) {
      updatePayload.brix = specs.brix === null ? null : Number(specs.brix.toFixed(2));
    }
    if (cleanPesticides !== undefined) {
      updatePayload.pesticides = cleanPesticides;
      updatePayload.pesticides_tested = cleanPesticides.length > 0 ? true : Boolean(specs?.pesticidesTested);
    } else if (specs?.pesticidesTested !== undefined) {
      updatePayload.pesticides_tested = specs.pesticidesTested;
    }
    if (specs?.maxCapacityQty !== undefined) {
      updatePayload.max_capacity_qty = specs.maxCapacityQty === null ? null : Number(specs.maxCapacityQty.toFixed(2));
    }

    const { error } = await client
      .from('batches')
      .update(updatePayload)
      .in('id', batchIds);

    if (error) return { error: mapSupabaseErrorAr(error.message) };

    const extraParts: string[] = [];
    if (specs?.brix !== undefined && specs.brix !== null) extraParts.push(`Brix: ${specs.brix}%`);
    if (cleanPesticides !== undefined) extraParts.push(`المبيدات: ${cleanPesticides.length}`);
    if (specs?.maxCapacityQty !== undefined && specs.maxCapacityQty !== null) {
      extraParts.push(`الحد الأقصى: ${specs.maxCapacityQty}`);
    }
    const extraSuffix = extraParts.length > 0 ? ` [${extraParts.join(' · ')}]` : '';

    await writeAuditSupabase(
      actor.id,
      batchIds.length > 1 ? 'توجيه جماعي للباتشات' : 'تحديث توجيه ومواصفات باتش',
      'batch',
      batchCodes.join(', '),
      `تم تغيير التوجيه إلى ${cleaned}${extraSuffix}${note?.trim() ? ` — ${note.trim()}` : ''}`
    );
    return { message: `تم تحديث ${batchIds.length === 1 ? 'الباتش' : `${batchIds.length} باتش`} (${cleaned}) وحفظه في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحديث التوجيه.') };
  }
}

export async function dbToggleBatchHold(
  actor: AppUser,
  batch: BatchRecord,
  hold: boolean,
  reason: string
): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    const nextStatus: BatchStatus = hold
      ? 'on_hold'
      : batch.packagedQty >= batch.manufacturedQty && batch.manufacturedQty > 0
      ? 'completed'
      : batch.packagedQty > 0
      ? 'packaging'
      : batch.manufacturedQty > 0
      ? 'manufacturing'
      : 'received';

    const { error } = await client
      .from('batches')
      .update({
        status: nextStatus,
        hold_reason: hold ? reason : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', batch.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };

    await writeAuditSupabase(
      actor.id,
      hold ? 'إيقاف باتش للجودة' : 'تحرير باتش من الإيقاف',
      'batch',
      batch.batchCode,
      reason
    );
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحديث حالة الباتش.') };
  }
}

export async function dbCreateWorkOrder(
  actor: AppUser,
  wo: Omit<WorkOrder, 'id' | 'fulfilledQty' | 'status' | 'createdAt'>
): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    const code = wo.orderCode.trim().toUpperCase();
    const { error } = await client.from('work_orders').insert({
      order_code: code,
      item_id: wo.itemId,
      target_qty: wo.targetQty,
      fulfilled_qty: 0,
      customer_or_line: wo.customerOrLine.trim(),
      due_date: wo.dueDate,
      status: 'open',
    });
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(actor.id, 'إنشاء أمر شغل', 'work_order', code, wo.customerOrLine.trim());
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر إنشاء أمر الشغل.') };
  }
}

export async function dbCreateIssue(
  actor: AppUser,
  issue: Pick<WorkflowIssue, 'batchId' | 'batchCode' | 'title' | 'description' | 'severity'>
): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    const { error } = await client.from('workflow_issues').insert({
      batch_id: issue.batchId || null,
      title: issue.title.trim(),
      description: issue.description.trim(),
      severity: issue.severity,
      status: 'open',
      reported_by: actor.id,
    });
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(actor.id, 'تسجيل بلاغ تشغيلي', 'issue', issue.batchCode || 'عام', issue.title.trim());
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تسجيل البلاغ.') };
  }
}

export async function dbResolveIssue(
  actor: AppUser,
  issue: WorkflowIssue,
  note: string
): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    const { error } = await client
      .from('workflow_issues')
      .update({
        status: 'resolved',
        resolved_by: actor.id,
        resolution_note: note.trim(),
        resolved_at: new Date().toISOString(),
      })
      .eq('id', issue.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(actor.id, 'إغلاق ومعالجة بلاغ', 'issue', issue.batchCode || issue.title, note.trim());
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر إغلاق البلاغ.') };
  }
}

export async function dbCreateUser(
  actor: AppUser,
  input: {
    name: string;
    email: string;
    employeeCode: string;
    role: UserRole;
    department: string;
    password: string;
  }
): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    const isolated = createIsolatedAuthClient();
    if (!isolated) return { error: 'تعذر تجهيز عميل إنشاء الحسابات.' };

    const cleanEmail = input.email.trim().toLowerCase();
    const { data, error } = await isolated.auth.signUp({
      email: cleanEmail,
      password: input.password,
      options: {
        data: {
          full_name: input.name.trim(),
          employee_code: input.employeeCode.trim().toUpperCase(),
        },
      },
    });
    if (error || !data.user) {
      return { error: mapSupabaseErrorAr(error?.message || 'تعذر إنشاء حساب المستخدم.') };
    }

    const { error: profileErr } = await client.from('profiles').insert({
      id: data.user.id,
      full_name: input.name.trim(),
      email: cleanEmail,
      employee_code: input.employeeCode.trim().toUpperCase(),
      department: input.department,
      role: input.role,
      is_active: true,
    });
    if (profileErr) return { error: mapSupabaseErrorAr(profileErr.message) };

    await writeAuditSupabase(
      actor.id,
      'إضافة مستخدم جديد',
      'user',
      input.employeeCode.trim().toUpperCase(),
      `${input.name.trim()} (${ROLE_META[input.role].label})`
    );
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر إنشاء المستخدم.') };
  }
}

export async function dbToggleUserActive(actor: AppUser, target: AppUser): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    const { error } = await client
      .from('profiles')
      .update({ is_active: !target.active })
      .eq('id', target.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(
      actor.id,
      target.active ? 'تعطيل حساب مستخدم' : 'تفعيل حساب مستخدم',
      'user',
      target.employeeCode,
      target.name
    );
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحديث حالة المستخدم.') };
  }
}

export async function dbChangeUserRole(
  actor: AppUser,
  target: AppUser,
  role: UserRole
): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    const { error } = await client
      .from('profiles')
      .update({ role, department: ROLE_META[role].department })
      .eq('id', target.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(
      actor.id,
      'تغيير الدور الوظيفي',
      'user',
      target.employeeCode,
      `${target.name}: من ${ROLE_META[target.role].label} إلى ${ROLE_META[role].label}`
    );
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تغيير الدور.') };
  }
}

export async function dbTogglePermission(
  actor: AppUser,
  role: UserRole,
  permission: PermissionKey,
  currentlyEnabled: boolean
): Promise<{ error?: string }> {
  try {
    const client = requireClient();
    if (currentlyEnabled) {
      const { error } = await client
        .from('role_permissions')
        .delete()
        .eq('role', role)
        .eq('permission_key', permission);
      if (error) return { error: mapSupabaseErrorAr(error.message) };
    } else {
      const { error } = await client
        .from('role_permissions')
        .insert({ role, permission_key: permission });
      if (error) return { error: mapSupabaseErrorAr(error.message) };
    }
    await writeAuditSupabase(
      actor.id,
      currentlyEnabled ? 'سحب صلاحية' : 'منح صلاحية',
      'permission',
      ROLE_META[role].label,
      `تعديل الصلاحية: ${permission}`
    );
    return {};
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحديث الصلاحية.') };
  }
}

export async function dbUpdateItemUnitCost(
  actor: AppUser,
  item: ItemCatalog,
  unitCost: number
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const cleanCost = Math.max(0, Number(unitCost.toFixed(2)));
    const { error } = await client
      .from('items')
      .update({ unit_cost: cleanCost })
      .eq('id', item.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(actor.id, 'تحديث تكلفة الوحدة', 'item', item.sku, `${item.name}: ${cleanCost}`);
    return { message: `تم تحديث التكلفة التقديرية للصنف ${item.name} وحفظها في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحديث التكلفة.') };
  }
}

export async function dbUpdateItemName(
  actor: AppUser,
  item: ItemCatalog,
  rawNewName: string
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const cleanName = rawNewName.trim().replace(/\s+/g, ' ');
    if (!cleanName) return { error: 'يرجى إدخال اسم صالح للصنف.' };

    const { error: rpcErr } = await client.rpc('update_item_name_tx', {
      p_item_id: item.id,
      p_new_name: cleanName,
    });
    if (!rpcErr) {
      return { message: `تم تحديث اسم الصنف إلى "${cleanName}" وحفظه في السحابة.` };
    }
    if (!isMissingRpcError(rpcErr.message, rpcErr.code)) {
      return { error: mapSupabaseErrorAr(rpcErr.message) };
    }

    const { error } = await client
      .from('items')
      .update({ name: cleanName })
      .eq('id', item.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };

    await writeAuditSupabase(
      actor.id,
      'تعديل اسم الصنف',
      'item',
      item.sku,
      `تم تغيير اسم الصنف من "${item.name}" إلى "${cleanName}".`
    );
    return { message: `تم تحديث اسم الصنف إلى "${cleanName}" وحفظه في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تعديل اسم الصنف.') };
  }
}

export async function dbUpdateStageMovement(
  actor: AppUser,
  mv: StageMovement,
  batch: BatchRecord,
  workOrders: WorkOrder[],
  input: UpdateMovementInput,
  targetBatch?: BatchRecord
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const resolvedTarget = targetBatch && targetBatch.id !== batch.id ? targetBatch : batch;
    const isMovingBatch = resolvedTarget.id !== batch.id;

    const cleanQty = Number(Number(input.quantity).toFixed(2));
    if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
      return { error: 'يجب أن تكون الكمية أكبر من صفر.' };
    }
    const cleanNature =
      input.itemNature !== undefined ? input.itemNature.trim() || null : mv.itemNature || null;
    const cleanGrade = input.grade !== undefined ? input.grade.trim() || null : mv.grade || null;
    const cleanLocation =
      input.location !== undefined
        ? input.location.trim() || resolvedTarget.warehouseLocation
        : isMovingBatch
        ? resolvedTarget.warehouseLocation
        : mv.location || batch.warehouseLocation;
    const cleanWo =
      mv.stage === 'packaging'
        ? (input.workOrderCode !== undefined ? input.workOrderCode : mv.workOrderCode || '')
            .trim()
            .toUpperCase() || null
        : null;
    const cleanLine = input.lineName !== undefined ? input.lineName.trim() || null : mv.lineName || null;
    const cleanShift = input.shift !== undefined ? input.shift || null : mv.shift || null;
    const cleanRef = input.referenceNo !== undefined ? input.referenceNo.trim() || null : mv.referenceNo || null;
    const cleanNotes = input.notes !== undefined ? input.notes.trim() || null : mv.notes || null;
    const opDate = resolveOperationTimestamp(input.operationDate, mv.createdAt);
    if (opDate.error) return { error: opDate.error };

    const { error: rpcErr } = await client.rpc('update_stage_movement_tx', {
      p_movement_id: mv.id,
      p_quantity: cleanQty,
      p_grade: cleanGrade,
      p_location: cleanLocation,
      p_work_order_code: cleanWo,
      p_line_name: cleanLine,
      p_shift: cleanShift,
      p_reference_no: cleanRef,
      p_notes: cleanNotes,
      p_item_nature: cleanNature,
      p_operation_at: opDate.isChangedOrCustom ? opDate.iso : null,
      p_target_batch_id: isMovingBatch ? resolvedTarget.id : null,
    });
    if (!rpcErr) {
      return {
        message: isMovingBatch
          ? `تم نقل العملية من الباتش ${batch.batchCode} إلى ${resolvedTarget.batchCode} وإعادة حساب أرصدة الباتشين في السحابة.`
          : `تم تعديل العملية للباتش ${batch.batchCode} وإعادة حساب الأرصدة في السحابة.`,
      };
    }
    if (!isMissingRpcError(rpcErr.message, rpcErr.code)) {
      return { error: mapSupabaseErrorAr(rpcErr.message) };
    }

    // Fallback with rollback safety when SQL RPC hasn't been deployed yet
    const computeNextStatus = (status: BatchStatus, mfg: number, pkg: number): BatchStatus =>
      status === 'on_hold'
        ? 'on_hold'
        : mfg > 0 && pkg >= mfg
        ? 'completed'
        : pkg > 0
        ? 'packaging'
        : mfg > 0
        ? 'manufacturing'
        : 'received';

    const delta = Number((cleanQty - mv.quantity).toFixed(2));
    const mvUpdatePayload: Record<string, unknown> = {
      batch_id: resolvedTarget.id,
      item_id: resolvedTarget.itemId,
      quantity: cleanQty,
      grade: cleanGrade,
      location: cleanLocation,
      work_order_code: cleanWo,
      line_name: cleanLine,
      shift: cleanShift,
      reference_no: cleanRef,
      notes: cleanNotes,
    };
    if (cleanNature || mv.itemNature) mvUpdatePayload.item_nature = cleanNature;
    if (opDate.isChangedOrCustom) mvUpdatePayload.created_at = opDate.iso;

    const { error: mvErr } = await client
      .from('stage_movements')
      .update(mvUpdatePayload)
      .eq('id', mv.id);
    if (mvErr) return { error: mapSupabaseErrorAr(mvErr.message) };

    const rollbackMovement = async () => {
      const rollbackPayload: Record<string, unknown> = {
        batch_id: mv.batchId,
        item_id: mv.itemId,
        quantity: mv.quantity,
        grade: mv.grade || null,
        location: mv.location || null,
        work_order_code: mv.workOrderCode || null,
        line_name: mv.lineName || null,
        shift: mv.shift || null,
        reference_no: mv.referenceNo || null,
        notes: mv.notes || null,
      };
      if (cleanNature || mv.itemNature) rollbackPayload.item_nature = mv.itemNature || null;
      if (opDate.isChangedOrCustom) rollbackPayload.created_at = mv.createdAt;
      await client.from('stage_movements').update(rollbackPayload).eq('id', mv.id);
    };

    const now = new Date().toISOString();

    if (!isMovingBatch) {
      const nextRec = mv.stage === 'receiving' ? Number((batch.receivedQty + delta).toFixed(2)) : batch.receivedQty;
      const nextMfg =
        mv.stage === 'manufacturing' ? Number((batch.manufacturedQty + delta).toFixed(2)) : batch.manufacturedQty;
      const nextPkg = mv.stage === 'packaging' ? Number((batch.packagedQty + delta).toFixed(2)) : batch.packagedQty;

      const { error: batchErr } = await client
        .from('batches')
        .update({
          received_qty: nextRec,
          manufactured_qty: nextMfg,
          packaged_qty: nextPkg,
          status: computeNextStatus(batch.status, nextMfg, nextPkg),
          warehouse_location:
            mv.stage === 'receiving' && cleanLocation ? cleanLocation : batch.warehouseLocation,
          doc_version: (batch.docVersion ?? 1) + 1,
          updated_at: now,
        })
        .eq('id', batch.id);
      if (batchErr) {
        await rollbackMovement();
        return { error: mapSupabaseErrorAr(batchErr.message) };
      }
    } else {
      const srcNextRec =
        mv.stage === 'receiving' ? Math.max(0, Number((batch.receivedQty - mv.quantity).toFixed(2))) : batch.receivedQty;
      const srcNextMfg =
        mv.stage === 'manufacturing'
          ? Math.max(0, Number((batch.manufacturedQty - mv.quantity).toFixed(2)))
          : batch.manufacturedQty;
      const srcNextPkg =
        mv.stage === 'packaging' ? Math.max(0, Number((batch.packagedQty - mv.quantity).toFixed(2))) : batch.packagedQty;

      const { error: srcErr } = await client
        .from('batches')
        .update({
          received_qty: srcNextRec,
          manufactured_qty: srcNextMfg,
          packaged_qty: srcNextPkg,
          status: computeNextStatus(batch.status, srcNextMfg, srcNextPkg),
          doc_version: (batch.docVersion ?? 1) + 1,
          updated_at: now,
        })
        .eq('id', batch.id);
      if (srcErr) {
        await rollbackMovement();
        return { error: mapSupabaseErrorAr(srcErr.message) };
      }

      const tgtNextRec =
        mv.stage === 'receiving' ? Number((resolvedTarget.receivedQty + cleanQty).toFixed(2)) : resolvedTarget.receivedQty;
      const tgtNextMfg =
        mv.stage === 'manufacturing'
          ? Number((resolvedTarget.manufacturedQty + cleanQty).toFixed(2))
          : resolvedTarget.manufacturedQty;
      const tgtNextPkg =
        mv.stage === 'packaging' ? Number((resolvedTarget.packagedQty + cleanQty).toFixed(2)) : resolvedTarget.packagedQty;

      const { error: tgtErr } = await client
        .from('batches')
        .update({
          received_qty: tgtNextRec,
          manufactured_qty: tgtNextMfg,
          packaged_qty: tgtNextPkg,
          status: computeNextStatus(resolvedTarget.status, tgtNextMfg, tgtNextPkg),
          doc_version: (resolvedTarget.docVersion ?? 1) + 1,
          updated_at: now,
        })
        .eq('id', resolvedTarget.id);
      if (tgtErr) {
        await client
          .from('batches')
          .update({
            received_qty: batch.receivedQty,
            manufactured_qty: batch.manufacturedQty,
            packaged_qty: batch.packagedQty,
            status: batch.status,
            doc_version: batch.docVersion ?? 1,
            updated_at: batch.updatedAt,
          })
          .eq('id', batch.id);
        await rollbackMovement();
        return { error: mapSupabaseErrorAr(tgtErr.message) };
      }
    }

    if (mv.stage === 'packaging') {
      const oldWoCode = (mv.workOrderCode || '').trim().toUpperCase();
      if (oldWoCode && oldWoCode === cleanWo && delta !== 0) {
        const targetWo = workOrders.find((w) => w.orderCode.toUpperCase() === oldWoCode);
        if (targetWo) {
          const nextFul = Math.max(0, Number((targetWo.fulfilledQty + delta).toFixed(2)));
          await client
            .from('work_orders')
            .update({
              fulfilled_qty: nextFul,
              status: nextFul >= targetWo.targetQty ? 'completed' : nextFul > 0 ? 'in_progress' : 'open',
            })
            .eq('id', targetWo.id);
        }
      } else if (oldWoCode !== (cleanWo || '')) {
        if (oldWoCode) {
          const oldWo = workOrders.find((w) => w.orderCode.toUpperCase() === oldWoCode);
          if (oldWo) {
            const nextFul = Math.max(0, Number((oldWo.fulfilledQty - mv.quantity).toFixed(2)));
            await client
              .from('work_orders')
              .update({
                fulfilled_qty: nextFul,
                status: nextFul >= oldWo.targetQty ? 'completed' : nextFul > 0 ? 'in_progress' : 'open',
              })
              .eq('id', oldWo.id);
          }
        }
        if (cleanWo) {
          const newWo = workOrders.find((w) => w.orderCode.toUpperCase() === cleanWo);
          if (newWo) {
            const nextFul = Number((newWo.fulfilledQty + cleanQty).toFixed(2));
            await client
              .from('work_orders')
              .update({
                fulfilled_qty: nextFul,
                status: nextFul >= newWo.targetQty ? 'completed' : nextFul > 0 ? 'in_progress' : 'open',
              })
              .eq('id', newWo.id);
          } else {
            await client.from('work_orders').insert({
              order_code: cleanWo,
              item_id: resolvedTarget.itemId,
              target_qty: cleanQty,
              fulfilled_qty: cleanQty,
              customer_or_line: cleanLine || 'خط التعبئة المباشر',
              due_date: now.slice(0, 10),
              status: 'in_progress',
            });
          }
        }
      }
    }

    const refCode = isMovingBatch ? `${batch.batchCode} → ${resolvedTarget.batchCode}` : batch.batchCode;
    await writeAuditSupabase(
      actor.id,
      isMovingBatch ? 'نقل وتعديل عملية بين باتشين' : 'تعديل عملية مسجلة',
      'movement',
      refCode,
      `${isMovingBatch ? `نقل الباتش: ${batch.batchCode} ← ${resolvedTarget.batchCode} · ` : ''}تعديل الكمية من ${mv.quantity} إلى ${cleanQty}${cleanNature ? ` · الطبيعة: ${cleanNature}` : ''}${cleanGrade ? ` · الدرجة: ${cleanGrade}` : ''}`
    );
    return {
      message: isMovingBatch
        ? `تم نقل العملية من الباتش ${batch.batchCode} إلى ${resolvedTarget.batchCode} وحفظها في السحابة.`
        : `تم تعديل العملية للباتش ${batch.batchCode} وحفظها في السحابة.`,
    };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تعديل العملية.') };
  }
}

export async function dbAllocateBatch(
  actor: AppUser,
  batch: BatchRecord,
  qty: number,
  workOrderCode: string
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const cleanOrder = workOrderCode.trim().toUpperCase();
    const nextVersion = (batch.docVersion ?? 1) + 1;
    const now = new Date().toISOString();
    const cleanQty = qty === 0 ? 0 : Number(qty.toFixed(2));
    const { error } = await client
      .from('batches')
      .update({
        allocated_qty: cleanQty,
        allocation_order_code: qty === 0 ? null : cleanOrder || null,
        doc_version: nextVersion,
        updated_at: now,
      })
      .eq('id', batch.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(
      actor.id,
      qty === 0 ? 'فك حجز رصيد باتش' : 'حجز رصيد لطلبية',
      'batch',
      batch.batchCode,
      qty === 0 ? 'تم تحرير كامل الرصيد المحجوز.' : `حجز ${cleanQty} لصالح ${cleanOrder || 'طلبية غير محددة'}.`
    );
    return {
      message: qty === 0 ? 'تم فك الحجز وحفظه في السحابة.' : `تم حجز ${cleanQty} من الباتش ${batch.batchCode}.`,
    };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحديث حجز الرصيد.') };
  }
}

export async function dbSplitBatch(
  actor: AppUser,
  source: BatchRecord,
  splitQty: number,
  childSuffix: string,
  childRouting: string,
  reason: string
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const cleanSuffix = (childSuffix.trim() || 'B').toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const childCode = `${source.batchCode}-${cleanSuffix}`;
    const cleanRouting = childRouting.trim() ? childRouting.trim().toUpperCase() : DEFAULT_ROUTING;
    const isPostMfg = source.manufacturedQty > 0;
    const now = new Date().toISOString();
    const nextSourceReceived = Math.max(0, Number((source.receivedQty - (isPostMfg ? 0 : splitQty)).toFixed(2)));
    const nextSourceMfg = isPostMfg ? Math.max(0, Number((source.manufacturedQty - splitQty).toFixed(2))) : 0;
    const nextSourceRemaining = Math.max(0, Number((source.remainingQty - splitQty).toFixed(2)));

    const insertSplitPayload: Record<string, unknown> = {
      batch_code: childCode,
      item_id: source.itemId,
      supplier: source.supplier,
      warehouse_location: source.warehouseLocation,
      received_qty: Number(splitQty.toFixed(2)),
      manufactured_qty: isPostMfg ? Number(splitQty.toFixed(2)) : 0,
      packaged_qty: 0,
      status: isPostMfg ? 'manufacturing' : 'received',
      routing: cleanRouting,
      routing_note: reason.trim() || `ناتج تقسيم من الباتش ${source.batchCode}`,
      routing_updated_at: now,
      routing_updated_by_name: actor.name,
      parent_batch_ids: [source.id],
      source_type: 'split',
      doc_version: 1,
      production_date: source.productionDate,
      expiry_date: source.expiryDate,
    };
    if (source.brix !== undefined) insertSplitPayload.brix = source.brix;
    if (source.pesticidesTested) insertSplitPayload.pesticides_tested = true;
    if (source.pesticides && source.pesticides.length > 0) insertSplitPayload.pesticides = source.pesticides;

    const { error: insertErr } = await client.from('batches').insert(insertSplitPayload);
    if (insertErr) return { error: mapSupabaseErrorAr(insertErr.message) };

    const { error: updErr } = await client
      .from('batches')
      .update({
        received_qty: isPostMfg ? source.receivedQty : nextSourceReceived,
        manufactured_qty: nextSourceMfg,
        allocated_qty: Math.min(source.allocatedQty ?? 0, nextSourceRemaining),
        doc_version: (source.docVersion ?? 1) + 1,
        updated_at: now,
      })
      .eq('id', source.id);
    if (updErr) {
      await client.from('batches').delete().eq('batch_code', childCode);
      return { error: mapSupabaseErrorAr(updErr.message) };
    }

    await writeAuditSupabase(
      actor.id,
      'تقسيم باتش إلى جزء فرعي',
      'batch',
      `${source.batchCode} → ${childCode}`,
      `تقسيم كمية ${splitQty} بتوجيه ${cleanRouting}. السبب: ${reason.trim() || '—'}`
    );
    return { message: `تم تقسيم الباتش وإنشاء ${childCode} وحفظه في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تقسيم الباتش.') };
  }
}

export async function dbMergeBatches(
  actor: AppUser,
  sources: BatchRecord[],
  newBatchCode: string,
  targetRouting: string,
  reason: string
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const cleanCode = newBatchCode.trim().toUpperCase();
    const totalRemaining = Number(sources.reduce((s, b) => s + b.remainingQty, 0).toFixed(2));
    const anyManufactured = sources.some((s) => s.manufacturedQty > 0);
    const earliestExpiry = [...sources].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))[0].expiryDate;
    const earliestProd = [...sources].sort((a, b) => a.productionDate.localeCompare(b.productionDate))[0].productionDate;
    const cleanRouting = targetRouting.trim() ? targetRouting.trim().toUpperCase() : DEFAULT_ROUTING;
    const now = new Date().toISOString();

    const mergedSpecs = computeMergedQualitySpecs(sources);
    const insertMergePayload: Record<string, unknown> = {
      batch_code: cleanCode,
      item_id: sources[0].itemId,
      supplier: Array.from(new Set(sources.map((s) => s.supplier))).join(' + '),
      warehouse_location: sources[0].warehouseLocation,
      received_qty: totalRemaining,
      manufactured_qty: anyManufactured ? totalRemaining : 0,
      packaged_qty: 0,
      status: anyManufactured ? 'manufacturing' : 'received',
      routing: cleanRouting,
      routing_note: reason.trim() || `دمج من: ${sources.map((s) => s.batchCode).join(', ')}`,
      routing_updated_at: now,
      routing_updated_by_name: actor.name,
      parent_batch_ids: sources.map((s) => s.id),
      source_type: 'merged',
      doc_version: 1,
      production_date: earliestProd,
      expiry_date: earliestExpiry,
    };
    if (mergedSpecs.brix !== undefined) insertMergePayload.brix = mergedSpecs.brix;
    if (mergedSpecs.pesticidesTested) insertMergePayload.pesticides_tested = true;
    if (mergedSpecs.pesticides.length > 0) insertMergePayload.pesticides = mergedSpecs.pesticides;

    const { error: insertErr } = await client.from('batches').insert(insertMergePayload);
    if (insertErr) return { error: mapSupabaseErrorAr(insertErr.message) };

    for (const s of sources) {
      const targetPkg = s.manufacturedQty > 0 ? s.manufacturedQty : s.receivedQty;
      const { error: updErr } = await client
        .from('batches')
        .update({
          packaged_qty: targetPkg,
          allocated_qty: 0,
          allocation_order_code: null,
          status: 'completed',
          doc_version: (s.docVersion ?? 1) + 1,
          updated_at: now,
        })
        .eq('id', s.id);
      if (updErr) {
        return { error: mapSupabaseErrorAr(updErr.message) };
      }
    }

    await writeAuditSupabase(
      actor.id,
      'دمج باتشات في باتش موحّد',
      'batch',
      cleanCode,
      `دمج ${sources.map((s) => s.batchCode).join(' + ')} بإجمالي ${totalRemaining} بتوجيه ${cleanRouting}.`
    );
    return { message: `تم دمج ${sources.length} باتشات في ${cleanCode} وحفظه في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر دمج الباتشات.') };
  }
}

export async function dbTriggerStopShip(
  actor: AppUser,
  rootBatch: BatchRecord,
  affectedBatches: BatchRecord[],
  reason: string,
  valueAtRisk: number
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const now = new Date().toISOString();
    const cleanReason = reason.trim();
    const affectedIds = affectedBatches.map((b) => b.id);
    const affectedCodes = affectedBatches.map((b) => b.batchCode);

    const { error: ssErr } = await client.from('stop_ship_orders').insert({
      root_batch_id: rootBatch.id,
      root_batch_code: rootBatch.batchCode,
      affected_batch_ids: affectedIds,
      affected_batch_codes: affectedCodes,
      reason: cleanReason,
      value_at_risk: valueAtRisk,
      triggered_by_name: actor.name,
      triggered_at: now,
      status: 'active',
    });
    if (ssErr) return { error: mapSupabaseErrorAr(ssErr.message) };

    for (const b of affectedBatches) {
      await client
        .from('batches')
        .update({
          status: 'on_hold',
          hold_reason: `إيقاف شحن طارئ: ${cleanReason}`,
          stop_ship_active: true,
          stop_ship_reason: cleanReason,
          stop_ship_at: now,
          stop_ship_by_name: actor.name,
          doc_version: (b.docVersion ?? 1) + 1,
          updated_at: now,
        })
        .eq('id', b.id);
    }

    await client.from('workflow_issues').insert({
      batch_id: rootBatch.id,
      title: `إيقاف شحن فوري: ${rootBatch.batchCode} (${affectedBatches.length} باتش)`,
      description: `${cleanReason} — الباتشات المجمدة: ${affectedCodes.join('، ')}`,
      severity: 'critical',
      status: 'open',
      reported_by: actor.id,
    });

    await writeAuditSupabase(
      actor.id,
      'تفعيل إيقاف شحن فوري للطوارئ',
      'batch',
      rootBatch.batchCode,
      `تجميد ${affectedBatches.length} باتش (${affectedCodes.join(', ')}). السبب: ${cleanReason}`
    );
    return { message: `تم تجميد ${affectedBatches.length} باتش فوراً وحفظ القرار في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تفعيل إيقاف الشحن.') };
  }
}

export async function dbReleaseStopShip(
  actor: AppUser,
  stopOrder: StopShipOrder,
  affectedBatches: BatchRecord[],
  resolutionNote: string
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const now = new Date().toISOString();
    const cleanNote = resolutionNote.trim() || 'تم التحقق ورفع الحظر.';

    const { error: ssErr } = await client
      .from('stop_ship_orders')
      .update({
        status: 'resolved',
        resolved_at: now,
        resolved_by_name: actor.name,
        resolution_note: cleanNote,
      })
      .eq('id', stopOrder.id);
    if (ssErr) return { error: mapSupabaseErrorAr(ssErr.message) };

    for (const b of affectedBatches) {
      const nextStatus: BatchStatus =
        b.packagedQty >= b.manufacturedQty && b.manufacturedQty > 0
          ? 'completed'
          : b.packagedQty > 0
          ? 'packaging'
          : b.manufacturedQty > 0
          ? 'manufacturing'
          : 'received';
      await client
        .from('batches')
        .update({
          status: nextStatus,
          hold_reason: null,
          stop_ship_active: false,
          stop_ship_reason: null,
          doc_version: (b.docVersion ?? 1) + 1,
          updated_at: now,
        })
        .eq('id', b.id);
    }

    await writeAuditSupabase(actor.id, 'رفع قرار إيقاف الشحن', 'batch', stopOrder.rootBatchCode, cleanNote);
    return { message: `تم رفع إيقاف الشحن عن الباتشات المرتبطة بـ ${stopOrder.rootBatchCode}.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر رفع إيقاف الشحن.') };
  }
}

export async function dbCreateAuditRoom(
  actor: AppUser,
  room: AuditRoomRecord
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const { error } = await client.from('audit_rooms').insert({
      title: room.title,
      inspector_name: room.inspectorName,
      access_code: room.accessCode,
      routing_filter: room.routingFilter || null,
      batch_codes: room.batchCodes,
      expires_at: room.expiresAt,
      is_active: room.active,
      created_by_name: actor.name,
    });
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(
      actor.id,
      'إنشاء غرفة مراجعة للمفتشين',
      'permission',
      room.accessCode,
      `${room.title} — ${room.inspectorName}`
    );
    return { message: `تم إنشاء غرفة المراجعة برمز ${room.accessCode} وحفظها في السحابة.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر إنشاء غرفة المراجعة.') };
  }
}

export async function dbToggleAuditRoom(
  actor: AppUser,
  room: AuditRoomRecord
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const nextActive = !room.active;
    const { error } = await client
      .from('audit_rooms')
      .update({ is_active: nextActive })
      .eq('id', room.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(
      actor.id,
      room.active ? 'إيقاف غرفة مراجعة' : 'إعادة تفعيل غرفة مراجعة',
      'permission',
      room.accessCode,
      room.title
    );
    return { message: nextActive ? 'تمت إعادة تفعيل غرفة المراجعة.' : 'تم إيقاف غرفة المراجعة.' };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحديث غرفة المراجعة.') };
  }
}

export async function dbDeleteAuditRoom(
  actor: AppUser,
  room: AuditRoomRecord
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const { error } = await client.from('audit_rooms').delete().eq('id', room.id);
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(
      actor.id,
      'حذف رابط وغرفة مراجعة نهائياً',
      'permission',
      room.accessCode,
      `${room.title} — ${room.inspectorName}`
    );
    return { message: `تم حذف الرابط والكود ${room.accessCode} نهائياً من قاعدة البيانات.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر حذف غرفة المراجعة.') };
  }
}

export async function dbPurgeExpiredAuditRooms(): Promise<number> {
  try {
    const client = getSupabaseClient();
    if (!client) return 0;
    const { data, error } = await client.rpc('purge_expired_audit_rooms');
    if (!error && typeof data === 'number') return data;

    // Fallback when authenticated supervisor deletes expired rooms directly
    const { data: expiredRows } = await client
      .from('audit_rooms')
      .select('id, expires_at');
    const expiredIds = (expiredRows || [])
      .filter((r: { id: string; expires_at: string }) => isAuditRoomExpired({ expiresAt: r.expires_at }))
      .map((r: { id: string }) => r.id);
    if (expiredIds.length > 0) {
      await client.from('audit_rooms').delete().in('id', expiredIds);
      return expiredIds.length;
    }
    return 0;
  } catch {
    return 0;
  }
}

export async function dbFetchPublicAuditRoomReport(accessCode: string): Promise<{
  report?: PublicAuditReportData;
  error?: string;
}> {
  try {
    const cleanCode = sanitizeAuditCode(accessCode);
    if (!cleanCode) {
      return {
        report: { valid: false, reason: 'not_found_or_expired', batches: [], movements: [] },
      };
    }

    const client = requireClient();
    const { data, error } = await client.rpc('get_public_audit_room_report', {
      p_access_code: cleanCode,
    });

    if (error) {
      if (isMissingRpcError(error.message, error.code)) {
        return {
          error:
            'دالة فتح روابط المراجعة العامة غير مفعّلة بعد في قاعدة البيانات. يرجى تشغيل أحدث تحديث لملف supabase/schema.sql في Supabase SQL Editor.',
        };
      }
      return { error: mapSupabaseErrorAr(error.message) };
    }

    const payload = (data || {}) as Record<string, unknown>;
    if (!payload.valid || !payload.room) {
      return {
        report: {
          valid: false,
          reason: typeof payload.reason === 'string' ? payload.reason : 'not_found_or_expired',
          batches: [],
          movements: [],
        },
      };
    }

    const rawRoom = payload.room as Record<string, unknown>;
    const room: AuditRoomRecord = {
      id: String(rawRoom.id || ''),
      title: String(rawRoom.title || ''),
      inspectorName: String(rawRoom.inspectorName || ''),
      accessCode: String(rawRoom.accessCode || cleanCode),
      routingFilter: rawRoom.routingFilter ? String(rawRoom.routingFilter) : undefined,
      batchCodes: Array.isArray(rawRoom.batchCodes) ? rawRoom.batchCodes.map(String) : [],
      expiresAt: String(rawRoom.expiresAt || ''),
      active: Boolean(rawRoom.active ?? true),
      createdByName: String(rawRoom.createdByName || ''),
      createdAt: String(rawRoom.createdAt || ''),
    };

    const rawBatches = Array.isArray(payload.batches) ? (payload.batches as Record<string, unknown>[]) : [];
    const batches: PublicAuditBatch[] = rawBatches.map((b) => ({
      id: String(b.id || ''),
      batchCode: String(b.batchCode || ''),
      itemId: String(b.itemId || ''),
      warehouseLocation: String(b.warehouseLocation || ''),
      receivedQty: toNum(b.receivedQty as number | string),
      manufacturedQty: toNum(b.manufacturedQty as number | string),
      packagedQty: toNum(b.packagedQty as number | string),
      remainingQty: toNum(b.remainingQty as number | string),
      maxCapacityQty: b.maxCapacityQty !== undefined && b.maxCapacityQty !== null ? toNum(b.maxCapacityQty as number | string) : undefined,
      brix: b.brix !== undefined && b.brix !== null ? toNum(b.brix as number | string) : undefined,
      pesticidesTested: Boolean(b.pesticidesTested),
      pesticides: Array.isArray(b.pesticides) ? sanitizePesticides(b.pesticides as PesticideEntry[]) : [],
      status: (String(b.status || 'received') as BatchStatus),
      routing: String(b.routing || DEFAULT_ROUTING),
      docVersion: b.docVersion !== undefined ? toNum(b.docVersion as number | string) : 1,
      productionDate: String(b.productionDate || ''),
      expiryDate: String(b.expiryDate || ''),
      itemName: String(b.itemName || '—'),
      itemSku: b.itemSku ? String(b.itemSku) : undefined,
      itemUnit: String(b.itemUnit || ''),
    }));

    const rawMovements = Array.isArray(payload.movements) ? (payload.movements as Record<string, unknown>[]) : [];
    const movements: PublicAuditMovement[] = rawMovements.map((m) => ({
      id: String(m.id || ''),
      batchId: String(m.batchId || ''),
      batchCode: String(m.batchCode || ''),
      itemId: String(m.itemId || ''),
      stage: String(m.stage || 'receiving') as MovementType,
      quantity: toNum(m.quantity as number | string),
      unit: String(m.unit || ''),
      itemNature: m.itemNature ? String(m.itemNature) : undefined,
      grade: m.grade ? String(m.grade) : undefined,
      location: m.location ? String(m.location) : undefined,
      workOrderCode: m.workOrderCode ? String(m.workOrderCode) : undefined,
      lineName: m.lineName ? String(m.lineName) : undefined,
      shift: (m.shift ? String(m.shift) : undefined) as StageMovement['shift'] | undefined,
      performedByName: String(m.performedByName || 'فريق التشغيل'),
      createdAt: String(m.createdAt || ''),
    }));

    return {
      report: {
        valid: true,
        room,
        batches,
        movements,
      },
    };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تحميل تقرير المراجعة.') };
  }
}

