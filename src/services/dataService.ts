import { DEFAULT_ROLE_PERMISSIONS, INITIAL_SEED_DATA } from '../data/seed';
import type {
  AppDatabaseState,
  AppUser,
  AuditLogEntry,
  AuditRoomRecord,
  BatchRecord,
  ItemCatalog,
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
} from '../types/domain';

const STORAGE_KEY = 'tracking_system_state_v2';
const SESSION_KEY = 'tracking_system_session_v2';

export function hasPermission(
  user: AppUser | null,
  rolePermissions: Record<UserRole, PermissionKey[]>,
  permission: PermissionKey
): boolean {
  if (!user || !user.active) return false;
  if (user.role === 'system_admin') return true;
  return (rolePermissions[user.role] || []).includes(permission);
}

export function loadState(): AppDatabaseState {
  try {
    // Wipe legacy demo storage keys so users start with a completely clean system
    localStorage.removeItem('bostana_batchtrack_state_v1');
    localStorage.removeItem('bostana_batchtrack_session_user_id');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(INITIAL_SEED_DATA);
    const parsed = JSON.parse(raw) as AppDatabaseState;
    if (!parsed || !Array.isArray(parsed.batches) || !Array.isArray(parsed.users)) {
      return structuredClone(INITIAL_SEED_DATA);
    }
    const rawRooms = Array.isArray(parsed.auditRooms) ? parsed.auditRooms : [];
    const { activeRooms, removedCount } = purgeExpiredAuditRooms(rawRooms);
    const hydrated: AppDatabaseState = {
      ...parsed,
      auditRooms: activeRooms,
      rolePermissions: {
        ...DEFAULT_ROLE_PERMISSIONS,
        ...(parsed.rolePermissions || {}),
      },
    };
    if (removedCount > 0) {
      saveState(hydrated);
    }
    return hydrated;
  } catch {
    return structuredClone(INITIAL_SEED_DATA);
  }
}

export function saveState(state: AppDatabaseState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues safely
  }
}

export function resetState(): AppDatabaseState {
  const fresh = structuredClone(INITIAL_SEED_DATA);
  saveState(fresh);
  return fresh;
}

export function loadSessionUserId(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function saveSessionUserId(userId: string | null): void {
  try {
    if (userId) {
      localStorage.setItem(SESSION_KEY, userId);
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function appendAudit(
  state: AppDatabaseState,
  actor: AppUser,
  action: string,
  entityType: AuditLogEntry['entityType'],
  entityRef: string,
  details: string
): AuditLogEntry[] {
  const entry: AuditLogEntry = {
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    entityType,
    entityRef,
    details,
    createdAt: new Date().toISOString(),
  };
  return [entry, ...state.auditLogs].slice(0, 300);
}

export function exportCsvWithBom(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (value: string | number) => {
    const str = String(value ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((row) => row.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const DEFAULT_ROUTING = 'WAITING';

export function getBatchRouting(batch?: Pick<BatchRecord, 'routing'> | null): string {
  const val = batch?.routing?.trim();
  return val ? val : DEFAULT_ROUTING;
}

export function getUniqueRoutings(batches: BatchRecord[]): string[] {
  const set = new Set<string>();
  for (const b of batches) {
    const r = getBatchRouting(b);
    if (r !== DEFAULT_ROUTING) set.add(r);
  }
  return [DEFAULT_ROUTING, ...Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'))];
}

export interface BatchQualitySpecsUpdate {
  brix?: number | null;
  pesticidesTested?: boolean;
  pesticides?: PesticideEntry[];
  maxCapacityQty?: number | null;
}

export function normalizePesticideName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function sanitizePesticides(entries?: PesticideEntry[]): PesticideEntry[] {
  if (!Array.isArray(entries)) return [];
  const merged = new Map<string, PesticideEntry>();
  for (const raw of entries) {
    const cleanName = (raw?.name || '').trim().replace(/\s+/g, ' ');
    if (!cleanName) continue;
    const concNum = Number(raw?.concentration);
    const cleanConc = Number.isFinite(concNum) && concNum >= 0 ? Number(concNum.toFixed(4)) : 0;
    const key = normalizePesticideName(cleanName);
    const existing = merged.get(key);
    if (existing) {
      merged.set(key, {
        name: existing.name,
        concentration: Math.max(existing.concentration, cleanConc),
      });
    } else {
      merged.set(key, { name: cleanName, concentration: cleanConc });
    }
  }
  return Array.from(merged.values());
}

export function getUniquePesticideNames(batches: BatchRecord[]): string[] {
  const seen = new Map<string, string>();
  for (const b of batches) {
    for (const p of b.pesticides || []) {
      const key = normalizePesticideName(p.name);
      if (key && !seen.has(key)) {
        seen.set(key, p.name.trim());
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'en'));
}

export function computeMergedQualitySpecs(sources: BatchRecord[]): {
  brix?: number;
  pesticidesTested: boolean;
  pesticides: PesticideEntry[];
} {
  const totalWeight = sources.reduce((sum, s) => sum + Math.max(0, s.remainingQty), 0);
  const brixSources = sources.filter((s) => typeof s.brix === 'number' && Number.isFinite(s.brix));
  let brix: number | undefined;
  if (brixSources.length > 0) {
    const brixWeight = brixSources.reduce((sum, s) => sum + Math.max(0, s.remainingQty), 0);
    if (brixWeight > 0) {
      const weightedSum = brixSources.reduce((sum, s) => sum + (s.brix as number) * Math.max(0, s.remainingQty), 0);
      brix = Number((weightedSum / brixWeight).toFixed(2));
    } else {
      brix = Number((brixSources.reduce((sum, s) => sum + (s.brix as number), 0) / brixSources.length).toFixed(2));
    }
  }

  const pesticidesTested = sources.length > 0 && sources.every((s) => Boolean(s.pesticidesTested));
  const pesticideNames = new Map<string, string>();
  const weightedConcSum = new Map<string, number>();

  for (const s of sources) {
    const w = totalWeight > 0 ? Math.max(0, s.remainingQty) : 1;
    for (const p of s.pesticides || []) {
      const key = normalizePesticideName(p.name);
      if (!key) continue;
      if (!pesticideNames.has(key)) pesticideNames.set(key, p.name.trim());
      weightedConcSum.set(key, (weightedConcSum.get(key) ?? 0) + Math.max(0, p.concentration) * w);
    }
  }

  const denom = totalWeight > 0 ? totalWeight : Math.max(1, sources.length);
  const pesticides: PesticideEntry[] = Array.from(pesticideNames.entries()).map(([key, name]) => ({
    name,
    concentration: Number(((weightedConcSum.get(key) ?? 0) / denom).toFixed(4)),
  }));

  return { brix, pesticidesTested, pesticides };
}

export function updateBatchesRouting(
  state: AppDatabaseState,
  actor: AppUser,
  batchIds: string[],
  rawRouting: string,
  note?: string,
  specs?: BatchQualitySpecsUpdate
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'manage_batch_routing')) {
    return { nextState: state, error: 'ليس لديك صلاحية توجيه الباتشات.' };
  }
  if (batchIds.length === 0) {
    return { nextState: state, error: 'يرجى تحديد باتش واحد على الأقل.' };
  }
  const cleaned = rawRouting.trim();
  const isWaiting = !cleaned || cleaned.toUpperCase() === DEFAULT_ROUTING;
  const normalizedRouting = isWaiting ? undefined : cleaned;
  const displayRouting = isWaiting ? DEFAULT_ROUTING : cleaned;
  const cleanNote = note?.trim() || undefined;
  const now = new Date().toISOString();

  if (specs?.brix !== undefined && specs.brix !== null) {
    if (!Number.isFinite(specs.brix) || specs.brix < 0 || specs.brix > 100) {
      return { nextState: state, error: 'نسبة السكر (Brix %) يجب أن تكون بين 0 و 100.' };
    }
  }
  if (specs?.maxCapacityQty !== undefined) {
    if (!hasPermission(actor, state.rolePermissions, 'manage_batch_max_limit')) {
      return { nextState: state, error: 'ليس لديك صلاحية تحديد أو تعديل الحد الأقصى للباتش.' };
    }
    if (specs.maxCapacityQty !== null && (!Number.isFinite(specs.maxCapacityQty) || specs.maxCapacityQty <= 0)) {
      return { nextState: state, error: 'الحد الأقصى للباتش يجب أن يكون أكبر من صفر.' };
    }
  }

  const cleanPesticides = specs?.pesticides !== undefined ? sanitizePesticides(specs.pesticides) : undefined;
  const resolvedTested =
    cleanPesticides && cleanPesticides.length > 0
      ? true
      : specs?.pesticidesTested;

  const targetSet = new Set(batchIds);
  const changedBatches = state.batches.filter((b) => targetSet.has(b.id));
  if (changedBatches.length === 0) {
    return { nextState: state, error: 'لم يتم العثور على الباتشات المحددة.' };
  }

  if (specs?.maxCapacityQty !== undefined && specs.maxCapacityQty !== null) {
    const cleanMax = Number(specs.maxCapacityQty.toFixed(2));
    const overflow = changedBatches.find((b) => b.receivedQty > cleanMax);
    if (overflow) {
      return {
        nextState: state,
        error: `الحد الأقصى (${formatNumber(cleanMax)}) أقل من الكمية المستلمة بالفعل للباتش ${overflow.batchCode} (${formatNumber(overflow.receivedQty)}).`,
      };
    }
  }

  const updatedBatches = state.batches.map((b) => {
    if (!targetSet.has(b.id)) return b;
    return {
      ...b,
      routing: normalizedRouting,
      routingNote: cleanNote !== undefined ? cleanNote : b.routingNote,
      brix:
        specs?.brix === null
          ? undefined
          : specs?.brix !== undefined
          ? Number(specs.brix.toFixed(2))
          : b.brix,
      pesticidesTested: resolvedTested !== undefined ? resolvedTested : b.pesticidesTested,
      pesticides: cleanPesticides !== undefined ? cleanPesticides : b.pesticides,
      maxCapacityQty:
        specs?.maxCapacityQty === null
          ? undefined
          : specs?.maxCapacityQty !== undefined
          ? Number(specs.maxCapacityQty.toFixed(2))
          : b.maxCapacityQty,
      routingUpdatedAt: now,
      routingUpdatedByName: actor.name,
      docVersion: (b.docVersion ?? 1) + 1,
      updatedAt: now,
    };
  });

  const specSummaryParts: string[] = [];
  if (specs?.brix !== undefined && specs.brix !== null) specSummaryParts.push(`Brix: ${specs.brix}%`);
  if (resolvedTested !== undefined) {
    specSummaryParts.push(`المبيدات: ${cleanPesticides ? cleanPesticides.length : 0}`);
  }
  if (specs?.maxCapacityQty !== undefined && specs.maxCapacityQty !== null) {
    specSummaryParts.push(`الحد الأقصى: ${formatNumber(specs.maxCapacityQty)}`);
  }
  const specSuffix = specSummaryParts.length > 0 ? ` [${specSummaryParts.join(' · ')}]` : '';

  const refs = changedBatches.map((b) => b.batchCode).join(', ');
  const summary =
    changedBatches.length === 1
      ? `تغيير توجيه الباتش ${changedBatches[0].batchCode} من ${getBatchRouting(changedBatches[0])} إلى ${displayRouting}${specSuffix}${cleanNote ? ` — ملاحظة: ${cleanNote}` : ''}.`
      : `تعيين التوجيه (${displayRouting}) لعدد ${changedBatches.length} باتش: ${refs}${specSuffix}${cleanNote ? ` — ملاحظة: ${cleanNote}` : ''}.`;

  return {
    nextState: {
      ...state,
      batches: updatedBatches,
      auditLogs: appendAudit(
        state,
        actor,
        changedBatches.length === 1 ? 'تعديل توجيه ومواصفات باتش' : 'توجيه مجموعة باتشات',
        'batch',
        changedBatches.length === 1 ? changedBatches[0].batchCode : `${changedBatches.length} باتش`,
        summary
      ),
    },
    message:
      changedBatches.length === 1
        ? `تم تحديث الباتش ${changedBatches[0].batchCode} (${displayRouting}).`
        : `تم تحديث توجيه ${changedBatches.length} باتش إلى ${displayRouting}.`,
  };
}

export function computeBatchBalance(batch: Pick<BatchRecord, 'receivedQty' | 'manufacturedQty' | 'packagedQty'>): number {
  const base = batch.manufacturedQty > 0 ? batch.manufacturedQty : batch.receivedQty;
  return Math.max(0, Number((base - batch.packagedQty).toFixed(2)));
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDateAr(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function formatDateTimeAr(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ar-SA', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function toLocalDateInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayDateInputValue(): string {
  return toLocalDateInputValue(new Date().toISOString());
}

export function resolveOperationTimestamp(
  dateStr?: string,
  existingIso?: string
): { iso: string; dateKey: string; isChangedOrCustom: boolean; error?: string } {
  const todayKey = getTodayDateInputValue();
  const existingKey = existingIso ? toLocalDateInputValue(existingIso) : todayKey;
  const clean = (dateStr || '').trim();

  if (!clean) {
    return {
      iso: existingIso || new Date().toISOString(),
      dateKey: existingKey,
      isChangedOrCustom: false,
    };
  }

  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return {
      iso: existingIso || new Date().toISOString(),
      dateKey: existingKey,
      isChangedOrCustom: false,
      error: 'صيغة تاريخ العملية غير صالحة (المطلوب: YYYY-MM-DD).',
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    Number.isNaN(check.getTime()) ||
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return {
      iso: existingIso || new Date().toISOString(),
      dateKey: existingKey,
      isChangedOrCustom: false,
      error: 'تاريخ العملية المدخل غير صحيح.',
    };
  }

  if (existingIso) {
    if (clean === existingKey) {
      return { iso: existingIso, dateKey: existingKey, isChangedOrCustom: false };
    }
    const prev = new Date(existingIso);
    const merged = new Date(
      year,
      month - 1,
      day,
      Number.isNaN(prev.getTime()) ? 12 : prev.getHours(),
      Number.isNaN(prev.getTime()) ? 0 : prev.getMinutes(),
      Number.isNaN(prev.getTime()) ? 0 : prev.getSeconds(),
      0
    );
    return { iso: merged.toISOString(), dateKey: clean, isChangedOrCustom: true };
  }

  if (clean === todayKey) {
    return { iso: new Date().toISOString(), dateKey: todayKey, isChangedOrCustom: false };
  }

  return { iso: check.toISOString(), dateKey: clean, isChangedOrCustom: true };
}

function sortMovementsDesc(movements: StageMovement[]): StageMovement[] {
  return [...movements].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getDaysUntil(dateStr: string): number {
  const target = new Date(dateStr).getTime();
  const now = new Date().setHours(0, 0, 0, 0);
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
}

export const DEFAULT_GRADE_SUGGESTIONS = [
  'درجة أولى',
  'درجة ثانية',
  'درجة ثالثة',
  'عصير / فرز',
] as const;

export interface GradeBalanceSummary {
  grade: string;
  receivedQty: number;
  manufacturedQty: number;
  packagedQty: number;
  availableToPackageQty: number;
}

export function getUniqueGrades(movements: StageMovement[]): string[] {
  const set = new Set<string>(DEFAULT_GRADE_SUGGESTIONS);
  for (const mv of movements) {
    const g = mv.grade?.trim();
    if (g) set.add(g);
  }
  const defaults = new Set<string>(DEFAULT_GRADE_SUGGESTIONS);
  const extras = Array.from(set)
    .filter((g) => !defaults.has(g))
    .sort((a, b) => a.localeCompare(b, 'ar'));
  return [...DEFAULT_GRADE_SUGGESTIONS, ...extras];
}

export function getBatchGradeBalances(
  movements: StageMovement[],
  batchId: string
): GradeBalanceSummary[] {
  const map = new Map<
    string,
    { receivedQty: number; manufacturedQty: number; packagedQty: number }
  >();
  for (const mv of movements) {
    if (mv.batchId !== batchId) continue;
    const g = mv.grade?.trim();
    if (!g) continue;
    let entry = map.get(g);
    if (!entry) {
      entry = { receivedQty: 0, manufacturedQty: 0, packagedQty: 0 };
      map.set(g, entry);
    }
    if (mv.stage === 'receiving') {
      entry.receivedQty = Number((entry.receivedQty + mv.quantity).toFixed(2));
    } else if (mv.stage === 'manufacturing') {
      entry.manufacturedQty = Number((entry.manufacturedQty + mv.quantity).toFixed(2));
    } else if (mv.stage === 'packaging') {
      entry.packagedQty = Number((entry.packagedQty + mv.quantity).toFixed(2));
    }
  }
  const rank = new Map<string, number>(
    DEFAULT_GRADE_SUGGESTIONS.map((g, idx) => [g, idx])
  );
  return Array.from(map.entries())
    .map(([grade, entry]) => ({
      grade,
      receivedQty: entry.receivedQty,
      manufacturedQty: entry.manufacturedQty,
      packagedQty: entry.packagedQty,
      availableToPackageQty: Math.max(
        0,
        Number((entry.manufacturedQty - entry.packagedQty).toFixed(2))
      ),
    }))
    .sort((a, b) => {
      const ra = rank.get(a.grade) ?? 999;
      const rb = rank.get(b.grade) ?? 999;
      if (ra !== rb) return ra - rb;
      return a.grade.localeCompare(b.grade, 'ar');
    });
}

export const DEFAULT_ITEM_NATURE_SUGGESTIONS = [
  'حب',
  'شرائح',
  'مكعبات',
  'أنصاف',
  'بيوريه',
  'عصير',
  'مفروم',
  'مجمد',
] as const;

export interface NatureBalanceSummary {
  key: string;
  itemNature: string;
  grade: string;
  manufacturedQty: number;
  packagedQty: number;
  availableToPackageQty: number;
}

export function getUniqueItemNatures(movements: StageMovement[]): string[] {
  const set = new Set<string>(DEFAULT_ITEM_NATURE_SUGGESTIONS);
  for (const mv of movements) {
    const n = mv.itemNature?.trim();
    if (n) set.add(n);
  }
  const defaults = new Set<string>(DEFAULT_ITEM_NATURE_SUGGESTIONS);
  const extras = Array.from(set)
    .filter((n) => !defaults.has(n))
    .sort((a, b) => a.localeCompare(b, 'ar'));
  return [...DEFAULT_ITEM_NATURE_SUGGESTIONS, ...extras];
}

export function getBatchNatureBalances(
  movements: StageMovement[],
  batchId: string
): NatureBalanceSummary[] {
  const map = new Map<
    string,
    { itemNature: string; grade: string; manufacturedQty: number; packagedQty: number }
  >();
  for (const mv of movements) {
    if (mv.batchId !== batchId) continue;
    if (mv.stage !== 'manufacturing' && mv.stage !== 'packaging') continue;
    const n = mv.itemNature?.trim() || '';
    const g = mv.grade?.trim() || '';
    if (!n && !g) continue;
    const key = `${n.toLowerCase()}||${g.toLowerCase()}`;
    let entry = map.get(key);
    if (!entry) {
      entry = { itemNature: n, grade: g, manufacturedQty: 0, packagedQty: 0 };
      map.set(key, entry);
    }
    if (mv.stage === 'manufacturing') {
      entry.manufacturedQty = Number((entry.manufacturedQty + mv.quantity).toFixed(2));
    } else if (mv.stage === 'packaging') {
      entry.packagedQty = Number((entry.packagedQty + mv.quantity).toFixed(2));
    }
  }
  return Array.from(map.entries())
    .map(([key, entry]) => ({
      key,
      itemNature: entry.itemNature,
      grade: entry.grade,
      manufacturedQty: entry.manufacturedQty,
      packagedQty: entry.packagedQty,
      availableToPackageQty: Math.max(
        0,
        Number((entry.manufacturedQty - entry.packagedQty).toFixed(2))
      ),
    }))
    .sort((a, b) => {
      const natCmp = (a.itemNature || 'ي').localeCompare(b.itemNature || 'ي', 'ar');
      if (natCmp !== 0) return natCmp;
      return (a.grade || 'ي').localeCompare(b.grade || 'ي', 'ar');
    });
}

export function formatNatureGradeTag(itemNature?: string, grade?: string): string {
  const n = itemNature?.trim();
  const g = grade?.trim();
  if (n && g) return ` (${n} · ${g})`;
  if (n) return ` (${n})`;
  if (g) return ` (${g})`;
  return '';
}

export function normalizeArLabelKey(value?: string | null): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

export interface ItemNatureAnalyticsRow {
  key: string;
  itemId: string;
  itemName: string;
  itemSku: string;
  unit: string;
  itemNature: string;
  grade: string;
  batchCount: number;
  batchCodes: string[];
  manufacturingCount: number;
  packagingCount: number;
  manufacturedQty: number;
  packagedQty: number;
  remainingQty: number;
  fulfillmentPct: number;
  gradesBreakdown: string;
}

export function getItemNatureAnalytics(
  state: AppDatabaseState,
  options?: {
    itemId?: string;
    itemNature?: string;
    grade?: string;
    locationFilter?: string;
    splitByGrade?: boolean;
  }
): ItemNatureAnalyticsRow[] {
  const batchById = new Map(state.batches.map((b) => [b.id, b]));
  const itemById = new Map(state.items.map((i) => [i.id, i]));
  const locFilter = options?.locationFilter && options.locationFilter !== 'all' ? options.locationFilter : null;
  const itemFilter = options?.itemId && options.itemId !== 'all' ? options.itemId : null;
  const natureFilterKey =
    options?.itemNature && options.itemNature !== 'all' ? normalizeArLabelKey(options.itemNature) : null;
  const gradeFilterKey =
    options?.grade && options.grade !== 'all' ? normalizeArLabelKey(options.grade) : null;
  const splitByGrade = Boolean(options?.splitByGrade);

  const acc = new Map<
    string,
    {
      itemId: string;
      itemName: string;
      itemSku: string;
      unit: string;
      itemNature: string;
      grade: string;
      batchCodes: Set<string>;
      manufacturingCount: number;
      packagingCount: number;
      manufacturedQty: number;
      packagedQty: number;
      gradeTotals: Map<string, number>;
    }
  >();

  for (const mv of state.movements) {
    if (mv.stage !== 'manufacturing' && mv.stage !== 'packaging') continue;
    if (itemFilter && mv.itemId !== itemFilter) continue;
    if (locFilter && getMovementLocation(mv, batchById) !== locFilter) continue;
    const nat = mv.itemNature?.trim() || 'غير محدد';
    const grd = mv.grade?.trim() || 'بدون درجة';
    const natKey = normalizeArLabelKey(nat);
    const grdKey = normalizeArLabelKey(grd);
    if (natureFilterKey && natKey !== natureFilterKey) continue;
    if (gradeFilterKey && grdKey !== gradeFilterKey) continue;

    const item = itemById.get(mv.itemId);
    const key = splitByGrade
      ? `${mv.itemId}||${natKey}||${grdKey}`
      : `${mv.itemId}||${natKey}`;
    let row = acc.get(key);
    if (!row) {
      row = {
        itemId: mv.itemId,
        itemName: item?.name || 'صنف غير معروف',
        itemSku: item?.sku || '—',
        unit: item?.unit || mv.unit || '',
        itemNature: nat,
        grade: splitByGrade ? grd : '',
        batchCodes: new Set<string>(),
        manufacturingCount: 0,
        packagingCount: 0,
        manufacturedQty: 0,
        packagedQty: 0,
        gradeTotals: new Map<string, number>(),
      };
      acc.set(key, row);
    }
    row.batchCodes.add(mv.batchCode);
    if (mv.stage === 'manufacturing') {
      row.manufacturingCount += 1;
      row.manufacturedQty = Number((row.manufacturedQty + mv.quantity).toFixed(2));
      const g = mv.grade?.trim();
      if (g) {
        row.gradeTotals.set(g, Number(((row.gradeTotals.get(g) || 0) + mv.quantity).toFixed(2)));
      }
    } else {
      row.packagingCount += 1;
      row.packagedQty = Number((row.packagedQty + mv.quantity).toFixed(2));
    }
  }

  return Array.from(acc.entries())
    .map(([key, row]) => {
      const codes = Array.from(row.batchCodes).sort((a, b) => a.localeCompare(b, 'en'));
      const gradesBreakdown = Array.from(row.gradeTotals.entries())
        .map(([g, q]) => `${g}: ${formatNumber(q)}`)
        .join(' | ');
      const remainingQty = Math.max(0, Number((row.manufacturedQty - row.packagedQty).toFixed(2)));
      const fulfillmentPct =
        row.manufacturedQty > 0
          ? Math.min(100, Math.round((row.packagedQty / row.manufacturedQty) * 100))
          : 0;
      return {
        key,
        itemId: row.itemId,
        itemName: row.itemName,
        itemSku: row.itemSku,
        unit: row.unit,
        itemNature: row.itemNature,
        grade: row.grade,
        batchCount: codes.length,
        batchCodes: codes,
        manufacturingCount: row.manufacturingCount,
        packagingCount: row.packagingCount,
        manufacturedQty: row.manufacturedQty,
        packagedQty: row.packagedQty,
        remainingQty,
        fulfillmentPct,
        gradesBreakdown,
      };
    })
    .sort((a, b) => {
      const nameCmp = a.itemName.localeCompare(b.itemName, 'ar');
      if (nameCmp !== 0) return nameCmp;
      if (splitByGrade) {
        const natCmp = a.itemNature.localeCompare(b.itemNature, 'ar');
        if (natCmp !== 0) return natCmp;
        const grdCmp = a.grade.localeCompare(b.grade, 'ar');
        if (grdCmp !== 0) return grdCmp;
      }
      return b.manufacturedQty - a.manufacturedQty;
    });
}

export interface AddReceivingInput {
  itemId: string;
  batchCode: string;
  quantity: number;
  maxCapacityQty?: number;
  grade?: string;
  supplier: string;
  warehouseLocation: string;
  referenceNo?: string;
  shift: 'صباحية' | 'مسائية' | 'ليلية';
  productionDate: string;
  expiryDate: string;
  operationDate?: string;
  notes?: string;
}

export interface AddManufacturingInput {
  batchId: string;
  quantity: number;
  itemNature?: string;
  grade?: string;
  location?: string;
  lineName: string;
  shift: 'صباحية' | 'مسائية' | 'ليلية';
  operationDate?: string;
  notes?: string;
}

export interface AddPackagingInput {
  batchId: string;
  workOrderCode: string;
  quantity: number;
  itemNature?: string;
  grade?: string;
  location?: string;
  lineName: string;
  shift: 'صباحية' | 'مسائية' | 'ليلية';
  operationDate?: string;
  notes?: string;
}

export interface UpdateMovementInput {
  quantity: number;
  targetBatchId?: string;
  itemNature?: string;
  grade?: string;
  location?: string;
  workOrderCode?: string;
  lineName?: string;
  shift?: 'صباحية' | 'مسائية' | 'ليلية';
  referenceNo?: string;
  operationDate?: string;
  notes?: string;
}

export interface ServiceResult {
  nextState: AppDatabaseState;
  error?: string;
  message?: string;
}

export function recordReceiving(
  state: AppDatabaseState,
  actor: AppUser,
  input: AddReceivingInput
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'create_receiving')) {
    return { nextState: state, error: 'ليس لديك صلاحية تسجيل الاستلام.' };
  }
  const item = state.items.find((i) => i.id === input.itemId);
  if (!item) return { nextState: state, error: 'الصنف المختار غير موجود.' };
  if (input.quantity <= 0) return { nextState: state, error: 'يجب أن تكون الكمية المستلمة أكبر من صفر.' };
  const cleanCode = input.batchCode.trim().toUpperCase();
  if (!cleanCode) return { nextState: state, error: 'يرجى إدخال رقم الباتش.' };

  if (input.maxCapacityQty !== undefined) {
    if (!hasPermission(actor, state.rolePermissions, 'manage_batch_max_limit')) {
      return { nextState: state, error: 'ليس لديك صلاحية تحديد أو تعديل الحد الأقصى للباتش.' };
    }
    if (!Number.isFinite(input.maxCapacityQty) || input.maxCapacityQty <= 0) {
      return { nextState: state, error: 'الحد الأقصى للباتش يجب أن يكون أكبر من صفر.' };
    }
  }

  const opDate = resolveOperationTimestamp(input.operationDate);
  if (opDate.error) {
    return { nextState: state, error: opDate.error };
  }
  if (opDate.isChangedOrCustom && !hasPermission(actor, state.rolePermissions, 'edit_operation_date')) {
    return { nextState: state, error: 'ليس لديك صلاحية تحديد تاريخ مخصص للعملية (غير تاريخ اليوم).' };
  }

  const existing = state.batches.find((b) => b.batchCode.toUpperCase() === cleanCode);
  const now = new Date().toISOString();
  const cleanMax = input.maxCapacityQty !== undefined ? Number(input.maxCapacityQty.toFixed(2)) : undefined;

  let updatedBatches: BatchRecord[];
  let batchId: string;

  if (existing) {
    if (existing.itemId !== input.itemId) {
      return { nextState: state, error: 'رقم الباتش مستخدم بالفعل لصنف آخر.' };
    }
    const effectiveMax = cleanMax ?? existing.maxCapacityQty;
    const newRec = Number((existing.receivedQty + input.quantity).toFixed(2));
    if (effectiveMax !== undefined && newRec > effectiveMax) {
      const remToFill = Math.max(0, Number((effectiveMax - existing.receivedQty).toFixed(2)));
      return {
        nextState: state,
        error: `الكمية تتجاوز الحد الأقصى للباتش (${formatNumber(effectiveMax)} ${item.unit}). المتبقي لإتمام الحد الأقصى: ${formatNumber(remToFill)} ${item.unit}.`,
      };
    }
    batchId = existing.id;
    updatedBatches = state.batches.map((b) =>
      b.id === existing.id
        ? {
            ...b,
            receivedQty: newRec,
            maxCapacityQty: effectiveMax,
            remainingQty: computeBatchBalance({ ...b, receivedQty: newRec }),
            warehouseLocation: input.warehouseLocation.trim() || b.warehouseLocation,
            updatedAt: now,
          }
        : b
    );
  } else {
    if (cleanMax !== undefined && input.quantity > cleanMax) {
      return {
        nextState: state,
        error: `الكمية المستلمة (${formatNumber(input.quantity)} ${item.unit}) تتجاوز الحد الأقصى المحدد للباتش (${formatNumber(cleanMax)} ${item.unit}).`,
      };
    }
    batchId = createId('bth');
    const newBatch: BatchRecord = {
      id: batchId,
      batchCode: cleanCode,
      itemId: input.itemId,
      supplier: input.supplier.trim() || 'مورد معتمد',
      warehouseLocation: input.warehouseLocation.trim() || 'منطقة الاستلام الرئيسية',
      receivedQty: input.quantity,
      manufacturedQty: 0,
      packagedQty: 0,
      remainingQty: input.quantity,
      maxCapacityQty: cleanMax,
      status: 'received',
      productionDate: input.productionDate,
      expiryDate: input.expiryDate,
      createdAt: now,
      updatedAt: now,
    };
    updatedBatches = [newBatch, ...state.batches];
  }

  const resolvedLocation =
    input.warehouseLocation.trim() || existing?.warehouseLocation || 'منطقة الاستلام الرئيسية';
  const cleanGrade = input.grade?.trim() || undefined;

  const movement: StageMovement = {
    id: createId('mv'),
    batchId,
    batchCode: cleanCode,
    itemId: item.id,
    stage: 'receiving',
    quantity: input.quantity,
    unit: item.unit,
    grade: cleanGrade,
    location: resolvedLocation,
    referenceNo: input.referenceNo?.trim() || undefined,
    shift: input.shift,
    notes: input.notes?.trim() || undefined,
    performedById: actor.id,
    performedByName: actor.name,
    performedByRole: actor.role,
    createdAt: opDate.iso,
  };

  const nextState: AppDatabaseState = {
    ...state,
    batches: updatedBatches,
    movements: sortMovementsDesc([movement, ...state.movements]),
    auditLogs: appendAudit(
      state,
      actor,
      existing ? 'إضافة كمية مستلمة لباتش قائم' : 'تسجيل استلام باتش جديد',
      'batch',
      cleanCode,
      `استلام ${formatNumber(input.quantity)} ${item.unit} من ${item.name}${cleanGrade ? ` (${cleanGrade})` : ''} (${input.supplier || 'مورد معتمد'}) — الموقع: ${resolvedLocation}${opDate.isChangedOrCustom ? ` — تاريخ العملية: ${opDate.dateKey}` : ''}.`
    ),
  };

  return { nextState, message: `تم تسجيل استلام ${formatNumber(input.quantity)} ${item.unit}${cleanGrade ? ` (${cleanGrade})` : ''} للباتش ${cleanCode}.` };
}

export function recordManufacturing(
  state: AppDatabaseState,
  actor: AppUser,
  input: AddManufacturingInput
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'create_manufacturing')) {
    return { nextState: state, error: 'ليس لديك صلاحية تسجيل التصنيع.' };
  }
  const batch = state.batches.find((b) => b.id === input.batchId);
  if (!batch) return { nextState: state, error: 'الباتش المحدد غير موجود.' };
  if (batch.status === 'on_hold') {
    return { nextState: state, error: 'هذا الباتش موقوف للجودة ولا يمكن التصنيع عليه إلا بعد تحريره من المشرف العام.' };
  }
  const item = state.items.find((i) => i.id === batch.itemId);
  if (!item) return { nextState: state, error: 'الصنف المرتبط غير موجود.' };
  if (input.quantity <= 0) return { nextState: state, error: 'يجب أن تكون الكمية المصنعة أكبر من صفر.' };

  const opDate = resolveOperationTimestamp(input.operationDate);
  if (opDate.error) {
    return { nextState: state, error: opDate.error };
  }
  if (opDate.isChangedOrCustom && !hasPermission(actor, state.rolePermissions, 'edit_operation_date')) {
    return { nextState: state, error: 'ليس لديك صلاحية تحديد تاريخ مخصص للعملية (غير تاريخ اليوم).' };
  }

  const newManufactured = Number((batch.manufacturedQty + input.quantity).toFixed(2));
  const variance = Number((newManufactured - batch.receivedQty).toFixed(2));
  const now = new Date().toISOString();

  const updatedBatches = state.batches.map((b) => {
    if (b.id !== batch.id) return b;
    const rem = computeBatchBalance({ ...b, manufacturedQty: newManufactured });
    const status: BatchRecord['status'] =
      b.packagedQty >= newManufactured && newManufactured > 0
        ? 'completed'
        : b.packagedQty > 0
        ? 'packaging'
        : 'manufacturing';
    return {
      ...b,
      manufacturedQty: newManufactured,
      remainingQty: rem,
      status,
      updatedAt: now,
    };
  });

  const resolvedLocation = input.location?.trim() || batch.warehouseLocation || 'الموقع الرئيسي';
  const cleanNature = input.itemNature?.trim() || undefined;
  const cleanGrade = input.grade?.trim() || undefined;
  const tag = formatNatureGradeTag(cleanNature, cleanGrade);

  const movement: StageMovement = {
    id: createId('mv'),
    batchId: batch.id,
    batchCode: batch.batchCode,
    itemId: item.id,
    stage: 'manufacturing',
    quantity: input.quantity,
    unit: item.unit,
    itemNature: cleanNature,
    grade: cleanGrade,
    location: resolvedLocation,
    lineName: input.lineName.trim() || 'خط التصنيع الرئيسي',
    shift: input.shift,
    varianceQty: variance,
    notes: input.notes?.trim() || undefined,
    performedById: actor.id,
    performedByName: actor.name,
    performedByRole: actor.role,
    createdAt: opDate.iso,
  };

  // Auto-flag excessive yield variance (> 5% loss or > 2% overage) for Supervisor oversight
  const varianceRatio = batch.receivedQty > 0 ? Math.abs(variance) / batch.receivedQty : 0;
  let nextIssues = state.issues;
  if (newManufactured > batch.receivedQty * 1.02 || (batch.receivedQty > 0 && newManufactured < batch.receivedQty * 0.9 && varianceRatio >= 0.1)) {
    const autoIssue: WorkflowIssue = {
      id: createId('iss'),
      batchId: batch.id,
      batchCode: batch.batchCode,
      title:
        newManufactured > batch.receivedQty
          ? `تجاوز الكمية المصنعة عن المستلمة (${batch.batchCode})`
          : `فارق تصنيع مرتفع في الباتش (${batch.batchCode})`,
      description: `الكمية المستلمة: ${formatNumber(batch.receivedQty)} ${item.unit} · إجمالي المصنع: ${formatNumber(newManufactured)} ${item.unit}. يرجى مراجعة مهندس التصنيع.`,
      severity: newManufactured > batch.receivedQty ? 'high' : 'medium',
      status: 'open',
      reportedByName: 'نظام الرقابة الآلي',
      reportedByRole: 'general_supervisor',
      createdAt: now,
    };
    nextIssues = [autoIssue, ...state.issues];
  }

  const nextState: AppDatabaseState = {
    ...state,
    batches: updatedBatches,
    movements: sortMovementsDesc([movement, ...state.movements]),
    issues: nextIssues,
    auditLogs: appendAudit(
      state,
      actor,
      'تسجيل كمية مصنعة',
      'movement',
      batch.batchCode,
      `تصنيع ${formatNumber(input.quantity)} ${item.unit} من ${item.name}${tag} على ${input.lineName || 'خط التصنيع الرئيسي'} — الموقع: ${resolvedLocation}${opDate.isChangedOrCustom ? ` — تاريخ العملية: ${opDate.dateKey}` : ''}.`
    ),
  };

  return { nextState, message: `تم تسجيل تصنيع ${formatNumber(input.quantity)} ${item.unit}${tag} للباتش ${batch.batchCode}.` };
}

export function recordPackaging(
  state: AppDatabaseState,
  actor: AppUser,
  input: AddPackagingInput
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'create_packaging')) {
    return { nextState: state, error: 'ليس لديك صلاحية صرف وتعبئة الباتشات.' };
  }
  const batch = state.batches.find((b) => b.id === input.batchId);
  if (!batch) return { nextState: state, error: 'الباتش المحدد غير موجود.' };
  if (batch.status === 'on_hold') {
    return { nextState: state, error: 'محظور أمنياً: هذا الباتش موقوف للجودة حالياً.' };
  }
  if (batch.manufacturedQty <= 0) {
    return { nextState: state, error: 'لا يمكن الصرف قبل تسجيل الكمية المصنعة من مهندس التصنيع.' };
  }
  const item = state.items.find((i) => i.id === batch.itemId);
  if (!item) return { nextState: state, error: 'الصنف غير موجود.' };
  if (input.quantity <= 0) return { nextState: state, error: 'يجب أن تكون الكمية المنصرفة أكبر من صفر.' };

  const available = Number((batch.manufacturedQty - batch.packagedQty).toFixed(2));
  if (input.quantity > available) {
    return {
      nextState: state,
      error: `الكمية المطلوبة (${formatNumber(input.quantity)} ${item.unit}) تتجاوز الرصيد المتاح للتعبئة (${formatNumber(available)} ${item.unit}).`,
    };
  }

  const cleanNature = input.itemNature?.trim() || undefined;
  const cleanGrade = input.grade?.trim() || undefined;
  const pkgTag = formatNatureGradeTag(cleanNature, cleanGrade);
  const natureBalances = getBatchNatureBalances(state.movements, batch.id);
  const hasNatureMfg = natureBalances.some((n) => n.itemNature && n.manufacturedQty > 0);
  if (cleanNature && hasNatureMfg) {
    const matchedRows = natureBalances.filter(
      (n) =>
        n.itemNature.toLowerCase() === cleanNature.toLowerCase() &&
        (!cleanGrade || n.grade.toLowerCase() === cleanGrade.toLowerCase())
    );
    const totalMfg = Number(matchedRows.reduce((s, r) => s + r.manufacturedQty, 0).toFixed(2));
    const totalPkg = Number(matchedRows.reduce((s, r) => s + r.packagedQty, 0).toFixed(2));
    const comboAvail = Math.max(0, Number((totalMfg - totalPkg).toFixed(2)));
    if (input.quantity > comboAvail) {
      return {
        nextState: state,
        error: `الكمية المطلوبة لـ${pkgTag} هي ${formatNumber(input.quantity)} ${item.unit} وتتجاوز الرصيد المصنّع المتاح لها (${formatNumber(comboAvail)} ${item.unit}).`,
      };
    }
  } else if (cleanGrade) {
    const gradeBalances = getBatchGradeBalances(state.movements, batch.id);
    const hasGradedMfg = gradeBalances.some((g) => g.manufacturedQty > 0);
    if (hasGradedMfg) {
      const targetGrade = gradeBalances.find((g) => g.grade === cleanGrade);
      const gradeAvail = targetGrade?.availableToPackageQty ?? 0;
      if (input.quantity > gradeAvail) {
        return {
          nextState: state,
          error: `الكمية المطلوبة للدرجة (${cleanGrade}) هي ${formatNumber(input.quantity)} ${item.unit} وتتجاوز الرصيد المصنّع المتاح لها (${formatNumber(gradeAvail)} ${item.unit}).`,
        };
      }
    }
  }

  const woCode = input.workOrderCode.trim().toUpperCase();
  if (!woCode) return { nextState: state, error: 'يجب ربط عملية الصرف برقم أمر الشغل.' };

  const opDate = resolveOperationTimestamp(input.operationDate);
  if (opDate.error) {
    return { nextState: state, error: opDate.error };
  }
  if (opDate.isChangedOrCustom && !hasPermission(actor, state.rolePermissions, 'edit_operation_date')) {
    return { nextState: state, error: 'ليس لديك صلاحية تحديد تاريخ مخصص للعملية (غير تاريخ اليوم).' };
  }

  const now = new Date().toISOString();
  const newPackaged = Number((batch.packagedQty + input.quantity).toFixed(2));
  const newRemaining = Number((batch.manufacturedQty - newPackaged).toFixed(2));

  const updatedBatches = state.batches.map((b) =>
    b.id === batch.id
      ? {
          ...b,
          packagedQty: newPackaged,
          remainingQty: newRemaining,
          status: newRemaining <= 0 ? ('completed' as const) : ('packaging' as const),
          updatedAt: now,
        }
      : b
  );

  // Update matching work order or auto-create if new code entered
  const existingWo = state.workOrders.find((w) => w.orderCode.toUpperCase() === woCode);
  let updatedWorkOrders: WorkOrder[];
  if (existingWo) {
    updatedWorkOrders = state.workOrders.map((w) => {
      if (w.id !== existingWo.id) return w;
      const fulfilled = Number((w.fulfilledQty + input.quantity).toFixed(2));
      return {
        ...w,
        fulfilledQty: fulfilled,
        status: fulfilled >= w.targetQty ? 'completed' : 'in_progress',
      };
    });
  } else {
    updatedWorkOrders = [
      {
        id: createId('wo'),
        orderCode: woCode,
        itemId: item.id,
        targetQty: input.quantity,
        fulfilledQty: input.quantity,
        customerOrLine: input.lineName || 'خط التعبئة المباشر',
        dueDate: now.slice(0, 10),
        status: 'in_progress',
        createdAt: now,
      },
      ...state.workOrders,
    ];
  }

  const resolvedLocation = input.location?.trim() || batch.warehouseLocation || 'الموقع الرئيسي';

  const movement: StageMovement = {
    id: createId('mv'),
    batchId: batch.id,
    batchCode: batch.batchCode,
    itemId: item.id,
    stage: 'packaging',
    quantity: input.quantity,
    unit: item.unit,
    itemNature: cleanNature,
    grade: cleanGrade,
    location: resolvedLocation,
    workOrderCode: woCode,
    lineName: input.lineName.trim() || 'خط التعبئة الرئيسي',
    shift: input.shift,
    notes: input.notes?.trim() || undefined,
    performedById: actor.id,
    performedByName: actor.name,
    performedByRole: actor.role,
    createdAt: opDate.iso,
  };

  const nextState: AppDatabaseState = {
    ...state,
    batches: updatedBatches,
    workOrders: updatedWorkOrders,
    movements: sortMovementsDesc([movement, ...state.movements]),
    auditLogs: appendAudit(
      state,
      actor,
      'صرف باتش وربط بأمر شغل',
      'movement',
      `${batch.batchCode} / ${woCode}`,
      `صرف ${formatNumber(input.quantity)} ${item.unit} من ${item.name}${pkgTag} لأمر الشغل ${woCode} — الموقع: ${resolvedLocation}${opDate.isChangedOrCustom ? ` — تاريخ العملية: ${opDate.dateKey}` : ''}. المتبقي: ${formatNumber(newRemaining)} ${item.unit}.`
    ),
  };

  return {
    nextState,
    message: `تم صرف ${formatNumber(input.quantity)} ${item.unit}${pkgTag} وربطها بأمر الشغل ${woCode}.`,
  };
}

export function generateNextItemSku(items: ItemCatalog[], prefix = 'ITM'): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ITM';
  const pattern = new RegExp(`^${cleanPrefix}-(\\d+)$`, 'i');
  const existing = new Set(items.map((i) => i.sku.trim().toUpperCase()));

  let maxNum = 0;
  for (const item of items) {
    const match = item.sku.trim().match(pattern);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }

  let nextNum = maxNum + 1;
  let candidate = `${cleanPrefix}-${String(nextNum).padStart(3, '0')}`;
  while (existing.has(candidate)) {
    nextNum += 1;
    candidate = `${cleanPrefix}-${String(nextNum).padStart(3, '0')}`;
  }
  return candidate;
}

export function createCatalogItem(
  state: AppDatabaseState,
  actor: AppUser,
  item: Omit<ItemCatalog, 'id' | 'createdAt'>
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'create_item')) {
    return { nextState: state, error: 'ليس لديك صلاحية إضافة أصناف جديدة.' };
  }
  if (!item.name.trim()) {
    return { nextState: state, error: 'يرجى إدخال اسم الصنف.' };
  }
  const cleanSku = item.sku.trim().toUpperCase() || generateNextItemSku(state.items);
  if (state.items.some((i) => i.sku.toUpperCase() === cleanSku)) {
    return { nextState: state, error: 'رمز الصنف مسجل مسبقاً.' };
  }
  const newItem: ItemCatalog = {
    ...item,
    id: createId('itm'),
    sku: cleanSku,
    name: item.name.trim(),
    createdAt: new Date().toISOString(),
  };
  return {
    nextState: {
      ...state,
      items: [newItem, ...state.items],
      auditLogs: appendAudit(state, actor, 'إضافة صنف جديد', 'item', cleanSku, `إضافة الصنف: ${newItem.name} (${newItem.unit}).`),
    },
    message: `تم إضافة الصنف ${newItem.name} بكود تلقائي ${cleanSku}.`,
  };
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function getBatchValue(state: AppDatabaseState, batch: BatchRecord, basis: 'remaining' | 'received' = 'remaining'): number {
  const item = state.items.find((i) => i.id === batch.itemId);
  const unitCost = item?.unitCost ?? 0;
  const qty = basis === 'remaining' ? batch.remainingQty : batch.receivedQty;
  return Number((qty * unitCost).toFixed(2));
}

export function getBatchFreeQty(batch: BatchRecord): number {
  const allocated = batch.allocatedQty ?? 0;
  return Math.max(0, Number((batch.remainingQty - allocated).toFixed(2)));
}

export function getBatchWaitingDays(batch: BatchRecord): number {
  if (getBatchRouting(batch) !== DEFAULT_ROUTING) return 0;
  const ref = new Date(batch.routingUpdatedAt || batch.createdAt).getTime();
  return Math.max(0, Math.floor((Date.now() - ref) / (1000 * 60 * 60 * 24)));
}

export function updateItemUnitCost(
  state: AppDatabaseState,
  actor: AppUser,
  itemId: string,
  unitCost: number
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'view_financial_impact')) {
    return { nextState: state, error: 'ليس لديك صلاحية تعديل تكلفة الوحدة.' };
  }
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { nextState: state, error: 'الصنف غير موجود.' };
  const cleanCost = Math.max(0, Number(unitCost.toFixed(2)));
  return {
    nextState: {
      ...state,
      items: state.items.map((i) => (i.id === itemId ? { ...i, unitCost: cleanCost } : i)),
      auditLogs: appendAudit(state, actor, 'تحديث تكلفة الوحدة', 'item', item.sku, `${item.name}: ${formatCurrency(cleanCost)} للوحدة`),
    },
    message: `تم تحديث التكلفة التقديرية للصنف ${item.name}.`,
  };
}

export function updateItemName(
  state: AppDatabaseState,
  actor: AppUser,
  itemId: string,
  rawNewName: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'edit_item_name')) {
    return { nextState: state, error: 'ليس لديك صلاحية تعديل اسم الصنف.' };
  }
  const item = state.items.find((i) => i.id === itemId);
  if (!item) return { nextState: state, error: 'الصنف غير موجود.' };
  const cleanName = rawNewName.trim().replace(/\s+/g, ' ');
  if (!cleanName) return { nextState: state, error: 'يرجى إدخال اسم صالح للصنف.' };
  if (cleanName === item.name.trim()) {
    return { nextState: state, message: 'لم يتم تغيير اسم الصنف.' };
  }
  return {
    nextState: {
      ...state,
      items: state.items.map((i) => (i.id === itemId ? { ...i, name: cleanName } : i)),
      auditLogs: appendAudit(
        state,
        actor,
        'تعديل اسم الصنف',
        'item',
        item.sku,
        `تم تغيير اسم الصنف من "${item.name}" إلى "${cleanName}".`
      ),
    },
    message: `تم تحديث اسم الصنف إلى "${cleanName}".`,
  };
}

export function checkNatureGradePackagingBalance(
  movements: StageMovement[],
  batchId: string,
  unitLabel: string,
  batchCode: string
): string | null {
  const natureBalances = getBatchNatureBalances(movements, batchId);
  const hasNatureMfg = natureBalances.some((n) => n.itemNature && n.manufacturedQty > 0);
  if (hasNatureMfg) {
    for (const row of natureBalances) {
      if (row.packagedQty > row.manufacturedQty) {
        const tag = formatNatureGradeTag(row.itemNature || undefined, row.grade || undefined);
        return `الكمية المعبأة لـ${tag} في الباتش ${batchCode} (${formatNumber(row.packagedQty)} ${unitLabel}) تتجاوز المصنّع لها (${formatNumber(row.manufacturedQty)} ${unitLabel}) — عدّل مرحلة التصنيع أو التعبئة أولاً.`;
      }
    }
    return null;
  }

  const gradeBalances = getBatchGradeBalances(movements, batchId);
  const hasGradedMfg = gradeBalances.some((g) => g.manufacturedQty > 0);
  if (hasGradedMfg) {
    for (const row of gradeBalances) {
      if (row.packagedQty > row.manufacturedQty) {
        return `الكمية المعبأة للدرجة (${row.grade}) في الباتش ${batchCode} (${formatNumber(row.packagedQty)} ${unitLabel}) تتجاوز المصنّع لها (${formatNumber(row.manufacturedQty)} ${unitLabel}) — عدّل مرحلة التصنيع أو التعبئة أولاً.`;
      }
    }
  }
  return null;
}

function deriveBatchStatusAfterEdit(
  currentStatus: BatchRecord['status'],
  nextMfg: number,
  nextPkg: number
): BatchRecord['status'] {
  if (currentStatus === 'on_hold') return 'on_hold';
  if (nextMfg > 0 && nextPkg >= nextMfg) return 'completed';
  if (nextPkg > 0) return 'packaging';
  if (nextMfg > 0) return 'manufacturing';
  return 'received';
}

export function updateStageMovement(
  state: AppDatabaseState,
  actor: AppUser,
  movementId: string,
  input: UpdateMovementInput
): ServiceResult {
  const canEditOps = hasPermission(actor, state.rolePermissions, 'edit_operations');
  const canEditDate = hasPermission(actor, state.rolePermissions, 'edit_operation_date');
  if (!canEditOps && !canEditDate) {
    return { nextState: state, error: 'ليس لديك صلاحية تعديل العمليات أو تاريخها.' };
  }
  const oldMv = state.movements.find((m) => m.id === movementId);
  if (!oldMv) return { nextState: state, error: 'العملية المحددة غير موجودة.' };

  const sourceBatch = state.batches.find((b) => b.id === oldMv.batchId);
  if (!sourceBatch) return { nextState: state, error: 'الباتش المرتبط بهذه العملية غير موجود.' };

  const resolvedTargetBatchId = input.targetBatchId?.trim() || oldMv.batchId;
  const isMovingBatch = resolvedTargetBatchId !== oldMv.batchId;
  const targetBatch = isMovingBatch
    ? state.batches.find((b) => b.id === resolvedTargetBatchId)
    : sourceBatch;
  if (!targetBatch) {
    return { nextState: state, error: 'الباتش الهدف المختار غير موجود.' };
  }

  const sourceItem = state.items.find((i) => i.id === sourceBatch.itemId);
  const targetItem = state.items.find((i) => i.id === targetBatch.itemId);
  const srcUnit = sourceItem?.unit || oldMv.unit || '';
  const tgtUnit = targetItem?.unit || oldMv.unit || '';

  const opDate = resolveOperationTimestamp(input.operationDate, oldMv.createdAt);
  if (opDate.error) {
    return { nextState: state, error: opDate.error };
  }
  if (opDate.isChangedOrCustom && !canEditDate) {
    return { nextState: state, error: 'ليس لديك صلاحية تعديل تاريخ العملية.' };
  }

  const cleanQty = Number(Number(input.quantity).toFixed(2));
  if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
    return { nextState: state, error: 'يجب أن تكون الكمية أكبر من صفر.' };
  }

  const delta = Number((cleanQty - oldMv.quantity).toFixed(2));
  const cleanNature =
    input.itemNature !== undefined ? input.itemNature.trim() || undefined : oldMv.itemNature;
  const cleanGrade = input.grade !== undefined ? input.grade.trim() || undefined : oldMv.grade;
  const cleanLocation =
    input.location !== undefined
      ? input.location.trim() || targetBatch.warehouseLocation
      : isMovingBatch
      ? targetBatch.warehouseLocation
      : oldMv.location;
  const cleanLine = input.lineName !== undefined ? input.lineName.trim() || undefined : oldMv.lineName;
  const cleanShift = input.shift !== undefined ? input.shift : oldMv.shift;
  const cleanRef = input.referenceNo !== undefined ? input.referenceNo.trim() || undefined : oldMv.referenceNo;
  const cleanNotes = input.notes !== undefined ? input.notes.trim() || undefined : oldMv.notes;
  const cleanWo =
    oldMv.stage === 'packaging'
      ? (input.workOrderCode !== undefined ? input.workOrderCode : oldMv.workOrderCode || '')
          .trim()
          .toUpperCase()
      : oldMv.workOrderCode;

  const hasOperationalChanges =
    isMovingBatch ||
    cleanQty !== oldMv.quantity ||
    (cleanNature || '') !== (oldMv.itemNature || '') ||
    (cleanGrade || '') !== (oldMv.grade || '') ||
    (cleanLocation || '') !== (oldMv.location || '') ||
    (oldMv.stage === 'packaging' && (cleanWo || '') !== (oldMv.workOrderCode || '')) ||
    (cleanLine || '') !== (oldMv.lineName || '') ||
    (cleanShift || '') !== (oldMv.shift || '') ||
    (cleanRef || '') !== (oldMv.referenceNo || '') ||
    (cleanNotes || '') !== (oldMv.notes || '');

  if (hasOperationalChanges && !canEditOps) {
    return { nextState: state, error: 'ليس لديك صلاحية تعديل بيانات العملية أو تغيير الباتش؛ يمكنك تعديل التاريخ فقط.' };
  }

  if (oldMv.stage === 'packaging' && !cleanWo) {
    return { nextState: state, error: 'يجب ربط عملية التعبئة برقم أمر الشغل.' };
  }

  const now = new Date().toISOString();
  const updatedMovement: StageMovement = {
    ...oldMv,
    batchId: targetBatch.id,
    batchCode: targetBatch.batchCode,
    itemId: targetBatch.itemId,
    unit: tgtUnit || oldMv.unit,
    quantity: cleanQty,
    itemNature: cleanNature,
    grade: cleanGrade,
    location: cleanLocation,
    workOrderCode: cleanWo,
    lineName: cleanLine,
    shift: cleanShift,
    referenceNo: cleanRef,
    notes: cleanNotes,
    createdAt: opDate.iso,
  };

  const simulatedMovements = state.movements.map((m) => (m.id === oldMv.id ? updatedMovement : m));
  const nextBatchesMap = new Map<string, BatchRecord>();

  if (!isMovingBatch) {
    const nextRec =
      oldMv.stage === 'receiving' ? Number((sourceBatch.receivedQty + delta).toFixed(2)) : sourceBatch.receivedQty;
    const nextMfg =
      oldMv.stage === 'manufacturing'
        ? Number((sourceBatch.manufacturedQty + delta).toFixed(2))
        : sourceBatch.manufacturedQty;
    const nextPkg =
      oldMv.stage === 'packaging' ? Number((sourceBatch.packagedQty + delta).toFixed(2)) : sourceBatch.packagedQty;

    if (nextRec < 0 || nextMfg < 0 || nextPkg < 0) {
      return { nextState: state, error: 'التعديل يؤدي إلى رصيد سالب للباتش.' };
    }

    if (oldMv.stage === 'receiving') {
      if (sourceBatch.maxCapacityQty !== undefined && nextRec > sourceBatch.maxCapacityQty) {
        return {
          nextState: state,
          error: `إجمالي المستلم (${formatNumber(nextRec)} ${srcUnit}) يتجاوز الحد الأقصى للباتش (${formatNumber(sourceBatch.maxCapacityQty)} ${srcUnit}).`,
        };
      }
      if (nextRec < sourceBatch.manufacturedQty) {
        return {
          nextState: state,
          error: `لا يمكن تقليل الاستلام إلى ${formatNumber(nextRec)} ${srcUnit} لأن هناك كمية مصنّعة (${formatNumber(sourceBatch.manufacturedQty)} ${srcUnit}) مسجلة بالفعل — عدّل مرحلة التصنيع أولاً.`,
        };
      }
      if (nextRec < sourceBatch.packagedQty) {
        return {
          nextState: state,
          error: `لا يمكن تقليل الاستلام إلى ${formatNumber(nextRec)} ${srcUnit} لأن هناك كمية معبأة (${formatNumber(sourceBatch.packagedQty)} ${srcUnit}) — عدّل المراحل اللاحقة أولاً.`,
        };
      }
    }

    if (oldMv.stage === 'manufacturing') {
      if (sourceBatch.receivedQty <= 0) {
        return {
          nextState: state,
          error: `لا يمكن تعديل مرحلة التصنيع لعدم وجود استلام مسجل على الباتش ${sourceBatch.batchCode} — عدّل أو سجّل مرحلة الاستلام أولاً.`,
        };
      }
      if (nextMfg < nextPkg) {
        return {
          nextState: state,
          error: `إجمالي التصنيع بعد التعديل (${formatNumber(nextMfg)} ${srcUnit}) أقل من الكمية المعبأة بالفعل (${formatNumber(nextPkg)} ${srcUnit}) — عدّل مرحلة التعبئة أولاً.`,
        };
      }
      const comboErr = checkNatureGradePackagingBalance(
        simulatedMovements,
        sourceBatch.id,
        srcUnit,
        sourceBatch.batchCode
      );
      if (comboErr) return { nextState: state, error: comboErr };
    }

    if (oldMv.stage === 'packaging') {
      if (sourceBatch.receivedQty <= 0 || sourceBatch.manufacturedQty <= 0) {
        return {
          nextState: state,
          error: `لا يمكن تعديل التعبئة لعدم اكتمال المراحل السابقة (الاستلام والتصنيع) للباتش ${sourceBatch.batchCode} — عدّل المراحل السابقة أولاً.`,
        };
      }
      if (nextPkg > nextMfg) {
        return {
          nextState: state,
          error: `إجمالي التعبئة بعد التعديل (${formatNumber(nextPkg)} ${srcUnit}) يتجاوز الكمية المصنّعة (${formatNumber(nextMfg)} ${srcUnit}) — عدّل مرحلة التصنيع أولاً.`,
        };
      }
      const comboErr = checkNatureGradePackagingBalance(
        simulatedMovements,
        sourceBatch.id,
        srcUnit,
        sourceBatch.batchCode
      );
      if (comboErr) return { nextState: state, error: comboErr };
    }

    updatedMovement.varianceQty =
      oldMv.stage === 'manufacturing'
        ? Number((nextMfg - nextRec).toFixed(2))
        : oldMv.varianceQty;

    nextBatchesMap.set(sourceBatch.id, {
      ...sourceBatch,
      receivedQty: nextRec,
      manufacturedQty: nextMfg,
      packagedQty: nextPkg,
      remainingQty: computeBatchBalance({
        receivedQty: nextRec,
        manufacturedQty: nextMfg,
        packagedQty: nextPkg,
      }),
      status: deriveBatchStatusAfterEdit(sourceBatch.status, nextMfg, nextPkg),
      warehouseLocation:
        oldMv.stage === 'receiving' && cleanLocation ? cleanLocation : sourceBatch.warehouseLocation,
      docVersion: (sourceBatch.docVersion ?? 1) + 1,
      updatedAt: now,
    });
  } else {
    // Transferring movement from sourceBatch -> targetBatch with strict stage-chain guards
    if (targetBatch.status === 'on_hold') {
      return {
        nextState: state,
        error: `الباتش الهدف (${targetBatch.batchCode}) موقوف للجودة ولا يمكن نقل العملية إليه حالياً.`,
      };
    }

    const srcNextRec =
      oldMv.stage === 'receiving'
        ? Number((sourceBatch.receivedQty - oldMv.quantity).toFixed(2))
        : sourceBatch.receivedQty;
    const srcNextMfg =
      oldMv.stage === 'manufacturing'
        ? Number((sourceBatch.manufacturedQty - oldMv.quantity).toFixed(2))
        : sourceBatch.manufacturedQty;
    const srcNextPkg =
      oldMv.stage === 'packaging'
        ? Number((sourceBatch.packagedQty - oldMv.quantity).toFixed(2))
        : sourceBatch.packagedQty;

    if (srcNextRec < 0 || srcNextMfg < 0 || srcNextPkg < 0) {
      return { nextState: state, error: `نقل العملية يؤدي إلى رصيد سالب في الباتش ${sourceBatch.batchCode}.` };
    }

    if (oldMv.stage === 'receiving' && srcNextRec < sourceBatch.manufacturedQty) {
      return {
        nextState: state,
        error: `لا يمكن نقل الاستلام من الباتش ${sourceBatch.batchCode} لأن هناك كمية مصنّعة (${formatNumber(sourceBatch.manufacturedQty)} ${srcUnit}) مرتبطة به — عدّل أو انقل مرحلة التصنيع أولاً.`,
      };
    }
    if (oldMv.stage === 'manufacturing' && srcNextMfg < srcNextPkg) {
      return {
        nextState: state,
        error: `لا يمكن نقل التصنيع من الباتش ${sourceBatch.batchCode} لأن هناك كمية معبأة (${formatNumber(srcNextPkg)} ${srcUnit}) مرتبطة به — عدّل أو انقل مرحلة التعبئة أولاً.`,
      };
    }
    if (oldMv.stage === 'manufacturing') {
      const srcComboErr = checkNatureGradePackagingBalance(
        simulatedMovements,
        sourceBatch.id,
        srcUnit,
        sourceBatch.batchCode
      );
      if (srcComboErr) return { nextState: state, error: srcComboErr };
    }

    const tgtNextRec =
      oldMv.stage === 'receiving'
        ? Number((targetBatch.receivedQty + cleanQty).toFixed(2))
        : targetBatch.receivedQty;
    const tgtNextMfg =
      oldMv.stage === 'manufacturing'
        ? Number((targetBatch.manufacturedQty + cleanQty).toFixed(2))
        : targetBatch.manufacturedQty;
    const tgtNextPkg =
      oldMv.stage === 'packaging'
        ? Number((targetBatch.packagedQty + cleanQty).toFixed(2))
        : targetBatch.packagedQty;

    if (oldMv.stage === 'receiving') {
      if (targetBatch.maxCapacityQty !== undefined && tgtNextRec > targetBatch.maxCapacityQty) {
        return {
          nextState: state,
          error: `نقل هذه الكمية إلى الباتش ${targetBatch.batchCode} يجعل المستلم (${formatNumber(tgtNextRec)} ${tgtUnit}) يتجاوز الحد الأقصى للباتش (${formatNumber(targetBatch.maxCapacityQty)} ${tgtUnit}).`,
        };
      }
    }

    if (oldMv.stage === 'manufacturing') {
      if (targetBatch.receivedQty <= 0) {
        return {
          nextState: state,
          error: `لا يمكن نقل التصنيع إلى الباتش ${targetBatch.batchCode} لأنه لم يُسجَّل له استلام بعد — عدّل أو سجّل مرحلة الاستلام أولاً.`,
        };
      }
    }

    if (oldMv.stage === 'packaging') {
      if (targetBatch.receivedQty <= 0 || targetBatch.manufacturedQty <= 0) {
        return {
          nextState: state,
          error: `لا يمكن نقل التعبئة إلى الباتش ${targetBatch.batchCode} لعدم اكتمال المراحل السابقة (الاستلام والتصنيع) — عدّل المراحل السابقة أولاً.`,
        };
      }
      if (tgtNextPkg > tgtNextMfg) {
        return {
          nextState: state,
          error: `نقل التعبئة إلى الباتش ${targetBatch.batchCode} يجعل إجمالي المعبأ (${formatNumber(tgtNextPkg)} ${tgtUnit}) يتجاوز المصنّع (${formatNumber(tgtNextMfg)} ${tgtUnit}) — عدّل مرحلة التصنيع أولاً.`,
        };
      }
      const tgtComboErr = checkNatureGradePackagingBalance(
        simulatedMovements,
        targetBatch.id,
        tgtUnit,
        targetBatch.batchCode
      );
      if (tgtComboErr) return { nextState: state, error: tgtComboErr };
    }

    updatedMovement.varianceQty =
      oldMv.stage === 'manufacturing'
        ? Number((tgtNextMfg - tgtNextRec).toFixed(2))
        : oldMv.varianceQty;

    nextBatchesMap.set(sourceBatch.id, {
      ...sourceBatch,
      receivedQty: srcNextRec,
      manufacturedQty: srcNextMfg,
      packagedQty: srcNextPkg,
      remainingQty: computeBatchBalance({
        receivedQty: srcNextRec,
        manufacturedQty: srcNextMfg,
        packagedQty: srcNextPkg,
      }),
      status: deriveBatchStatusAfterEdit(sourceBatch.status, srcNextMfg, srcNextPkg),
      docVersion: (sourceBatch.docVersion ?? 1) + 1,
      updatedAt: now,
    });

    nextBatchesMap.set(targetBatch.id, {
      ...targetBatch,
      receivedQty: tgtNextRec,
      manufacturedQty: tgtNextMfg,
      packagedQty: tgtNextPkg,
      remainingQty: computeBatchBalance({
        receivedQty: tgtNextRec,
        manufacturedQty: tgtNextMfg,
        packagedQty: tgtNextPkg,
      }),
      status: deriveBatchStatusAfterEdit(targetBatch.status, tgtNextMfg, tgtNextPkg),
      docVersion: (targetBatch.docVersion ?? 1) + 1,
      updatedAt: now,
    });
  }

  let updatedWorkOrders = state.workOrders;
  if (oldMv.stage === 'packaging') {
    const oldWoCode = (oldMv.workOrderCode || '').trim().toUpperCase();
    const newWoCode = (cleanWo || '').trim().toUpperCase();
    if (oldWoCode && oldWoCode === newWoCode) {
      if (delta !== 0) {
        updatedWorkOrders = state.workOrders.map((w) => {
          if (w.orderCode.toUpperCase() !== newWoCode) return w;
          const nextFulfilled = Math.max(0, Number((w.fulfilledQty + delta).toFixed(2)));
          return {
            ...w,
            fulfilledQty: nextFulfilled,
            status:
              nextFulfilled >= w.targetQty
                ? 'completed'
                : nextFulfilled > 0
                ? 'in_progress'
                : 'open',
          };
        });
      }
    } else {
      updatedWorkOrders = state.workOrders.map((w) => {
        const code = w.orderCode.toUpperCase();
        if (oldWoCode && code === oldWoCode) {
          const nextFulfilled = Math.max(0, Number((w.fulfilledQty - oldMv.quantity).toFixed(2)));
          return {
            ...w,
            fulfilledQty: nextFulfilled,
            status:
              nextFulfilled >= w.targetQty
                ? 'completed'
                : nextFulfilled > 0
                ? 'in_progress'
                : 'open',
          };
        }
        if (newWoCode && code === newWoCode) {
          const nextFulfilled = Number((w.fulfilledQty + cleanQty).toFixed(2));
          return {
            ...w,
            fulfilledQty: nextFulfilled,
            status:
              nextFulfilled >= w.targetQty
                ? 'completed'
                : nextFulfilled > 0
                ? 'in_progress'
                : 'open',
          };
        }
        return w;
      });
      if (newWoCode && !updatedWorkOrders.some((w) => w.orderCode.toUpperCase() === newWoCode)) {
        updatedWorkOrders = [
          {
            id: createId('wo'),
            orderCode: newWoCode,
            itemId: targetBatch.itemId,
            targetQty: cleanQty,
            fulfilledQty: cleanQty,
            customerOrLine: cleanLine || 'خط التعبئة المباشر',
            dueDate: now.slice(0, 10),
            status: 'in_progress',
            createdAt: now,
          },
          ...updatedWorkOrders,
        ];
      }
    }
  }

  const stageAr =
    oldMv.stage === 'receiving'
      ? 'استلام'
      : oldMv.stage === 'manufacturing'
      ? 'تصنيع'
      : 'تعبئة';
  const changes: string[] = [];
  if (isMovingBatch) {
    changes.push(`نقل الباتش: ${sourceBatch.batchCode} ← ${targetBatch.batchCode}`);
  }
  if (cleanQty !== oldMv.quantity) {
    changes.push(`الكمية: ${formatNumber(oldMv.quantity)} ← ${formatNumber(cleanQty)} ${tgtUnit}`);
  }
  if ((cleanNature || '') !== (oldMv.itemNature || '')) {
    changes.push(`الطبيعة: ${oldMv.itemNature || 'بدون'} ← ${cleanNature || 'بدون'}`);
  }
  if ((cleanGrade || '') !== (oldMv.grade || '')) {
    changes.push(`الدرجة: ${oldMv.grade || 'بدون'} ← ${cleanGrade || 'بدون'}`);
  }
  if ((cleanLocation || '') !== (oldMv.location || '')) {
    changes.push(`الموقع: ${oldMv.location || '—'} ← ${cleanLocation || '—'}`);
  }
  if (oldMv.stage === 'packaging' && (cleanWo || '') !== (oldMv.workOrderCode || '')) {
    changes.push(`أمر الشغل: ${oldMv.workOrderCode || '—'} ← ${cleanWo || '—'}`);
  }
  if ((cleanLine || '') !== (oldMv.lineName || '')) {
    changes.push(`الخط: ${oldMv.lineName || '—'} ← ${cleanLine || '—'}`);
  }
  if ((cleanShift || '') !== (oldMv.shift || '')) {
    changes.push(`الوردية: ${oldMv.shift || '—'} ← ${cleanShift || '—'}`);
  }
  const oldDateKey = toLocalDateInputValue(oldMv.createdAt);
  if (opDate.isChangedOrCustom) {
    changes.push(`التاريخ: ${oldDateKey} ← ${opDate.dateKey}`);
  }
  if ((cleanNotes || '') !== (oldMv.notes || '')) {
    changes.push('تعديل الملاحظات');
  }

  const refCode = isMovingBatch
    ? `${sourceBatch.batchCode} → ${targetBatch.batchCode}`
    : sourceBatch.batchCode;
  const details =
    changes.length > 0
      ? `تعديل عملية ${stageAr} (${refCode}): ${changes.join(' · ')}.`
      : `تحديث بيانات عملية ${stageAr} للباتش ${sourceBatch.batchCode}.`;

  return {
    nextState: {
      ...state,
      batches: state.batches.map((b) => nextBatchesMap.get(b.id) ?? b),
      movements: sortMovementsDesc(simulatedMovements),
      workOrders: updatedWorkOrders,
      auditLogs: appendAudit(state, actor, isMovingBatch ? 'نقل وتعديل عملية بين باتشين' : 'تعديل عملية مسجلة', 'movement', refCode, details),
    },
    message: isMovingBatch
      ? `تم نقل عملية الـ${stageAr} من الباتش ${sourceBatch.batchCode} إلى ${targetBatch.batchCode} وإعادة حساب أرصدة الباتشين بنجاح.`
      : hasOperationalChanges
      ? `تم تعديل عملية الـ${stageAr} للباتش ${sourceBatch.batchCode} وإعادة حساب الأرصدة بنجاح.`
      : `تم تحديث تاريخ عملية الـ${stageAr} للباتش ${sourceBatch.batchCode} بنجاح.`,
  };
}

export function allocateBatchToOrder(
  state: AppDatabaseState,
  actor: AppUser,
  batchId: string,
  qty: number,
  workOrderCode: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'manage_allocations')) {
    return { nextState: state, error: 'ليس لديك صلاحية حجز أرصدة الباتشات.' };
  }
  const batch = state.batches.find((b) => b.id === batchId);
  if (!batch) return { nextState: state, error: 'الباتش غير موجود.' };
  if (batch.stopShipActive || batch.status === 'on_hold') {
    return { nextState: state, error: 'لا يمكن حجز باتش موقوف للجودة أو تحت قرار إيقاف شحن.' };
  }
  if (qty < 0) return { nextState: state, error: 'كمية الحجز غير صحيحة.' };
  if (qty > batch.remainingQty) {
    return { nextState: state, error: `كمية الحجز تتجاوز الرصيد المتبقي (${formatNumber(batch.remainingQty)}).` };
  }
  const cleanOrder = workOrderCode.trim().toUpperCase();
  const nextVersion = (batch.docVersion ?? 1) + 1;
  const now = new Date().toISOString();

  return {
    nextState: {
      ...state,
      batches: state.batches.map((b) =>
        b.id === batchId
          ? {
              ...b,
              allocatedQty: qty === 0 ? 0 : Number(qty.toFixed(2)),
              allocationOrderCode: qty === 0 ? undefined : cleanOrder || undefined,
              docVersion: nextVersion,
              updatedAt: now,
            }
          : b
      ),
      auditLogs: appendAudit(
        state,
        actor,
        qty === 0 ? 'فك حجز رصيد باتش' : 'حجز رصيد لطلبية',
        'batch',
        batch.batchCode,
        qty === 0 ? 'تم تحرير كامل الرصيد المحجوز.' : `حجز ${formatNumber(qty)} لصالح ${cleanOrder || 'طلبية غير محددة'}.`
      ),
    },
    message: qty === 0 ? 'تم فك الحجز بنجاح.' : `تم حجز ${formatNumber(qty)} من الباتش ${batch.batchCode}.`,
  };
}

export function splitBatchRecord(
  state: AppDatabaseState,
  actor: AppUser,
  sourceBatchId: string,
  splitQty: number,
  childSuffix: string,
  childRouting: string,
  reason: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'manage_batch_genealogy')) {
    return { nextState: state, error: 'ليس لديك صلاحية تقسيم الباتشات.' };
  }
  const source = state.batches.find((b) => b.id === sourceBatchId);
  if (!source) return { nextState: state, error: 'الباتش الأصلي غير موجود.' };
  if (splitQty <= 0 || splitQty >= source.remainingQty) {
    return {
      nextState: state,
      error: `يجب أن تكون الكمية المقسّمة أكبر من 0 وأقل من الرصيد المتبقي (${formatNumber(source.remainingQty)}).`,
    };
  }
  const cleanSuffix = (childSuffix.trim() || 'B').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const childCode = `${source.batchCode}-${cleanSuffix}`;
  if (state.batches.some((b) => b.batchCode.toUpperCase() === childCode.toUpperCase())) {
    return { nextState: state, error: `رمز الباتش الفرعي ${childCode} موجود مسبقاً.` };
  }
  const cleanRouting = childRouting.trim() ? childRouting.trim().toUpperCase() : DEFAULT_ROUTING;
  const now = new Date().toISOString();

  const isPostMfg = source.manufacturedQty > 0;
  const childBatch: BatchRecord = {
    id: createId('bth'),
    batchCode: childCode,
    itemId: source.itemId,
    supplier: source.supplier,
    warehouseLocation: source.warehouseLocation,
    receivedQty: Number(splitQty.toFixed(2)),
    manufacturedQty: isPostMfg ? Number(splitQty.toFixed(2)) : 0,
    packagedQty: 0,
    remainingQty: Number(splitQty.toFixed(2)),
    brix: source.brix,
    pesticidesTested: source.pesticidesTested,
    pesticides: source.pesticides ? source.pesticides.map((p) => ({ ...p })) : undefined,
    status: isPostMfg ? 'manufacturing' : 'received',
    routing: cleanRouting,
    routingNote: reason.trim() || `ناتج تقسيم من الباتش ${source.batchCode}`,
    routingUpdatedAt: now,
    routingUpdatedByName: actor.name,
    parentBatchIds: [source.id],
    sourceType: 'split',
    docVersion: 1,
    productionDate: source.productionDate,
    expiryDate: source.expiryDate,
    createdAt: now,
    updatedAt: now,
  };

  const nextSourceReceived = Math.max(0, Number((source.receivedQty - (isPostMfg ? 0 : splitQty)).toFixed(2)));
  const nextSourceMfg = isPostMfg ? Math.max(0, Number((source.manufacturedQty - splitQty).toFixed(2))) : 0;
  const nextSourceRemaining = Math.max(0, Number((source.remainingQty - splitQty).toFixed(2)));

  const updatedSource: BatchRecord = {
    ...source,
    receivedQty: isPostMfg ? source.receivedQty : nextSourceReceived,
    manufacturedQty: nextSourceMfg,
    remainingQty: nextSourceRemaining,
    allocatedQty: Math.min(source.allocatedQty ?? 0, nextSourceRemaining),
    docVersion: (source.docVersion ?? 1) + 1,
    updatedAt: now,
  };

  return {
    nextState: {
      ...state,
      batches: [childBatch, ...state.batches.map((b) => (b.id === source.id ? updatedSource : b))],
      auditLogs: appendAudit(
        state,
        actor,
        'تقسيم باتش إلى جزء فرعي',
        'batch',
        `${source.batchCode} → ${childCode}`,
        `تقسيم كمية ${formatNumber(splitQty)} بتوجيه ${cleanRouting}. السبب: ${reason.trim() || '—'}`
      ),
    },
    message: `تم تقسيم الباتش وإنشاء الجزء الفرعي ${childCode} بتوجيه ${cleanRouting}.`,
  };
}

export function mergeBatchRecords(
  state: AppDatabaseState,
  actor: AppUser,
  sourceBatchIds: string[],
  newBatchCode: string,
  targetRouting: string,
  reason: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'manage_batch_genealogy')) {
    return { nextState: state, error: 'ليس لديك صلاحية دمج الباتشات.' };
  }
  const uniqueIds = Array.from(new Set(sourceBatchIds));
  if (uniqueIds.length < 2) {
    return { nextState: state, error: 'اختر باتشين على الأقل لإجراء الدمج.' };
  }
  const sources = state.batches.filter((b) => uniqueIds.includes(b.id));
  if (sources.length < 2) return { nextState: state, error: 'تعذر العثور على الباتشات المحددة.' };
  const firstItemId = sources[0].itemId;
  if (sources.some((s) => s.itemId !== firstItemId)) {
    return { nextState: state, error: 'يجب أن تكون جميع الباتشات المدمجة من نفس الصنف.' };
  }
  if (sources.some((s) => s.remainingQty <= 0)) {
    return { nextState: state, error: 'لا يمكن دمج باتش رصيده المتبقي صفر.' };
  }
  const cleanCode = newBatchCode.trim().toUpperCase();
  if (!cleanCode) return { nextState: state, error: 'يرجى إدخال رمز الباتش المدمج الجديد.' };
  if (state.batches.some((b) => b.batchCode.toUpperCase() === cleanCode)) {
    return { nextState: state, error: `رمز الباتش ${cleanCode} مستخدم مسبقاً.` };
  }

  const totalRemaining = Number(sources.reduce((s, b) => s + b.remainingQty, 0).toFixed(2));
  const anyManufactured = sources.some((s) => s.manufacturedQty > 0);
  const earliestExpiry = [...sources].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))[0].expiryDate;
  const earliestProd = [...sources].sort((a, b) => a.productionDate.localeCompare(b.productionDate))[0].productionDate;
  const cleanRouting = targetRouting.trim() ? targetRouting.trim().toUpperCase() : DEFAULT_ROUTING;
  const mergedSpecs = computeMergedQualitySpecs(sources);
  const now = new Date().toISOString();

  const mergedBatch: BatchRecord = {
    id: createId('bth'),
    batchCode: cleanCode,
    itemId: firstItemId,
    supplier: Array.from(new Set(sources.map((s) => s.supplier))).join(' + '),
    warehouseLocation: sources[0].warehouseLocation,
    receivedQty: totalRemaining,
    manufacturedQty: anyManufactured ? totalRemaining : 0,
    packagedQty: 0,
    remainingQty: totalRemaining,
    brix: mergedSpecs.brix,
    pesticidesTested: mergedSpecs.pesticidesTested,
    pesticides: mergedSpecs.pesticides,
    status: anyManufactured ? 'manufacturing' : 'received',
    routing: cleanRouting,
    routingNote: reason.trim() || `دمج من: ${sources.map((s) => s.batchCode).join(', ')}`,
    routingUpdatedAt: now,
    routingUpdatedByName: actor.name,
    parentBatchIds: sources.map((s) => s.id),
    sourceType: 'merged',
    docVersion: 1,
    productionDate: earliestProd,
    expiryDate: earliestExpiry,
    createdAt: now,
    updatedAt: now,
  };

  const sourceIdSet = new Set(uniqueIds);
  const updatedBatches = state.batches.map((b) =>
    sourceIdSet.has(b.id)
      ? {
          ...b,
          remainingQty: 0,
          allocatedQty: 0,
          allocationOrderCode: undefined,
          status: 'completed' as const,
          docVersion: (b.docVersion ?? 1) + 1,
          updatedAt: now,
        }
      : b
  );

  return {
    nextState: {
      ...state,
      batches: [mergedBatch, ...updatedBatches],
      auditLogs: appendAudit(
        state,
        actor,
        'دمج باتشات في باتش موحّد',
        'batch',
        cleanCode,
        `دمج ${sources.map((s) => s.batchCode).join(' + ')} بإجمالي ${formatNumber(totalRemaining)} بتوجيه ${cleanRouting}.`
      ),
    },
    message: `تم دمج ${sources.length} باتشات بنجاح في الباتش ${cleanCode}.`,
  };
}

export interface BlastRadiusResult {
  rootBatch: BatchRecord;
  parents: BatchRecord[];
  descendants: BatchRecord[];
  sharedLineBatches: BatchRecord[];
  affectedWorkOrders: WorkOrder[];
  affectedBatches: BatchRecord[];
  totalValueAtRisk: number;
  totalRemainingAffected: number;
}

export function getBlastRadius(state: AppDatabaseState, batchId: string): BlastRadiusResult | null {
  const rootBatch = state.batches.find((b) => b.id === batchId);
  if (!rootBatch) return null;

  const byId = new Map(state.batches.map((b) => [b.id, b]));
  const parentIds = new Set(rootBatch.parentBatchIds || []);
  const parents = Array.from(parentIds)
    .map((id) => byId.get(id))
    .filter((b): b is BatchRecord => Boolean(b));

  // BFS downstream to capture all split/merged descendants
  const descendantIds = new Set<string>();
  const queue = [rootBatch.id];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const candidate of state.batches) {
      if (candidate.id !== rootBatch.id && !descendantIds.has(candidate.id) && (candidate.parentBatchIds || []).includes(current)) {
        descendantIds.add(candidate.id);
        queue.push(candidate.id);
      }
    }
  }
  const descendants = Array.from(descendantIds)
    .map((id) => byId.get(id))
    .filter((b): b is BatchRecord => Boolean(b));

  // Shared line & shift on same calendar day (potential cross-contact before line clearance)
  const rootLineMoves = state.movements.filter(
    (m) => m.batchId === rootBatch.id && (m.stage === 'manufacturing' || m.stage === 'packaging') && m.lineName
  );
  const sharedIds = new Set<string>();
  for (const rm of rootLineMoves) {
    const day = rm.createdAt.slice(0, 10);
    for (const m of state.movements) {
      if (
        m.batchId !== rootBatch.id &&
        !descendantIds.has(m.batchId) &&
        !parentIds.has(m.batchId) &&
        m.lineName === rm.lineName &&
        m.shift === rm.shift &&
        m.createdAt.slice(0, 10) === day
      ) {
        sharedIds.add(m.batchId);
      }
    }
  }
  const sharedLineBatches = Array.from(sharedIds)
    .map((id) => byId.get(id))
    .filter((b): b is BatchRecord => Boolean(b));

  const lineageIds = new Set([rootBatch.id, ...descendantIds]);
  const affectedWoCodes = new Set(
    state.movements
      .filter((m) => m.stage === 'packaging' && lineageIds.has(m.batchId) && m.workOrderCode)
      .map((m) => m.workOrderCode!.toUpperCase())
  );
  const affectedWorkOrders = state.workOrders.filter((w) => affectedWoCodes.has(w.orderCode.toUpperCase()));

  const affectedMap = new Map<string, BatchRecord>();
  affectedMap.set(rootBatch.id, rootBatch);
  for (const b of descendants) affectedMap.set(b.id, b);
  const affectedBatches = Array.from(affectedMap.values());

  const totalValueAtRisk = Number(
    affectedBatches.reduce((sum, b) => sum + getBatchValue(state, b, 'received'), 0).toFixed(2)
  );
  const totalRemainingAffected = Number(
    affectedBatches.reduce((sum, b) => sum + b.remainingQty, 0).toFixed(2)
  );

  return {
    rootBatch,
    parents,
    descendants,
    sharedLineBatches,
    affectedWorkOrders,
    affectedBatches,
    totalValueAtRisk,
    totalRemainingAffected,
  };
}

export function triggerEmergencyStopShip(
  state: AppDatabaseState,
  actor: AppUser,
  rootBatchId: string,
  reason: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'trigger_stop_ship')) {
    return { nextState: state, error: 'ليس لديك صلاحية تفعيل إيقاف الشحن الفوري.' };
  }
  const blast = getBlastRadius(state, rootBatchId);
  if (!blast) return { nextState: state, error: 'الباتش غير موجود.' };
  const cleanReason = reason.trim();
  if (!cleanReason) return { nextState: state, error: 'يجب توثيق سبب إيقاف الشحن الفوري.' };

  const now = new Date().toISOString();
  const affectedIdSet = new Set(blast.affectedBatches.map((b) => b.id));
  const stopOrder: StopShipOrder = {
    id: createId('ss'),
    rootBatchId: blast.rootBatch.id,
    rootBatchCode: blast.rootBatch.batchCode,
    affectedBatchIds: blast.affectedBatches.map((b) => b.id),
    affectedBatchCodes: blast.affectedBatches.map((b) => b.batchCode),
    reason: cleanReason,
    valueAtRisk: blast.totalValueAtRisk,
    triggeredByName: actor.name,
    triggeredAt: now,
    status: 'active',
  };

  const criticalIssue: WorkflowIssue = {
    id: createId('iss'),
    batchId: blast.rootBatch.id,
    batchCode: blast.rootBatch.batchCode,
    title: `إيقاف شحن فوري: ${blast.rootBatch.batchCode} (${blast.affectedBatches.length} باتش)`,
    description: `${cleanReason} — الباتشات المجمدة: ${blast.affectedBatches.map((b) => b.batchCode).join('، ')}`,
    severity: 'critical',
    status: 'open',
    reportedByName: actor.name,
    reportedByRole: actor.role,
    createdAt: now,
  };

  return {
    nextState: {
      ...state,
      batches: state.batches.map((b) =>
        affectedIdSet.has(b.id)
          ? {
              ...b,
              status: 'on_hold' as const,
              holdReason: `إيقاف شحن طارئ: ${cleanReason}`,
              stopShipActive: true,
              stopShipReason: cleanReason,
              stopShipAt: now,
              stopShipByName: actor.name,
              docVersion: (b.docVersion ?? 1) + 1,
              updatedAt: now,
            }
          : b
      ),
      issues: [criticalIssue, ...state.issues],
      stopShipOrders: [stopOrder, ...(state.stopShipOrders || [])],
      auditLogs: appendAudit(
        state,
        actor,
        'تفعيل إيقاف شحن فوري للطوارئ',
        'batch',
        blast.rootBatch.batchCode,
        `تجميد ${blast.affectedBatches.length} باتش (${blast.affectedBatches.map((b) => b.batchCode).join(', ')}). السبب: ${cleanReason}`
      ),
    },
    message: `تم تجميد ${blast.affectedBatches.length} باتش فوراً وإصدار أمر إيقاف شحن.`,
  };
}

export function releaseEmergencyStopShip(
  state: AppDatabaseState,
  actor: AppUser,
  stopOrderId: string,
  resolutionNote: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'trigger_stop_ship')) {
    return { nextState: state, error: 'ليس لديك صلاحية رفع إيقاف الشحن.' };
  }
  const order = (state.stopShipOrders || []).find((s) => s.id === stopOrderId);
  if (!order) return { nextState: state, error: 'أمر الإيقاف غير موجود.' };
  const affectedIdSet = new Set(order.affectedBatchIds);
  const now = new Date().toISOString();

  return {
    nextState: {
      ...state,
      batches: state.batches.map((b) => {
        if (!affectedIdSet.has(b.id)) return b;
        const nextStatus =
          b.packagedQty >= b.manufacturedQty && b.manufacturedQty > 0
            ? 'completed'
            : b.packagedQty > 0
            ? 'packaging'
            : b.manufacturedQty > 0
            ? 'manufacturing'
            : 'received';
        return {
          ...b,
          status: nextStatus,
          holdReason: undefined,
          stopShipActive: false,
          stopShipReason: undefined,
          docVersion: (b.docVersion ?? 1) + 1,
          updatedAt: now,
        };
      }),
      stopShipOrders: (state.stopShipOrders || []).map((s) =>
        s.id === stopOrderId
          ? {
              ...s,
              status: 'resolved' as const,
              resolvedAt: now,
              resolvedByName: actor.name,
              resolutionNote: resolutionNote.trim() || 'تم التحقق ورفع الحظر.',
            }
          : s
      ),
      auditLogs: appendAudit(
        state,
        actor,
        'رفع قرار إيقاف الشحن',
        'batch',
        order.rootBatchCode,
        resolutionNote.trim() || 'تم الفحص وتحرير الباتشات المرتبطة.'
      ),
    },
    message: `تم رفع إيقاف الشحن عن الباتشات المرتبطة بـ ${order.rootBatchCode}.`,
  };
}

export interface SupplierScorecard {
  supplier: string;
  batchCount: number;
  totalReceived: number;
  avgYieldPct: number | null;
  dropCount: number;
  dropRatePct: number;
  waitingCount: number;
  openIssuesCount: number;
  valueAtRisk: number;
  score: number;
  driftAlert?: string;
}

export function getSupplierScorecards(state: AppDatabaseState): SupplierScorecard[] {
  const bySupplier = new Map<string, BatchRecord[]>();
  for (const b of state.batches) {
    const key = b.supplier.trim() || 'غير محدد';
    const list = bySupplier.get(key) || [];
    list.push(b);
    bySupplier.set(key, list);
  }

  return Array.from(bySupplier.entries())
    .map(([supplier, batches]) => {
      const totalReceived = Number(batches.reduce((s, b) => s + b.receivedQty, 0).toFixed(2));
      const mfgBatches = batches.filter((b) => b.receivedQty > 0 && b.manufacturedQty > 0);
      const yieldValues = mfgBatches.map((b) => (b.manufacturedQty / b.receivedQty) * 100);
      const avgYieldPct = yieldValues.length > 0
        ? Number((yieldValues.reduce((a, c) => a + c, 0) / yieldValues.length).toFixed(1))
        : null;

      const dropBatches = batches.filter((b) => getBatchRouting(b) === 'DROP');
      const waitingBatches = batches.filter((b) => getBatchRouting(b) === DEFAULT_ROUTING);
      const batchIds = new Set(batches.map((b) => b.id));
      const openIssuesCount = state.issues.filter((i) => i.batchId && batchIds.has(i.batchId) && i.status !== 'resolved').length;
      const dropRatePct = batches.length > 0 ? Number(((dropBatches.length / batches.length) * 100).toFixed(1)) : 0;
      const valueAtRisk = Number(
        batches
          .filter((b) => getBatchRouting(b) === 'DROP' || getBatchRouting(b) === DEFAULT_ROUTING || b.status === 'on_hold')
          .reduce((s, b) => s + getBatchValue(state, b, 'remaining'), 0)
          .toFixed(2)
      );

      // Early drift detection: check recent 3 manufactured batches vs earlier average
      let driftAlert: string | undefined;
      const orderedMfg = [...mfgBatches].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      if (orderedMfg.length >= 3) {
        const lastYield = (orderedMfg[orderedMfg.length - 1].manufacturedQty / orderedMfg[orderedMfg.length - 1].receivedQty) * 100;
        const prevYield = (orderedMfg[orderedMfg.length - 2].manufacturedQty / orderedMfg[orderedMfg.length - 2].receivedQty) * 100;
        const earliestYield = (orderedMfg[0].manufacturedQty / orderedMfg[0].receivedQty) * 100;
        if (lastYield < earliestYield - 4 && lastYield < prevYield) {
          driftAlert = `تراجع متتالٍ في الإنتاجية من ${earliestYield.toFixed(1)}% إلى ${lastYield.toFixed(1)}%`;
        }
      }
      if (!driftAlert && dropRatePct >= 25 && dropBatches.length >= 1) {
        driftAlert = `ارتفاع نسبة التحويل إلى DROP (${dropRatePct}%)`;
      }

      const baseYield = avgYieldPct ?? 95;
      const score = Math.max(0, Math.min(100, Math.round(baseYield - dropRatePct * 0.6 - openIssuesCount * 5)));

      return {
        supplier,
        batchCount: batches.length,
        totalReceived,
        avgYieldPct,
        dropCount: dropBatches.length,
        dropRatePct,
        waitingCount: waitingBatches.length,
        openIssuesCount,
        valueAtRisk,
        score,
        driftAlert,
      };
    })
    .sort((a, b) => a.score - b.score);
}

export interface ValueRecoverySuggestion {
  batch: BatchRecord;
  itemName: string;
  unit: string;
  routing: string;
  daysUntilExpiry: number;
  waitingDays: number;
  fullLossValue: number;
  estimatedRescueValue: number;
  suggestion: string;
}

export function getValueRecoverySuggestions(state: AppDatabaseState): ValueRecoverySuggestion[] {
  const suggestions: ValueRecoverySuggestion[] = [];
  for (const batch of state.batches) {
    if (batch.remainingQty <= 0) continue;
    const routing = getBatchRouting(batch);
    const days = getDaysUntil(batch.expiryDate);
    const waitingDays = getBatchWaitingDays(batch);
    const isAtRisk = routing === DEFAULT_ROUTING || (days <= 45 && routing !== 'DROP') || batch.status === 'on_hold';
    if (!isAtRisk) continue;

    const item = state.items.find((i) => i.id === batch.itemId);
    const fullLossValue = getBatchValue(state, batch, 'remaining');
    const rescueRate = days <= 15 ? 0.55 : days <= 45 ? 0.75 : 0.85;
    const estimatedRescueValue = Number((fullLossValue * rescueRate).toFixed(2));

    let suggestion = '';
    if (batch.status === 'on_hold') {
      suggestion = 'إعادة فحص وتقسيم الجزء السليم لإعادة توجيهه بدلاً من تجميد كامل الكمية.';
    } else if (days <= 30) {
      suggestion = 'صلاحية قريبة: أعد التوجيه لوجهة سريعة الصرف أو خصّصه لأقرب أمر شغل محلي لتجنب الإعدام.';
    } else if (routing === DEFAULT_ROUTING) {
      suggestion = `معلّق منذ ${waitingDays} يوم في WAITING: اعتمد توجيهه (EU / FDA / محلي) أو قسّمه لتفريغ رأس المال.`;
    } else {
      suggestion = 'راجع إمكانية إعادة التوجيه لوجهة أقل تشدداً بدلاً من التحويل إلى DROP.';
    }

    suggestions.push({
      batch,
      itemName: item?.name || '—',
      unit: item?.unit || '',
      routing,
      daysUntilExpiry: days,
      waitingDays,
      fullLossValue,
      estimatedRescueValue,
      suggestion,
    });
  }
  return suggestions.sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry || b.fullLossValue - a.fullLossValue);
}

export function parseAuditRoomExpiryMs(expiresAt: string): number {
  const clean = (expiresAt || '').trim();
  if (!clean) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return new Date(`${clean}T23:59:59`).getTime();
  }
  return new Date(clean).getTime();
}

export function isAuditRoomExpired(room: Pick<AuditRoomRecord, 'expiresAt'>, nowMs = Date.now()): boolean {
  const ms = parseAuditRoomExpiryMs(room.expiresAt);
  return !Number.isFinite(ms) || ms <= nowMs;
}

export function purgeExpiredAuditRooms(
  rooms: AuditRoomRecord[] | undefined,
  nowMs = Date.now()
): { activeRooms: AuditRoomRecord[]; removedCount: number } {
  const list = Array.isArray(rooms) ? rooms : [];
  const activeRooms = list.filter((r) => !isAuditRoomExpired(r, nowMs));
  return {
    activeRooms,
    removedCount: list.length - activeRooms.length,
  };
}

export function formatRemainingAuditDurationAr(expiresAt: string, nowMs = Date.now()): string {
  const ms = parseAuditRoomExpiryMs(expiresAt);
  if (!Number.isFinite(ms) || ms <= nowMs) return 'منتهية';
  const totalSec = Math.floor((ms - nowMs) / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `متبقي ${days} يوم و ${hours} ساعة`;
  if (hours > 0) return `متبقي ${hours} ساعة و ${mins} دقيقة`;
  if (mins > 0) return `متبقي ${mins} دقيقة و ${secs} ثانية`;
  return `متبقي ${secs} ثانية`;
}

export function sanitizeAuditCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || cleaned.length > 64) return null;
  if (!/^[A-Z0-9-]+$/.test(cleaned)) return null;
  return cleaned;
}

export function buildAuditShareUrl(accessCode: string): string {
  if (typeof window === 'undefined') return `?audit=${encodeURIComponent(accessCode)}`;
  return `${window.location.origin}${window.location.pathname}?audit=${encodeURIComponent(accessCode)}`;
}

function generateStrongAuditAccessCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const randomSeg = (len: number): string => {
    const buf = new Uint32Array(len);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(buf);
    } else {
      for (let i = 0; i < len; i++) {
        buf[i] = Math.floor(Math.random() * 0xffffffff);
      }
    }
    return Array.from(buf, (n) => alphabet[n % alphabet.length]).join('');
  };
  return `AUD-${randomSeg(4)}-${randomSeg(4)}-${randomSeg(4)}`;
}

export function createAuditRoomRecord(
  state: AppDatabaseState,
  actor: AppUser,
  input: {
    title: string;
    inspectorName: string;
    routingFilter?: string;
    batchCodes: string[];
    expiresAt: string;
  }
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'manage_audit_rooms')) {
    return { nextState: state, error: 'ليس لديك صلاحية إنشاء غرف المراجعة للمفتشين.' };
  }
  if (!input.title.trim() || !input.inspectorName.trim()) {
    return { nextState: state, error: 'يرجى إدخال عنوان الغرفة واسم المفتش أو الجهة.' };
  }
  const expMs = parseAuditRoomExpiryMs(input.expiresAt);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    return { nextState: state, error: 'يجب أن يكون موعد انتهاء صلاحية الرابط في المستقبل.' };
  }
  const normalizedExpiresAt = new Date(expMs).toISOString();
  const code = generateStrongAuditAccessCode();
  const room: AuditRoomRecord = {
    id: createId('rm'),
    title: input.title.trim(),
    inspectorName: input.inspectorName.trim(),
    accessCode: code,
    routingFilter: input.routingFilter?.trim() ? input.routingFilter.trim().toUpperCase() : undefined,
    batchCodes: input.batchCodes.map((c) => c.trim().toUpperCase()).filter(Boolean),
    expiresAt: normalizedExpiresAt,
    active: true,
    createdByName: actor.name,
    createdAt: new Date().toISOString(),
  };

  const { activeRooms } = purgeExpiredAuditRooms(state.auditRooms);

  return {
    nextState: {
      ...state,
      auditRooms: [room, ...activeRooms],
      auditLogs: appendAudit(
        state,
        actor,
        'إنشاء رابط تقرير مراجعة مؤقت',
        'permission',
        code,
        `${room.title} — ${room.inspectorName} (ينتهي ويُحذف تلقائياً في ${formatDateTimeAr(normalizedExpiresAt)})`
      ),
    },
    message: `تم إنشاء رابط المراجعة برمز ${code}.`,
  };
}

export function toggleAuditRoomActive(
  state: AppDatabaseState,
  actor: AppUser,
  roomId: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'manage_audit_rooms')) {
    return { nextState: state, error: 'ليس لديك صلاحية تعديل غرف المراجعة.' };
  }
  const room = (state.auditRooms || []).find((r) => r.id === roomId);
  if (!room) return { nextState: state, error: 'الغرفة غير موجودة.' };

  return {
    nextState: {
      ...state,
      auditRooms: (state.auditRooms || []).map((r) => (r.id === roomId ? { ...r, active: !r.active } : r)),
      auditLogs: appendAudit(
        state,
        actor,
        room.active ? 'إيقاف غرفة مراجعة' : 'إعادة تفعيل غرفة مراجعة',
        'permission',
        room.accessCode,
        room.title
      ),
    },
  };
}

export function deleteAuditRoomRecord(
  state: AppDatabaseState,
  actor: AppUser,
  roomId: string
): ServiceResult {
  if (!hasPermission(actor, state.rolePermissions, 'manage_audit_rooms')) {
    return { nextState: state, error: 'ليس لديك صلاحية حذف غرف المراجعة.' };
  }
  const room = (state.auditRooms || []).find((r) => r.id === roomId);
  if (!room) return { nextState: state, error: 'الغرفة غير موجودة أو تم حذفها بالفعل.' };

  return {
    nextState: {
      ...state,
      auditRooms: (state.auditRooms || []).filter((r) => r.id !== roomId),
      auditLogs: appendAudit(
        state,
        actor,
        'حذف رابط وغرفة مراجعة نهائياً',
        'permission',
        room.accessCode,
        `${room.title} — ${room.inspectorName}`
      ),
    },
    message: `تم حذف الغرفة والرمز ${room.accessCode} نهائياً.`,
  };
}

export function getLocalPublicAuditRoomReport(
  state: AppDatabaseState,
  accessCode: string
): { report: PublicAuditReportData; nextState?: AppDatabaseState } {
  const cleanCode = sanitizeAuditCode(accessCode);
  const { activeRooms, removedCount } = purgeExpiredAuditRooms(state.auditRooms);
  const cleanedState =
    removedCount > 0
      ? {
          ...state,
          auditRooms: activeRooms,
        }
      : undefined;

  if (!cleanCode) {
    return {
      report: { valid: false, reason: 'not_found_or_expired', batches: [], movements: [] },
      nextState: cleanedState,
    };
  }

  const room = activeRooms.find(
    (r) => r.accessCode.toUpperCase() === cleanCode && r.active && !isAuditRoomExpired(r)
  );
  if (!room) {
    return {
      report: { valid: false, reason: 'not_found_or_expired', batches: [], movements: [] },
      nextState: cleanedState,
    };
  }

  const codeSet = new Set(room.batchCodes.map((c) => c.toUpperCase()));
  const matchedBatches = state.batches.filter((b) => {
    const matchesRouting =
      !room.routingFilter ||
      getBatchRouting(b).toUpperCase() === room.routingFilter.toUpperCase();
    const matchesCode = codeSet.size === 0 || codeSet.has(b.batchCode.toUpperCase());
    return matchesRouting && matchesCode;
  });

  const batchIds = new Set(matchedBatches.map((b) => b.id));
  const itemById = new Map(state.items.map((i) => [i.id, i]));
  const batchById = new Map(matchedBatches.map((b) => [b.id, b]));

  const batches: PublicAuditBatch[] = matchedBatches.map((b) => {
    const item = itemById.get(b.itemId);
    return {
      id: b.id,
      batchCode: b.batchCode,
      itemId: b.itemId,
      warehouseLocation: b.warehouseLocation,
      receivedQty: b.receivedQty,
      manufacturedQty: b.manufacturedQty,
      packagedQty: b.packagedQty,
      remainingQty: b.remainingQty,
      maxCapacityQty: b.maxCapacityQty,
      brix: b.brix,
      pesticidesTested: b.pesticidesTested,
      pesticides: b.pesticides,
      status: b.status,
      routing: getBatchRouting(b),
      docVersion: b.docVersion ?? 1,
      productionDate: b.productionDate,
      expiryDate: b.expiryDate,
      itemName: item?.name || '—',
      itemSku: item?.sku,
      itemUnit: item?.unit || '',
    };
  });

  const movements: PublicAuditMovement[] = state.movements
    .filter((m) => batchIds.has(m.batchId))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((m) => ({
      id: m.id,
      batchId: m.batchId,
      batchCode: m.batchCode,
      itemId: m.itemId,
      stage: m.stage,
      quantity: m.quantity,
      unit: m.unit || itemById.get(m.itemId)?.unit || '',
      location: getMovementLocation(m, batchById),
      itemNature: m.itemNature,
      grade: m.grade,
      workOrderCode: m.workOrderCode,
      lineName: m.lineName,
      shift: m.shift,
      performedByName: m.performedByName,
      createdAt: m.createdAt,
    }));

  return {
    report: {
      valid: true,
      room,
      batches,
      movements,
    },
    nextState: cleanedState,
  };
}

export function getMovementLocation(
  mv: StageMovement,
  batchById?: Map<string, BatchRecord>
): string {
  const own = mv.location?.trim();
  if (own) return own;
  const bLoc = batchById?.get(mv.batchId)?.warehouseLocation?.trim();
  return bLoc || 'غير محدد';
}

export function getUniqueLocations(
  batches: BatchRecord[],
  movements: StageMovement[]
): string[] {
  const set = new Set<string>();
  for (const b of batches) {
    const loc = b.warehouseLocation?.trim();
    if (loc) set.add(loc);
  }
  for (const mv of movements) {
    const loc = mv.location?.trim();
    if (loc) set.add(loc);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
}

export interface LocationAnalyticsSummary {
  location: string;
  operationCount: number;
  receivingCount: number;
  manufacturingCount: number;
  packagingCount: number;
  receivedQty: number;
  manufacturedQty: number;
  packagedQty: number;
  batchCount: number;
  remainingQty: number;
  avgYieldPct: number | null;
  openIssuesCount: number;
  valueAtLocation: number;
}

export function getLocationAnalytics(
  state: AppDatabaseState,
  routingFilter?: string | null
): LocationAnalyticsSummary[] {
  const batchById = new Map(state.batches.map((b) => [b.id, b]));
  const openIssuesByBatch = new Map<string, number>();
  for (const iss of state.issues) {
    if (iss.status !== 'resolved' && iss.batchId) {
      openIssuesByBatch.set(iss.batchId, (openIssuesByBatch.get(iss.batchId) || 0) + 1);
    }
  }

  const accMap = new Map<
    string,
    {
      operationCount: number;
      receivingCount: number;
      manufacturingCount: number;
      packagingCount: number;
      receivedQty: number;
      manufacturedQty: number;
      packagedQty: number;
      involvedBatchIds: Set<string>;
      storedBatchIds: Set<string>;
    }
  >();

  const ensureEntry = (loc: string) => {
    let entry = accMap.get(loc);
    if (!entry) {
      entry = {
        operationCount: 0,
        receivingCount: 0,
        manufacturingCount: 0,
        packagingCount: 0,
        receivedQty: 0,
        manufacturedQty: 0,
        packagedQty: 0,
        involvedBatchIds: new Set<string>(),
        storedBatchIds: new Set<string>(),
      };
      accMap.set(loc, entry);
    }
    return entry;
  };

  for (const b of state.batches) {
    if (routingFilter && getBatchRouting(b) !== routingFilter) continue;
    const loc = b.warehouseLocation?.trim() || 'غير محدد';
    const entry = ensureEntry(loc);
    entry.involvedBatchIds.add(b.id);
    entry.storedBatchIds.add(b.id);
  }

  for (const mv of state.movements) {
    const batch = batchById.get(mv.batchId);
    if (routingFilter && (!batch || getBatchRouting(batch) !== routingFilter)) continue;
    const loc = getMovementLocation(mv, batchById);
    const entry = ensureEntry(loc);
    entry.operationCount += 1;
    entry.involvedBatchIds.add(mv.batchId);
    if (mv.stage === 'receiving') {
      entry.receivingCount += 1;
      entry.receivedQty = Number((entry.receivedQty + mv.quantity).toFixed(2));
    } else if (mv.stage === 'manufacturing') {
      entry.manufacturingCount += 1;
      entry.manufacturedQty = Number((entry.manufacturedQty + mv.quantity).toFixed(2));
    } else {
      entry.packagingCount += 1;
      entry.packagedQty = Number((entry.packagedQty + mv.quantity).toFixed(2));
    }
  }

  return Array.from(accMap.entries())
    .map(([location, entry]) => {
      let remainingQty = 0;
      let valueAtLocation = 0;
      let openIssuesCount = 0;
      const yieldPcts: number[] = [];

      for (const bId of entry.storedBatchIds) {
        const b = batchById.get(bId);
        if (!b) continue;
        remainingQty += b.remainingQty;
        valueAtLocation += getBatchValue(state, b, 'remaining');
      }

      for (const bId of entry.involvedBatchIds) {
        const b = batchById.get(bId);
        if (!b) continue;
        openIssuesCount += openIssuesByBatch.get(b.id) || 0;
        if (b.receivedQty > 0 && b.manufacturedQty > 0) {
          yieldPcts.push((b.manufacturedQty / b.receivedQty) * 100);
        }
      }

      const avgYieldPct =
        yieldPcts.length > 0
          ? Number((yieldPcts.reduce((s, v) => s + v, 0) / yieldPcts.length).toFixed(1))
          : null;

      return {
        location,
        operationCount: entry.operationCount,
        receivingCount: entry.receivingCount,
        manufacturingCount: entry.manufacturingCount,
        packagingCount: entry.packagingCount,
        receivedQty: entry.receivedQty,
        manufacturedQty: entry.manufacturedQty,
        packagedQty: entry.packagedQty,
        batchCount: entry.involvedBatchIds.size,
        remainingQty: Number(remainingQty.toFixed(2)),
        avgYieldPct,
        openIssuesCount,
        valueAtLocation: Number(valueAtLocation.toFixed(2)),
      };
    })
    .sort((a, b) => b.operationCount - a.operationCount || b.remainingQty - a.remainingQty);
}

