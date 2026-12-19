import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  GitBranch,
  Printer,
  RotateCcw,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import type { AppDatabaseState, AppUser } from '../types/domain';
import {
  formatCurrency,
  formatDateAr,
  formatDateTimeAr,
  formatNumber,
  getBatchFreeQty,
  getBatchRouting,
  getBlastRadius,
  hasPermission,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';
import { BatchQrCode } from './BatchQrCode';

type ActionResult = { error?: string; message?: string };

interface TraceabilityAndRecallViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  initialBatchId?: string | null;
  onOpenBatch: (batchId: string) => void;
  onTriggerStopShip: (batchId: string, reason: string) => ActionResult | Promise<ActionResult>;
  onReleaseStopShip: (stopOrderId: string, note: string) => ActionResult | Promise<ActionResult>;
}

export const TraceabilityAndRecallView: React.FC<TraceabilityAndRecallViewProps> = ({
  state,
  currentUser,
  initialBatchId,
  onOpenBatch,
  onTriggerStopShip,
  onReleaseStopShip,
}) => {
  const canStopShip = hasPermission(currentUser, state.rolePermissions, 'trigger_stop_ship');
  const canViewFinance = hasPermission(currentUser, state.rolePermissions, 'view_financial_impact');

  const [selectedBatchId, setSelectedBatchId] = useState(initialBatchId || state.batches[0]?.id || '');
  const [recallElapsedMs, setRecallElapsedMs] = useState<number | null>(null);
  const [stopReason, setStopReason] = useState('');
  const [showStopForm, setShowStopForm] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submittingStop, setSubmittingStop] = useState(false);

  const effectiveBatchId = state.batches.some((b) => b.id === selectedBatchId)
    ? selectedBatchId
    : state.batches[0]?.id || '';

  const blast = useMemo(() => {
    if (!effectiveBatchId) return null;
    const t0 = performance.now();
    const res = getBlastRadius(state, effectiveBatchId);
    const elapsed = Math.max(1, Math.round(performance.now() - t0));
    if (res && recallElapsedMs === null) {
      // handled lazily via button
    }
    void elapsed;
    return res;
  }, [state, effectiveBatchId, recallElapsedMs]);

  const activeStopOrders = (state.stopShipOrders || []).filter((s) => s.status === 'active');

  const handleRunMockRecall = () => {
    const t0 = performance.now();
    getBlastRadius(state, effectiveBatchId);
    setRecallElapsedMs(Math.max(1, Math.round(performance.now() - t0)));
    setFeedback({ type: 'ok', text: 'تم استخراج تقرير محاكاة الاستدعاء الكامل ونطاق انتشار الخطر.' });
  };

  const handleStopShipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveBatchId || submittingStop) return;
    setSubmittingStop(true);
    try {
      const res = await onTriggerStopShip(effectiveBatchId, stopReason);
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: res.message || 'تم تجميد الباتشات المرتبطة.' });
        setStopReason('');
        setShowStopForm(false);
      }
    } finally {
      setSubmittingStop(false);
    }
  };

  const item = blast ? state.items.find((i) => i.id === blast.rootBatch.itemId) : undefined;
  const movements = useMemo(
    () =>
      blast
        ? state.movements
            .filter((m) => blast.affectedBatches.some((b) => b.id === m.batchId))
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        : [],
    [blast, state.movements]
  );

  const docVersion = blast?.rootBatch.docVersion ?? 1;
  const qrPayload = blast
    ? `TRACK|${blast.rootBatch.batchCode}|V${docVersion}|${getBatchRouting(blast.rootBatch)}|${blast.rootBatch.updatedAt.slice(0, 10)}`
    : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            التتبع الكامل ومحاكاة الاستدعاء
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            خريطة الأصل والفروع، نطاق انتشار الخطر، قرار إيقاف الشحن الفوري، والملف الرسمي الجاهز للطباعة والتوقيع.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {blast && (
            <>
              <button
                type="button"
                onClick={handleRunMockRecall}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap"
              >
                <Timer className="h-4 w-4" />
                <span>محاكاة استدعاء سريعة</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة الملف الرسمي</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Selector Bar */}
      <div className="no-print flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
            اختر الباتش محل التتبع:
          </label>
          <select
            value={effectiveBatchId}
            onChange={(e) => {
              setSelectedBatchId(e.target.value);
              setRecallElapsedMs(null);
              setFeedback(null);
            }}
            className="min-h-[42px] min-w-[220px] flex-1 max-w-md rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          >
            {state.batches.length === 0 ? (
              <option value="">لا توجد باتشات مسجلة بعد</option>
            ) : (
              state.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchCode} [{getBatchRouting(b)}] — {state.items.find((i) => i.id === b.itemId)?.name || ''}
                </option>
              ))
            )}
          </select>
        </div>

        {canStopShip && blast && !blast.rootBatch.stopShipActive && (
          <button
            type="button"
            onClick={() => setShowStopForm((s) => !s)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 whitespace-nowrap"
          >
            <AlertOctagon className="h-4 w-4" />
            <span>إيقاف شحن فوري للطوارئ</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`no-print rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'err'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
              : 'border-teal-200 bg-teal-50 text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-200'
          }`}
        >
          {feedback.text}
          {recallElapsedMs !== null && feedback.type === 'ok' && (
            <span className="mr-2 font-mono font-bold">({recallElapsedMs} ms)</span>
          )}
        </div>
      )}

      {showStopForm && blast && canStopShip && (
        <form
          onSubmit={handleStopShipSubmit}
          className="no-print space-y-3 rounded-xl border border-red-300 bg-red-50/70 p-5 dark:border-red-900/60 dark:bg-red-950/30"
        >
          <h2 className="text-sm font-bold text-red-800 dark:text-red-200">
            تأكيد تجميد {blast.affectedBatches.length} باتش فوراً (الأصل وكافة الفروع المرتبطة)
          </h2>
          <p className="text-xs text-red-700 dark:text-red-300">
            سيشمل القرار: <span className="font-mono font-semibold">{blast.affectedBatches.map((b) => b.batchCode).join(' ، ')}</span>
          </p>
          <input
            required
            value={stopReason}
            onChange={(e) => setStopReason(e.target.value)}
            placeholder="سبب إيقاف الشحن الفوري (مثال: اشتباه عدم مطابقة أو بلاغ عميل)..."
            className="min-h-[42px] w-full rounded-lg border border-red-200 bg-white px-3 text-sm text-slate-900 dark:border-red-900/60 dark:bg-slate-950 dark:text-white"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="min-h-[40px] rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              تفعيل التجميد الفوري الآن
            </button>
            <button
              type="button"
              onClick={() => setShowStopForm(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {/* Active Stop-Ship Orders */}
      {activeStopOrders.length > 0 && (
        <section className="rounded-xl border border-red-300 bg-red-50/60 p-5 dark:border-red-900/60 dark:bg-red-950/30">
          <h2 className="flex items-center gap-2 text-sm font-bold text-red-800 dark:text-red-200">
            <AlertOctagon className="h-4 w-4" />
            <span>أوامر إيقاف الشحن النشطة ({activeStopOrders.length})</span>
          </h2>
          <ul className="mt-3 divide-y divide-red-200/70 dark:divide-red-900/40">
            {activeStopOrders.map((ord) => (
              <li key={ord.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-red-900 dark:text-red-100">
                    {ord.rootBatchCode} · ({ord.affectedBatchCodes.join('، ')})
                  </div>
                  <p className="mt-0.5 text-xs text-red-800 dark:text-red-200">{ord.reason}</p>
                  <p className="mt-0.5 text-[11px] text-red-700/80 dark:text-red-300/80">
                    بواسطة {ord.triggeredByName} · {formatDateTimeAr(ord.triggeredAt)}
                    {canViewFinance && ord.valueAtRisk > 0 ? ` · القيمة المجمدة: ${formatCurrency(ord.valueAtRisk)}` : ''}
                  </p>
                </div>
                {canStopShip && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (submittingStop) return;
                      setSubmittingStop(true);
                      try {
                        const res = await onReleaseStopShip(ord.id, 'تم الفحص والتحقق ورفع إيقاف الشحن');
                        setFeedback(res.error ? { type: 'err', text: res.error } : { type: 'ok', text: res.message || '' });
                      } finally {
                        setSubmittingStop(false);
                      }
                    }}
                    disabled={submittingStop}
                    className="no-print inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>رفع الإيقاف</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!blast ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          لا توجد باتشات مسجلة بعد لاستخراج خريطة التتبع الكاملة.
        </div>
      ) : (
        /* Official Print-Ready Dossier Card */
        <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          {/* Document Header with Version & QR Verification */}
          <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                <span>ملف تتبع رسمي موثّق</span>
                <span>·</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  الإصدار V{docVersion}
                </span>
                <span>·</span>
                <span className="tabular-nums">{formatDateTimeAr(new Date().toISOString())}</span>
              </div>
              <h2 className="flex flex-wrap items-center gap-3 text-2xl font-bold text-slate-900 dark:text-white">
                <span dir="ltr" className="font-mono">{blast.rootBatch.batchCode}</span>
                <RoutingTag routing={blast.rootBatch.routing} className="text-sm" />
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {item?.name || '—'} ({item?.sku || '—'}) · المورّد: {blast.rootBatch.supplier} · الموقع: {blast.rootBatch.warehouseLocation}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                الإنتاج: {formatDateAr(blast.rootBatch.productionDate)} · الصلاحية: {formatDateAr(blast.rootBatch.expiryDate)}
                {' · '}الرصيد الحر: <span className="font-mono font-semibold">{formatNumber(getBatchFreeQty(blast.rootBatch))}</span>
                {typeof blast.rootBatch.brix === 'number' && (
                  <>
                    {' · '}Brix: <span className="font-mono font-semibold">{blast.rootBatch.brix}%</span>
                  </>
                )}
                {(blast.rootBatch.pesticidesTested || (blast.rootBatch.pesticides?.length ?? 0) > 0) && (
                  <>
                    {' · '}المبيدات:{' '}
                    <span className="font-mono font-semibold">
                      {(blast.rootBatch.pesticides?.length ?? 0) === 0
                        ? 'خالٍ (0)'
                        : `${blast.rootBatch.pesticides!.length} (${blast.rootBatch.pesticides!.map((p) => `${p.name} ${p.concentration} ppm`).join('، ')})`}
                    </span>
                  </>
                )}
                {blast.rootBatch.allocatedQty ? (
                  <>
                    {' · '}المحجوز: <span className="font-mono font-semibold">{formatNumber(blast.rootBatch.allocatedQty)}</span>
                    {blast.rootBatch.allocationOrderCode ? ` (${blast.rootBatch.allocationOrderCode})` : ''}
                  </>
                ) : null}
              </p>
            </div>

            <div className="flex flex-col items-center rounded-lg border border-slate-200 bg-slate-50 p-2.5 shrink-0 dark:border-slate-700 dark:bg-white">
              <BatchQrCode value={qrPayload} size={86} />
              <span className="mt-1 font-mono text-[10px] text-slate-600" dir="ltr">
                VERIFY V{docVersion}
              </span>
            </div>
          </div>

          {/* Blast Radius Summary KPI Strip */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
            <div className="bg-slate-50/70 p-4 dark:bg-slate-950/50">
              <div className="text-xs text-slate-500">الباتشات المتأثرة</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {blast.affectedBatches.length}
              </div>
            </div>
            <div className="bg-slate-50/70 p-4 dark:bg-slate-950/50">
              <div className="text-xs text-slate-500">أوامر الشغل المرتبطة</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {blast.affectedWorkOrders.length}
              </div>
            </div>
            <div className="bg-slate-50/70 p-4 dark:bg-slate-950/50">
              <div className="text-xs text-slate-500">المتبقي ضمن النطاق</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0F766E] dark:text-teal-400">
                {formatNumber(blast.totalRemainingAffected)} {item?.unit || ''}
              </div>
            </div>
            <div className="bg-slate-50/70 p-4 dark:bg-slate-950/50">
              <div className="text-xs text-slate-500">
                {canViewFinance ? 'القيمة المعرّضة للخطر' : 'باتشات نفس الخط/الوردية'}
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                {canViewFinance
                  ? formatCurrency(blast.totalValueAtRisk)
                  : blast.sharedLineBatches.length}
              </div>
            </div>
          </div>

          {/* Lineage Tree (Parents / Children / Shared Line) */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <GitBranch className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>الباتشات الأصل (قبل التقسيم/الدمج)</span>
              </h3>
              {blast.parents.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">باتش مستلم مباشرة من المورّد.</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {blast.parents.map((p) => (
                    <li key={p.id} className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenBatch(p.id)}
                        className="font-mono font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        {p.batchCode}
                      </button>
                      <RoutingTag routing={p.routing} className="text-[11px]" />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <GitBranch className="h-3.5 w-3.5 text-sky-600" />
                <span>الباتشات الفرعية / المدمجة ({blast.descendants.length})</span>
              </h3>
              {blast.descendants.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">لا توجد باتشات فرعية أو مدمجة ناتجة عنه.</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {blast.descendants.map((d) => (
                    <li key={d.id} className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenBatch(d.id)}
                        className="font-mono font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        {d.batchCode}
                      </button>
                      <RoutingTag routing={d.routing} className="text-[11px]" />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                باتشات نفس الخط والوردية بنفس اليوم ({blast.sharedLineBatches.length})
              </h3>
              {blast.sharedLineBatches.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">لا يوجد تداخل على نفس الخط والوردية.</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {blast.sharedLineBatches.map((s) => (
                    <li key={s.id} className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenBatch(s.id)}
                        className="font-mono font-semibold text-amber-700 hover:underline dark:text-amber-400"
                      >
                        {s.batchCode}
                      </button>
                      <RoutingTag routing={s.routing} className="text-[11px]" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Full Movement Chronology */}
          <div>
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              التسلسل الزمني الكامل لكافة المراحل
            </h3>
            {movements.length === 0 ? (
              <p className="text-xs text-slate-500">لا توجد حركات مسجلة في هذا النطاق بعد.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">الوقت</th>
                      <th className="px-4 py-2.5">الباتش</th>
                      <th className="px-4 py-2.5">المرحلة</th>
                      <th className="px-4 py-2.5">الخط / أمر الشغل</th>
                      <th className="px-4 py-2.5">المنفّذ</th>
                      <th className="px-4 py-2.5 text-left">الكمية</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {movements.map((mv) => (
                      <tr key={mv.id}>
                        <td className="px-4 py-2.5 tabular-nums">{formatDateTimeAr(mv.createdAt)}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold">{mv.batchCode}</td>
                        <td className="px-4 py-2.5">
                          {mv.stage === 'receiving' ? 'الاستلام' : mv.stage === 'manufacturing' ? 'التصنيع' : 'التعبئة'}
                        </td>
                        <td className="px-4 py-2.5 font-mono">{mv.workOrderCode || mv.lineName || mv.referenceNo || '—'}</td>
                        <td className="px-4 py-2.5">{mv.performedByName}</td>
                        <td className="px-4 py-2.5 text-left font-mono font-semibold tabular-nums">
                          {formatNumber(mv.quantity)} {mv.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Print Signature Blocks */}
          <div className="grid grid-cols-2 gap-6 border-t border-slate-200 pt-6 sm:grid-cols-4 dark:border-slate-800">
            {['مهندس الاستلام', 'مهندس التصنيع', 'مهندس التعبئة', 'مدير الجودة / المشرف العام'].map((label) => (
              <div key={label} className="space-y-6">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</div>
                <div className="border-b border-dashed border-slate-400" />
                <div className="text-[10px] text-slate-400">الاسم والتوقيع والتاريخ</div>
              </div>
            ))}
          </div>
        </article>
      )}
    </div>
  );
};
