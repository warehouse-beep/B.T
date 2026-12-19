import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_META } from '../data/seed';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import type {
  AppDatabaseState,
  AppUser,
  AuditLogEntry,
  BatchRecord,
  BatchStatus,
  IssueSeverity,
  IssueStatus,
  ItemCatalog,
  MovementType,
  PermissionKey,
  StageMovement,
  UserRole,
  WorkflowIssue,
  WorkOrder,
  WorkOrderStatus,
} from '../types/domain';
import { DEFAULT_ROUTING } from './dataService';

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
  status: BatchStatus;
  hold_reason: string | null;
  routing?: string | null;
  routing_note?: string | null;
  routing_updated_at?: string | null;
  routing_updated_by_name?: string | null;
  production_date: string;
  expiry_date: string;
  created_at: string;
  updated_at: string;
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
    const [
      profilesRes,
      permsRes,
      itemsRes,
      batchesRes,
      workOrdersRes,
      movementsRes,
      issuesRes,
      auditRes,
    ] = await Promise.all([
      client.from('profiles').select('*').order('created_at', { ascending: true }),
      client.from('role_permissions').select('*'),
      client.from('items').select('*').order('created_at', { ascending: false }),
      client.from('batches').select('*').order('created_at', { ascending: false }),
      client.from('work_orders').select('*').order('created_at', { ascending: false }),
      client.from('stage_movements').select('*').order('created_at', { ascending: false }).limit(500),
      client.from('workflow_issues').select('*').order('created_at', { ascending: false }).limit(300),
      client.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(300),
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
        status: b.status,
        holdReason: b.hold_reason || undefined,
        routing: (b.routing || DEFAULT_ROUTING).trim() || DEFAULT_ROUTING,
        routingNote: b.routing_note || undefined,
        routingUpdatedAt: b.routing_updated_at || undefined,
        routingUpdatedByName: b.routing_updated_by_name || undefined,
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
    });
    if (error) return { error: mapSupabaseErrorAr(error.message) };
    await writeAuditSupabase(actor.id, 'إضافة صنف جديد', 'item', item.sku.trim().toUpperCase(), item.name.trim());
    return { message: `تم إضافة الصنف ${item.name} بنجاح.` };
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
    productionDate: string;
    expiryDate: string;
    referenceNo?: string;
    notes?: string;
  }
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const code = input.batchCode.trim().toUpperCase();
    const { data: batchData, error: batchErr } = await client
      .from('batches')
      .insert({
        batch_code: code,
        item_id: input.itemId,
        supplier: input.supplier.trim(),
        warehouse_location: input.warehouseLocation.trim(),
        received_qty: input.quantity,
        manufactured_qty: 0,
        packaged_qty: 0,
        status: 'received',
        routing: DEFAULT_ROUTING,
        production_date: input.productionDate,
        expiry_date: input.expiryDate,
      })
      .select('id')
      .single();

    if (batchErr || !batchData) {
      return { error: mapSupabaseErrorAr(batchErr?.message || 'تعذر تسجيل الباتش.') };
    }

    const { error: mvErr } = await client.from('stage_movements').insert({
      batch_id: batchData.id,
      item_id: input.itemId,
      stage: 'receiving',
      quantity: input.quantity,
      reference_no: input.referenceNo?.trim() || null,
      notes: input.notes?.trim() || null,
      performed_by: actor.id,
    });
    if (mvErr) return { error: mapSupabaseErrorAr(mvErr.message) };

    await writeAuditSupabase(
      actor.id,
      'تسجيل استلام باتش',
      'batch',
      code,
      `استلام كمية ${input.quantity} من ${input.supplier.trim()}`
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
    lineName: string;
    shift: 'صباحية' | 'مسائية' | 'ليلية';
    notes?: string;
  }
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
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

    const { error: mvErr } = await client.from('stage_movements').insert({
      batch_id: batch.id,
      item_id: batch.itemId,
      stage: 'manufacturing',
      quantity: input.quantity,
      line_name: input.lineName.trim() || null,
      shift: input.shift,
      notes: input.notes?.trim() || null,
      performed_by: actor.id,
    });
    if (mvErr) return { error: mapSupabaseErrorAr(mvErr.message) };

    // Auto-flag significant variance for supervisor review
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
    return { message: `تم تحديث كمية التصنيع للباتش ${batch.batchCode}.` };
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
    workOrderCode: string;
    notes?: string;
  }
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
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

    const { error: mvErr } = await client.from('stage_movements').insert({
      batch_id: batch.id,
      item_id: batch.itemId,
      stage: 'packaging',
      quantity: input.quantity,
      work_order_code: input.workOrderCode.trim().toUpperCase(),
      notes: input.notes?.trim() || null,
      performed_by: actor.id,
    });
    if (mvErr) return { error: mapSupabaseErrorAr(mvErr.message) };

    if (workOrder) {
      const nextFulfilled = Number((workOrder.fulfilledQty + input.quantity).toFixed(2));
      const nextWoStatus: WorkOrderStatus =
        nextFulfilled >= workOrder.targetQty ? 'completed' : 'in_progress';
      await client
        .from('work_orders')
        .update({ fulfilled_qty: nextFulfilled, status: nextWoStatus })
        .eq('id', workOrder.id);
    }

    await writeAuditSupabase(
      actor.id,
      'صرف للتعبئة',
      'movement',
      batch.batchCode,
      `صرف ${input.quantity} لأمر الشغل ${input.workOrderCode.trim().toUpperCase()}`
    );
    return { message: `تم صرف ${input.quantity} من الباتش ${batch.batchCode}.` };
  } catch (err) {
    return { error: mapSupabaseErrorAr(err instanceof Error ? err.message : 'تعذر تسجيل التعبئة.') };
  }
}

export async function dbUpdateBatchesRouting(
  actor: AppUser,
  batchIds: string[],
  batchCodes: string[],
  rawRouting: string,
  note?: string
): Promise<{ error?: string; message?: string }> {
  try {
    const client = requireClient();
    const cleaned = rawRouting.trim() ? rawRouting.trim().toUpperCase() : DEFAULT_ROUTING;
    const now = new Date().toISOString();

    const { error } = await client
      .from('batches')
      .update({
        routing: cleaned,
        routing_note: note?.trim() || null,
        routing_updated_at: now,
        routing_updated_by_name: actor.name,
        updated_at: now,
      })
      .in('id', batchIds);

    if (error) return { error: mapSupabaseErrorAr(error.message) };

    await writeAuditSupabase(
      actor.id,
      batchIds.length > 1 ? 'توجيه جماعي للباتشات' : 'تحديث توجيه باتش',
      'batch',
      batchCodes.join(', '),
      `تم تغيير التوجيه إلى ${cleaned}${note?.trim() ? ` — ${note.trim()}` : ''}`
    );
    return { message: `تم تحديث التوجيه إلى ${cleaned} لعدد ${batchIds.length} باتش.` };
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
