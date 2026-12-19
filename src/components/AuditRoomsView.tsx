import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Link2,
  Lock,
  Plus,
  Power,
  Printer,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { AppDatabaseState, AppUser, AuditRoomRecord, BatchStatus } from '../types/domain';
import {
  buildAuditShareUrl,
  DEFAULT_ROUTING,
  formatDateAr,
  formatDateTimeAr,
  formatNumber,
  formatRemainingAuditDurationAr,
  getBatchRouting,
  getMovementLocation,
  getUniqueRoutings,
  hasPermission,
  isAuditRoomExpired,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';
import { BatchQrCode } from './BatchQrCode';
import { buildBatchQrPayload } from '../utils/scanParser';

type ActionResult = { error?: string; message?: string };

interface AuditRoomsViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onCreateAuditRoom: (input: {
    title: string;
    inspectorName: string;
    routingFilter?: string;
    batchCodes: string[];
    expiresAt: string;
  }) => ActionResult | Promise<ActionResult>;
  onToggleAuditRoom: (roomId: string) => ActionResult | Promise<ActionResult>;
  onDeleteAuditRoom: (roomId: string) => ActionResult | Promise<ActionResult>;
  onOpenShareLink: (accessCode: string) => void;
}

type DurationPreset = '1h' | '6h' | '24h' | '72h' | '7d' | '30d' | 'custom';

const DURATION_PRESETS: Array<{ key: DurationPreset; label: string; hours?: number }> = [
  { key: '1h', label: 'ساعة واحدة', hours: 1 },
  { key: '6h', label: '6 ساعات', hours: 6 },
  { key: '24h', label: '24 ساعة', hours: 24 },
  { key: '72h', label: '3 أيام', hours: 72 },
  { key: '7d', label: '7 أيام', hours: 24 * 7 },
  { key: '30d', label: '30 يوماً', hours: 24 * 30 },
  { key: 'custom', label: 'تاريخ ووقت مخصص' },
];

const STATUS_LABEL: Record<BatchStatus, string> = {
  received: 'مستلم',
  manufacturing: 'مصنّع',
  packaging: 'قيد التعبئة',
  completed: 'مكتمل',
  on_hold: 'موقوف للجودة',
};

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function computePresetIso(preset: DurationPreset, customValue: string): string {
  if (preset === 'custom') {
    const dt = new Date(customValue);
    return Number.isFinite(dt.getTime()) ? dt.toISOString() : '';
  }
  const found = DURATION_PRESETS.find((d) => d.key === preset);
  const hours = found?.hours ?? 24;
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

export const AuditRoomsView: React.FC<AuditRoomsViewProps> = ({
  state,
  currentUser,
  onCreateAuditRoom,
  onToggleAuditRoom,
  onDeleteAuditRoom,
  onOpenShareLink,
}) => {
  const canManage = hasPermission(currentUser, state.rolePermissions, 'manage_audit_rooms');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(id);
  }, []);

  const rooms = useMemo(
    () => (state.auditRooms || []).filter((r) => !isAuditRoomExpired(r, nowMs)),
    [state.auditRooms, nowMs]
  );

  const routingSuggestions = useMemo(
    () => Array.from(new Set(['EU', 'FDA', 'DROP', DEFAULT_ROUTING, ...getUniqueRoutings(state.batches)])),
    [state.batches]
  );

  const [title, setTitle] = useState('');
  const [inspectorName, setInspectorName] = useState('');
  const [routingFilter, setRoutingFilter] = useState('');
  const [batchCodesText, setBatchCodesText] = useState('');
  const [durationPreset, setDurationPreset] = useState<DurationPreset>('24h');
  const [customExpiresAt, setCustomExpiresAt] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000))
  );
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewRoomId, setPreviewRoomId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const previewRoom: AuditRoomRecord | null = previewRoomId
    ? rooms.find((r) => r.id === previewRoomId) || null
    : null;

  const computedPreviewIso = useMemo(
    () => computePresetIso(durationPreset, customExpiresAt),
    [durationPreset, customExpiresAt, nowMs]
  );

  const toggleBatchCodeChip = (code: string) => {
    const clean = code.toUpperCase();
    const parts = batchCodesText
      .split(/[,،\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (parts.includes(clean)) {
      setBatchCodesText(parts.filter((p) => p !== clean).join(', '));
    } else {
      setBatchCodesText([...parts, clean].join(', '));
    }
  };

  const handleCopyText = (key: string, text: string) => {
    try {
      void navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const targetExpiresIso = computePresetIso(durationPreset, customExpiresAt);
    if (!targetExpiresIso) {
      setFeedback({ type: 'err', text: 'يرجى تحديد تاريخ ووقت انتهاء صحيحين.' });
      return;
    }

    setSubmitting(true);
    try {
      const codes = batchCodesText
        .split(/[,،\n]+/)
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      const res = await onCreateAuditRoom({
        title,
        inspectorName,
        routingFilter: routingFilter.trim() || undefined,
        batchCodes: codes,
        expiresAt: targetExpiresIso,
      });
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({
          type: 'ok',
          text: res.message || 'تم إنشاء رابط التقرير المؤقت بنجاح. يمكنك نسخه ومشاركته الآن.',
        });
        setTitle('');
        setInspectorName('');
        setRoutingFilter('');
        setBatchCodesText('');
        setDurationPreset('24h');
        setCustomExpiresAt(toLocalDateTimeInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000)));
        setShowForm(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!canManage) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
        <Lock className="mx-auto h-8 w-8 text-amber-600" />
        <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
          غرف المراجعة محصورة للمشرف العام ومدير النظام
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          يتيح هذا القسم إنشاء روابط تقارير مؤقتة ومحددة النطاق للمفتشين الخارجيين دون كشف بيانات التكلفة أو المورّدين الآخرين.
        </p>
      </div>
    );
  }

  // Scoped Inspector Read-Only Preview
  if (previewRoom) {
    const codeSet = new Set(previewRoom.batchCodes.map((c) => c.toUpperCase()));
    const scopedBatches = state.batches.filter((b) => {
      const matchesRouting =
        !previewRoom.routingFilter ||
        getBatchRouting(b).toUpperCase() === previewRoom.routingFilter.toUpperCase();
      const matchesCode = codeSet.size === 0 || codeSet.has(b.batchCode.toUpperCase());
      return matchesRouting && matchesCode;
    });
    const scopedBatchIds = new Set(scopedBatches.map((b) => b.id));
    const batchById = new Map(scopedBatches.map((b) => [b.id, b]));
    const scopedMovements = state.movements
      .filter((m) => scopedBatchIds.has(m.batchId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const isExpired = isAuditRoomExpired(previewRoom, nowMs);
    const shareUrl = buildAuditShareUrl(previewRoom.accessCode);

    return (
      <div className="space-y-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setPreviewRoomId(null)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة لإدارة الغرف</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopyText(`prev-link-${previewRoom.id}`, shareUrl)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {copiedKey === `prev-link-${previewRoom.id}` ? (
                <Check className="h-4 w-4 text-emerald-600" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              <span>{copiedKey === `prev-link-${previewRoom.id}` ? 'تم نسخ الرابط' : 'نسخ رابط التقرير'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59]"
            >
              <Printer className="h-4 w-4" />
              <span>طباعة ملف المفتش</span>
            </button>
          </div>
        </div>

        {/* Read-Only Scope Header */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0F766E] dark:text-teal-400">
                <ShieldCheck className="h-4 w-4" />
                <span>غرفة مراجعة خارجية (للقراءة فقط)</span>
              </div>
              <h1 className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">
                {previewRoom.title}
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                المفتش / الجهة: <span className="font-medium text-slate-900 dark:text-white">{previewRoom.inspectorName}</span>
                <span className="mx-2">·</span>
                رمز الدخول: <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400">{previewRoom.accessCode}</span>
              </p>
            </div>
            <div className="text-left text-xs text-slate-500 dark:text-slate-400">
              <div>
                ينتهي ويُحذف في:{' '}
                <span className={`font-semibold tabular-nums ${isExpired ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'}`}>
                  {formatDateTimeAr(previewRoom.expiresAt)}
                </span>
              </div>
              <div className="mt-1">
                المدة المتبقية:{' '}
                <span className={`font-semibold ${previewRoom.active && !isExpired ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {!previewRoom.active ? 'موقوفة مؤقتاً' : formatRemainingAuditDurationAr(previewRoom.expiresAt, nowMs)}
                </span>
              </div>
              <div className="mt-1">
                النطاق:{' '}
                <span className="font-mono text-slate-900 dark:text-white">
                  {previewRoom.routingFilter || 'كل التوجيهات'}
                  {previewRoom.batchCodes.length > 0 ? ` · ${previewRoom.batchCodes.length} باتش محدد` : ''}
                </span>
              </div>
            </div>
          </div>

          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            يعرض هذا الملف فقط الباتشات وحركات التشغيل الواقعة ضمن نطاق الفحص المحدد، مع حجب بيانات التكلفة المالية وتقييمات المورّدين الأخرى تلقائياً.
          </p>
        </section>

        {/* Scoped Batches */}
        <section className="space-y-4">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            الباتشات ضمن نطاق المراجعة ({scopedBatches.length})
          </div>
          {scopedBatches.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              لا توجد باتشات مطابقة لنطاق هذه الغرفة حالياً.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {scopedBatches.map((b) => {
                const item = state.items.find((i) => i.id === b.itemId);
                const mvCount = scopedMovements.filter((m) => m.batchId === b.id).length;
                return (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">{b.batchCode}</span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <RoutingTag routing={b.routing} />
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="font-mono text-slate-500">V{b.docVersion ?? 1}</span>
                        </div>
                        <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-white">
                          {item?.name || '—'}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {STATUS_LABEL[b.status]} · صلاحية حتى {formatDateAr(b.expiryDate)}
                        </div>
                      </div>
                      <BatchQrCode
                        value={buildBatchQrPayload(b, item)}
                        size={68}
                        label={`تحقق ${b.batchCode}`}
                      />
                    </div>

                    <dl className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                      <div>
                        <dt className="text-slate-500">المستلم</dt>
                        <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(b.receivedQty)} {item?.unit}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">المصنّع</dt>
                        <dd className="font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                          {formatNumber(b.manufacturedQty)} {item?.unit}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">الحركات</dt>
                        <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {mvCount}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Scoped Movements */}
        {scopedMovements.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
              سجل الحركات المرتبطة ({scopedMovements.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">الوقت</th>
                    <th className="px-4 py-3">الباتش</th>
                    <th className="px-4 py-3">المرحلة</th>
                    <th className="px-4 py-3">الموقع</th>
                    <th className="px-4 py-3">المسؤول</th>
                    <th className="px-4 py-3">أمر الشغل / الخط</th>
                    <th className="px-4 py-3 text-left">الكمية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scopedMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateTimeAr(m.createdAt)}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">{m.batchCode}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {m.stage === 'receiving' ? 'استلام' : m.stage === 'manufacturing' ? 'تصنيع' : 'تعبئة'}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {getMovementLocation(m, batchById)}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{m.performedByName}</td>
                      <td className="px-4 py-3 font-mono text-slate-500">{m.workOrderCode || m.lineName || '—'}</td>
                      <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatNumber(m.quantity)} {m.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F766E] dark:text-teal-400">
            <ShieldCheck className="h-4 w-4" />
            <span>روابط تقارير مؤقتة ذاتية الحذف عند الانتهاء</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            غرف وروابط المراجعة المؤقتة
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            أنشئ رابط تقرير للقراءة فقط بمدة محددة للمفتشين أو العملاء. عند انتهاء المدة يتوقف الرابط ويتم محو الكود نهائياً من قاعدة البيانات.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>إنشاء رابط تقرير مؤقت</span>
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-sm font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span className="flex-1">{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 opacity-70 hover:opacity-100"
            aria-label="إغلاق الرسالة"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            إعداد رابط وغرفة المراجعة المؤقتة
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                عنوان التقرير / الغرفة
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: مراجعة شحنات الاتحاد الأوروبي"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                اسم المفتش أو الجهة
              </label>
              <input
                required
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
                placeholder="مثال: هيئة سلامة الغذاء"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                نطاق التوجيه (اختياري)
              </label>
              <input
                dir="auto"
                list="audit-room-routing-suggestions"
                value={routingFilter}
                onChange={(e) => setRoutingFilter(e.target.value)}
                placeholder="اتركه فارغاً لكل التوجيهات"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <datalist id="audit-room-routing-suggestions">
                {routingSuggestions.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Link Validity Duration Picker */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Clock className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                <span>مدة صلاحية الرابط قبل المحو التلقائي من قاعدة البيانات</span>
              </label>
              {computedPreviewIso && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  يُحذف تلقائياً في:{' '}
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {formatDateTimeAr(computedPreviewIso)}
                  </strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {DURATION_PRESETS.map((opt) => {
                const active = durationPreset === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setDurationPreset(opt.key)}
                    className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#0F766E] bg-[#0F766E] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {durationPreset === 'custom' && (
              <div className="max-w-xs pt-1">
                <label className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  تاريخ ووقت انتهاء الصلاحية
                </label>
                <input
                  type="datetime-local"
                  required
                  dir="ltr"
                  value={customExpiresAt}
                  min={toLocalDateTimeInputValue(new Date(Date.now() + 5 * 60 * 1000))}
                  onChange={(e) => setCustomExpiresAt(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              أرقام باتشات محددة (اختياري — مفصولة بفاصلة)
            </label>
            <input
              dir="ltr"
              value={batchCodesText}
              onChange={(e) => setBatchCodesText(e.target.value)}
              placeholder="مثال: B-2026-001, B-2026-002 (اتركه فارغاً لتضمين كل الباتشات المطابقة للتوجيه)"
              className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            {state.batches.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {state.batches.slice(0, 12).map((b) => {
                  const selected = batchCodesText
                    .toUpperCase()
                    .split(/[,،\s]+/)
                    .includes(b.batchCode.toUpperCase());
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => toggleBatchCodeChip(b.batchCode)}
                      className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                        selected
                          ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:border-teal-400 dark:text-teal-300'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {b.batchCode}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
            >
              {submitting ? 'جاري الإنشاء...' : 'إنشاء وتوليد رابط التقرير'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Rooms List */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {rooms.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            لا توجد روابط مراجعة نشطة حالياً. أنشئ رابطاً مؤقتاً لتجهيز تقرير فحص محدد النطاق لأي مفتش أو عميل.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {rooms.map((room) => {
              const shareUrl = buildAuditShareUrl(room.accessCode);
              const remainingLabel = formatRemainingAuditDurationAr(room.expiresAt, nowMs);
              return (
                <li
                  key={room.id}
                  className="flex flex-col gap-4 px-5 py-4"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">{room.title}</span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="font-mono text-xs font-semibold text-[#0F766E] dark:text-teal-400">
                          {room.accessCode}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(`code-${room.id}`, room.accessCode)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400"
                          title="نسخ رمز الدخول"
                        >
                          {copiedKey === `code-${room.id}` ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedKey === `code-${room.id}` ? 'نُسخ الكود' : 'نسخ الكود'}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>المفتش: {room.inspectorName}</span>
                        <span>·</span>
                        <span>
                          النطاق:{' '}
                          {room.routingFilter ? <RoutingTag routing={room.routingFilter} className="text-[11px]" /> : 'كل التوجيهات'}
                          {room.batchCodes.length > 0 ? ` (${room.batchCodes.length} باتش)` : ''}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">ينتهي ويُحذف: {formatDateTimeAr(room.expiresAt)}</span>
                        <span>·</span>
                        <span
                          className={`font-semibold ${
                            !room.active
                              ? 'text-slate-500'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {!room.active ? 'موقوفة مؤقتاً' : `نشط (${remainingLabel})`}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyText(`url-${room.id}`, shareUrl)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 text-xs font-semibold text-white hover:bg-[#115E59]"
                      >
                        {copiedKey === `url-${room.id}` ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedKey === `url-${room.id}` ? 'تم نسخ الرابط' : 'نسخ رابط التقرير'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenShareLink(room.accessCode)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>فتح الرابط</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPreviewRoomId(room.id)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>معاينة</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (submitting) return;
                          setSubmitting(true);
                          try {
                            const res = await onToggleAuditRoom(room.id);
                            if (res.error) {
                              setFeedback({ type: 'err', text: res.error });
                            } else if (res.message) {
                              setFeedback({ type: 'ok', text: res.message });
                            }
                          } finally {
                            setSubmitting(false);
                          }
                        }}
                        disabled={submitting}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{room.active ? 'إيقاف' : 'تفعيل'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (submitting) return;
                          setSubmitting(true);
                          try {
                            const res = await onDeleteAuditRoom(room.id);
                            if (res.error) {
                              setFeedback({ type: 'err', text: res.error });
                            } else if (res.message) {
                              setFeedback({ type: 'ok', text: res.message });
                            }
                          } finally {
                            setSubmitting(false);
                          }
                        }}
                        disabled={submitting}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/70 px-3 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-60 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                        title="حذف الرابط والكود نهائياً من قاعدة البيانات"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>حذف الآن</span>
                      </button>
                    </div>
                  </div>

                  {/* Direct Link Display */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-950/70">
                    <span className="text-slate-500 shrink-0">الرابط المباشر:</span>
                    <span dir="ltr" className="flex-1 truncate text-left font-mono text-slate-700 dark:text-slate-300">
                      {shareUrl}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
