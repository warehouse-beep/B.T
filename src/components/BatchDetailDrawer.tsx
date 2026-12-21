import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  CheckCircle2,
  Factory,
  GitBranch,
  Package,
  Pencil,
  Printer,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AppUser,
  BatchRecord,
  BatchStatus,
  ItemCatalog,
  StageMovement,
} from '../types/domain';
import {
  DEFAULT_ROUTING,
  formatCurrency,
  formatDateAr,
  formatDateTimeAr,
  formatNumber,
  getBatchFreeQty,
  getBatchGradeBalances,
  getBatchNatureBalances,
  getBatchRouting,
  getDaysUntil,
  getUniqueGrades,
  getUniqueItemNatures,
  getUniqueLocations,
  getUniqueRoutings,
  type BatchQualitySpecsUpdate,
  type UpdateMovementInput,
} from '../services/dataService';
import { ROLE_META } from '../data/seed';
import { BatchBarcodeSvg } from './BatchBarcodeSvg';
import { BatchQrCode } from './BatchQrCode';
import { EditMovementModal } from './EditMovementModal';
import { RoutingTag } from './RoutingTag';
import { buildBatchQrPayload } from '../utils/scanParser';

const STATUS_LABEL: Record<BatchStatus, string> = {
  received: 'مستلم — بانتظار التصنيع',
  manufacturing: 'مصنّع — متاح للتعبئة',
  packaging: 'قيد التعبئة الجزئية',
  completed: 'مكتمل الصرف',
  on_hold: 'موقوف للجودة',
};

const STATUS_COLOR: Record<BatchStatus, string> = {
  received: 'text-slate-700 dark:text-slate-300',
  manufacturing: 'text-[#0F766E] dark:text-teal-400',
  packaging: 'text-sky-700 dark:text-sky-400',
  completed: 'text-emerald-700 dark:text-emerald-400',
  on_hold: 'text-red-700 dark:text-red-400',
};

type ActionResult = { error?: string; message?: string };

interface BatchDetailDrawerProps {
  batch: BatchRecord | null;
  item?: ItemCatalog;
  movements: StageMovement[];
  allBatches: BatchRecord[];
  allItems?: ItemCatalog[];
  canHold: boolean;
  canRoute: boolean;
  canEditMaxLimit?: boolean;
  canEditOperations?: boolean;
  canEditOperationDate?: boolean;
  canGenealogy?: boolean;
  canAllocate?: boolean;
  canViewFinance?: boolean;
  currentUser: AppUser;
  onClose: () => void;
  onToggleHold: (batchId: string, hold: boolean, reason: string) => void;
  onUpdateRouting: (
    batchIds: string[],
    routing: string,
    note?: string,
    specs?: BatchQualitySpecsUpdate
  ) => ActionResult | Promise<ActionResult>;
  onOpenItem: (itemId: string) => void;
  onSplitBatch?: (batchId: string, splitQty: number, suffix: string, routing: string, reason: string) => ActionResult | Promise<ActionResult>;
  onAllocateBatch?: (batchId: string, qty: number, workOrderCode: string) => ActionResult | Promise<ActionResult>;
  onEditMovement?: (movementId: string, input: UpdateMovementInput) => ActionResult | Promise<ActionResult>;
  onOpenTraceability?: (batchId: string) => void;
  onSelectBatch?: (batchId: string) => void;
}

export const BatchDetailDrawer: React.FC<BatchDetailDrawerProps> = ({
  batch,
  item,
  movements,
  allBatches,
  allItems,
  canHold,
  canRoute,
  canEditMaxLimit = false,
  canEditOperations = false,
  canEditOperationDate = false,
  canGenealogy = false,
  canAllocate = false,
  canViewFinance = false,
  onClose,
  onToggleHold,
  onUpdateRouting,
  onOpenItem,
  onSplitBatch,
  onAllocateBatch,
  onEditMovement,
  onOpenTraceability,
  onSelectBatch,
}) => {
  const [holdReason, setHoldReason] = useState('');
  const [showHoldForm, setShowHoldForm] = useState(false);
  const [editingRouting, setEditingRouting] = useState(false);
  const [routingDraft, setRoutingDraft] = useState('');
  const [routingNoteDraft, setRoutingNoteDraft] = useState('');
  const [brixDraft, setBrixDraft] = useState('');
  const [maxCapDraft, setMaxCapDraft] = useState('');
  const [editingMovement, setEditingMovement] = useState<StageMovement | null>(null);

  // Allocation & Split inline forms
  const [showAllocForm, setShowAllocForm] = useState(false);
  const [allocQty, setAllocQty] = useState('');
  const [allocOrder, setAllocOrder] = useState('');
  const [showSplitForm, setShowSplitForm] = useState(false);
  const [splitQty, setSplitQty] = useState('');
  const [splitSuffix, setSplitSuffix] = useState('B');
  const [splitRouting, setSplitRouting] = useState('');
  const [splitReason, setSplitReason] = useState('');
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!batch) return null;

  const canOpenEditModal = canEditOperations || canEditOperationDate;
  const currentRouting = getBatchRouting(batch);
  const routingSuggestions = Array.from(new Set(['EU', 'FDA', 'DROP', DEFAULT_ROUTING, ...getUniqueRoutings(allBatches)]));
  const gradeBalances = getBatchGradeBalances(movements, batch.id);
  const natureBalances = getBatchNatureBalances(movements, batch.id);
  const hasNatureBreakdown = natureBalances.some((n) => n.itemNature);
  const uniqueLocations = getUniqueLocations(allBatches, movements);
  const uniqueGrades = getUniqueGrades(movements);
  const uniqueNatures = getUniqueItemNatures(movements);

  const batchMovements = movements
    .filter((m) => m.batchId === batch.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const yieldPct =
    batch.receivedQty > 0 && batch.manufacturedQty > 0
      ? Math.round((batch.manufacturedQty / batch.receivedQty) * 1000) / 10
      : null;

  const daysLeft = getDaysUntil(batch.expiryDate);
  const freeQty = getBatchFreeQty(batch);
  const allocatedQty = batch.allocatedQty ?? 0;
  const parentBatches = (batch.parentBatchIds || [])
    .map((pid) => allBatches.find((b) => b.id === pid))
    .filter((b): b is BatchRecord => Boolean(b));
  const estRemainingValue = (item?.unitCost ?? 0) > 0 ? Number((batch.remainingQty * (item?.unitCost ?? 0)).toFixed(2)) : 0;

  const handleConfirmHold = (e: React.FormEvent) => {
    e.preventDefault();
    if (!holdReason.trim()) return;
    onToggleHold(batch.id, true, holdReason.trim());
    setHoldReason('');
    setShowHoldForm(false);
  };

  const handleSubmitAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAllocateBatch) return;
    const res = await onAllocateBatch(batch.id, Number(allocQty) || 0, allocOrder);
    if (res.error) {
      setActionFeedback({ type: 'err', text: res.error });
    } else {
      setActionFeedback({ type: 'ok', text: res.message || 'تم تحديث حجز الرصيد.' });
      setShowAllocForm(false);
      setAllocQty('');
      setAllocOrder('');
    }
  };

  const handleSubmitSplit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSplitBatch) return;
    const res = await onSplitBatch(batch.id, Number(splitQty) || 0, splitSuffix, splitRouting, splitReason);
    if (res.error) {
      setActionFeedback({ type: 'err', text: res.error });
    } else {
      setActionFeedback({ type: 'ok', text: res.message || 'تم تقسيم الباتش بنجاح.' });
      setShowSplitForm(false);
      setSplitQty('');
      setSplitSuffix('B');
      setSplitRouting('');
      setSplitReason('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold text-slate-900 dark:text-white">{batch.batchCode}</span>
              <span className="font-mono text-[11px] text-slate-400">V{batch.docVersion ?? 1}</span>
              {batch.sourceType === 'split' && (
                <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">· مقسّم</span>
              )}
              {batch.sourceType === 'merged' && (
                <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400">· مدمج</span>
              )}
              <span aria-hidden="true">·</span>
              <RoutingTag routing={batch.routing} />
              <span aria-hidden="true">·</span>
              <span>{item?.sku || '—'}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${STATUS_COLOR[batch.status]}`}>
                {STATUS_LABEL[batch.status]}
              </span>
            </div>
            <h2 className="mt-1 truncate text-lg font-bold text-slate-900 dark:text-white">
              {item ? (
                <button
                  type="button"
                  onClick={() => onOpenItem(item.id)}
                  className="hover:text-[#0F766E] hover:underline dark:hover:text-teal-400"
                >
                  {item.name}
                </button>
              ) : (
                'صنف غير معروف'
              )}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title="طباعة ملصق الباتش والباركود"
              aria-label="طباعة ملصق الباتش"
            >
              <Printer className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="إغلاق"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Stop-Ship Emergency Warning */}
          {batch.stopShipActive && (
            <div className="rounded-lg border border-red-400 bg-red-600/10 p-4 dark:border-red-700 dark:bg-red-950/60">
              <div className="flex items-center gap-2 text-sm font-bold text-red-800 dark:text-red-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>قرار إيقاف شحن طارئ فعّال</span>
              </div>
              {batch.stopShipReason && (
                <p className="mt-1.5 text-xs leading-5 text-red-800 dark:text-red-200">
                  السبب: {batch.stopShipReason}
                </p>
              )}
              {batch.stopShipByName && (
                <p className="mt-1 text-[11px] text-red-700/80 dark:text-red-300/80">
                  صدر بواسطة {batch.stopShipByName} · {batch.stopShipAt ? formatDateTimeAr(batch.stopShipAt) : ''}
                </p>
              )}
            </div>
          )}

          {/* Hold Warning */}
          {batch.status === 'on_hold' && !batch.stopShipActive && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900/60 dark:bg-red-950/40">
              <div className="flex items-center gap-2 text-sm font-semibold text-red-800 dark:text-red-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>هذا الباتش موقوف للجودة ومحظور من الصرف</span>
              </div>
              {batch.holdReason && (
                <p className="mt-1.5 text-xs leading-5 text-red-700 dark:text-red-200/90">
                  السبب: {batch.holdReason}
                </p>
              )}
            </div>
          )}

          {actionFeedback && (
            <div
              role={actionFeedback.type === 'err' ? 'alert' : 'status'}
              className={`no-print flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                actionFeedback.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200'
              }`}
            >
              <span>{actionFeedback.text}</span>
              <button type="button" onClick={() => setActionFeedback(null)} className="opacity-70 hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Traceability & Parent Lineage Shortcut */}
          {(onOpenTraceability || parentBatches.length > 0) && (
            <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="min-w-0 text-xs text-slate-600 dark:text-slate-300">
                {parentBatches.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-500">الأصل:</span>
                    {parentBatches.map((pb) => (
                      <button
                        key={pb.id}
                        type="button"
                        onClick={() => onSelectBatch?.(pb.id)}
                        className="font-mono font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        {pb.batchCode}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span>ملف تتبع كامل ومحاكاة استدعاء وإيقاف شحن فوري</span>
                )}
              </div>
              {onOpenTraceability && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTraceability(batch.id);
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 text-xs font-semibold text-white hover:bg-[#115E59]"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  <span>التتبع الكامل ومحاكاة الاستدعاء</span>
                </button>
              )}
            </div>
          )}

          {/* Quantities Summary Grid */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
            <div className="bg-white p-3.5 dark:bg-slate-900">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">المستلم</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
                {formatNumber(batch.receivedQty)}
              </div>
              <div className="text-[11px] text-slate-400">{item?.unit}</div>
            </div>
            <div className="bg-white p-3.5 dark:bg-slate-900">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">المصنّع</div>
              <div className="mt-1 font-mono text-lg font-semibold text-[#0F766E] tabular-nums dark:text-teal-400">
                {formatNumber(batch.manufacturedQty)}
              </div>
              <div className="text-[11px] text-slate-400">
                {yieldPct !== null ? `كفاءة ${yieldPct}%` : 'لم يُسجل بعد'}
              </div>
            </div>
            <div className="bg-white p-3.5 dark:bg-slate-900">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">المنصرف / التعبئة</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
                {formatNumber(batch.packagedQty)}
              </div>
              <div className="text-[11px] text-slate-400">{item?.unit}</div>
            </div>
            <div className="bg-white p-3.5 dark:bg-slate-900">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">الرصيد المتبقي</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
                {formatNumber(batch.remainingQty)}
              </div>
              <div className="text-[11px] text-slate-400">
                حر: {formatNumber(freeQty)}{allocatedQty > 0 ? ` · محجوز: ${formatNumber(allocatedQty)}` : ''}
              </div>
            </div>
          </div>

          {hasNatureBreakdown ? (
            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
              <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200">
                أرصدة الطبيعة والدرجات داخل الباتش
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-100 text-[11px] font-medium text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="px-3.5 py-2">طبيعة الصنف</th>
                      <th className="px-3 py-2">الدرجة</th>
                      <th className="px-3 py-2 text-left">المصنّع</th>
                      <th className="px-3 py-2 text-left">المعبأ</th>
                      <th className="px-3.5 py-2 text-left">المتاح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {natureBalances.map((n) => (
                      <tr key={n.key}>
                        <td className="px-3.5 py-2 font-semibold text-indigo-700 dark:text-indigo-300">
                          {n.itemNature || 'عام'}
                        </td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-200">{n.grade || '—'}</td>
                        <td className="px-3 py-2 text-left font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                          {formatNumber(n.manufacturedQty)}
                        </td>
                        <td className="px-3 py-2 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatNumber(n.packagedQty)}
                        </td>
                        <td className="px-3.5 py-2 text-left font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(n.availableToPackageQty)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            gradeBalances.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200">
                  أرصدة الدرجات داخل الباتش
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-slate-100 text-[11px] font-medium text-slate-500 dark:border-slate-800">
                      <tr>
                        <th className="px-3.5 py-2">الدرجة</th>
                        <th className="px-3 py-2 text-left">المستلم</th>
                        <th className="px-3 py-2 text-left">المصنّع</th>
                        <th className="px-3 py-2 text-left">المعبأ</th>
                        <th className="px-3.5 py-2 text-left">المتاح</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {gradeBalances.map((g) => (
                        <tr key={g.grade}>
                          <td className="px-3.5 py-2 font-semibold text-slate-900 dark:text-white">{g.grade}</td>
                          <td className="px-3 py-2 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {formatNumber(g.receivedQty)}
                          </td>
                          <td className="px-3 py-2 text-left font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                            {formatNumber(g.manufacturedQty)}
                          </td>
                          <td className="px-3 py-2 text-left font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {formatNumber(g.packagedQty)}
                          </td>
                          <td className="px-3.5 py-2 text-left font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatNumber(g.availableToPackageQty)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          )}

          {canViewFinance && estRemainingValue > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
              <span className="text-slate-600 dark:text-slate-400">القيمة التقديرية للرصيد المتبقي</span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                {formatCurrency(estRemainingValue)}
              </span>
            </div>
          )}

          {/* Soft Allocation & Split Controls */}
          {(canAllocate || canGenealogy) && batch.remainingQty > 0 && (
            <div className="no-print space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">الرصيد الحر المتاح: </span>
                  <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400">
                    {formatNumber(freeQty)} {item?.unit}
                  </span>
                  {allocatedQty > 0 && (
                    <span className="mr-2 text-slate-500 dark:text-slate-400">
                      · محجوز: <span className="font-mono font-semibold text-slate-900 dark:text-white">{formatNumber(allocatedQty)}</span>
                      {batch.allocationOrderCode ? ` (${batch.allocationOrderCode})` : ''}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canAllocate && onAllocateBatch && !batch.stopShipActive && batch.status !== 'on_hold' && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllocForm((v) => !v);
                        setShowSplitForm(false);
                        setAllocQty(String(allocatedQty || freeQty));
                        setAllocOrder(batch.allocationOrderCode || '');
                      }}
                      className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      حجز رصيد لطلبية
                    </button>
                  )}
                  {canGenealogy && onSplitBatch && batch.remainingQty > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowSplitForm((v) => !v);
                        setShowAllocForm(false);
                        setSplitRouting(currentRouting);
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      <span>تقسيم الباتش</span>
                    </button>
                  )}
                </div>
              </div>

              {showAllocForm && canAllocate && (
                <form onSubmit={handleSubmitAllocate} className="grid gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">الكمية المحجوزة (0 = فك الحجز)</label>
                    <input
                      type="number"
                      min="0"
                      max={batch.remainingQty}
                      step="0.01"
                      required
                      value={allocQty}
                      onChange={(e) => setAllocQty(e.target.value)}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">رمز الطلبية / أمر الشغل</label>
                    <input
                      dir="ltr"
                      value={allocOrder}
                      onChange={(e) => setAllocOrder(e.target.value)}
                      placeholder="مثال: WO-2026-01"
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <button type="submit" className="min-h-[36px] rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59]">
                      حفظ الحجز
                    </button>
                    <button type="button" onClick={() => setShowAllocForm(false)} className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                      إلغاء
                    </button>
                  </div>
                </form>
              )}

              {showSplitForm && canGenealogy && (
                <form onSubmit={handleSubmitSplit} className="grid gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">الكمية المقسّمة</label>
                    <input
                      type="number"
                      min="0.01"
                      max={Math.max(0.01, batch.remainingQty - 0.01)}
                      step="0.01"
                      required
                      value={splitQty}
                      onChange={(e) => setSplitQty(e.target.value)}
                      placeholder={`أقل من ${formatNumber(batch.remainingQty)}`}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">لاحقة الباتش الفرعي</label>
                    <input
                      dir="ltr"
                      required
                      value={splitSuffix}
                      onChange={(e) => setSplitSuffix(e.target.value)}
                      placeholder="B / EU / DROP"
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">توجيه الجزء الفرعي</label>
                    <input
                      dir="auto"
                      list="split-routing-suggestions"
                      value={splitRouting}
                      onChange={(e) => setSplitRouting(e.target.value)}
                      placeholder={DEFAULT_ROUTING}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <datalist id="split-routing-suggestions">
                      {routingSuggestions.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">سبب التقسيم</label>
                    <input
                      value={splitReason}
                      onChange={(e) => setSplitReason(e.target.value)}
                      placeholder="مثال: تحويل جزء للسوق المحلي"
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <button type="submit" className="min-h-[36px] rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59]">
                      تنفيذ التقسيم
                    </button>
                    <button type="button" onClick={() => setShowSplitForm(false)} className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                      إلغاء
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Key Metadata */}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-slate-200 pb-5 text-xs dark:border-slate-800">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">المورد</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">{batch.supplier}</dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">موقع التخزين</dt>
              <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">{batch.warehouseLocation}</dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">تاريخ الإنتاج</dt>
              <dd className="mt-0.5 font-medium text-slate-900 tabular-nums dark:text-slate-100">
                {formatDateAr(batch.productionDate)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">تاريخ الانتهاء</dt>
              <dd
                className={`mt-0.5 inline-flex items-center gap-1 font-medium tabular-nums ${
                  daysLeft <= 30
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {daysLeft <= 30 && <AlertTriangle className="h-3.5 w-3.5" />}
                {formatDateAr(batch.expiryDate)}
                <span className="text-slate-400">({daysLeft} يوم)</span>
              </dd>
            </div>
          </dl>

          {/* Max Batch Limit & Quality Lab Specs (Brix & Pesticides) */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-white">مواصفات الجودة والحد الأقصى للباتش</span>
              <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400">
                Brix: {typeof batch.brix === 'number' ? `${batch.brix}%` : 'غير مسجل'}
              </span>
            </div>

            {typeof batch.maxCapacityQty === 'number' && batch.maxCapacityQty > 0 && (
              <div className="space-y-1.5 rounded-md border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300">
                    الحد الأقصى للباتش: <strong className="font-mono">{formatNumber(batch.maxCapacityQty)} {item?.unit}</strong>
                  </span>
                  <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
                    {batch.receivedQty >= batch.maxCapacityQty
                      ? 'مكتمل الحد الأقصى'
                      : `يلزم لإتمام الحد: ${formatNumber(Math.max(0, Number((batch.maxCapacityQty - batch.receivedQty).toFixed(2))))} ${item?.unit || ''}`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div
                    className="h-full bg-[#0F766E]"
                    style={{
                      width: `${Math.min(100, Math.round((batch.receivedQty / batch.maxCapacityQty) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800">
              {(() => {
                const pests = batch.pesticides || [];
                const isTested = Boolean(batch.pesticidesTested) || pests.length > 0;
                if (!isTested) {
                  return <div className="text-slate-400">تحليل المبيدات: لم يُفحص بعد (يمكن إدخال التحليل من صفحة توجيه الباتشات).</div>;
                }
                if (pests.length === 0) {
                  return <div className="font-semibold text-emerald-700 dark:text-emerald-400">تحليل المبيدات: تم الفحص — خالٍ تماماً من المبيدات (0)</div>;
                }
                return (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-amber-700 dark:text-amber-400">
                      المبيدات المكتشفة ({pests.length}):
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {pests.map((p, idx) => (
                        <div
                          key={`${p.name}-${idx}`}
                          className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/60"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-100">{p.name}</span>
                          <span dir="ltr" className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {p.concentration} ppm
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Routing Panel */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">توجيه الباتش:</span>
                <RoutingTag routing={batch.routing} className="text-sm" />
              </div>
              {canRoute && !editingRouting && (
                <button
                  type="button"
                  onClick={() => {
                    setRoutingDraft(currentRouting === DEFAULT_ROUTING ? '' : currentRouting);
                    setRoutingNoteDraft(batch.routingNote || '');
                    setBrixDraft(batch.brix !== undefined ? String(batch.brix) : '');
                    setMaxCapDraft(batch.maxCapacityQty !== undefined ? String(batch.maxCapacityQty) : '');
                    setEditingRouting(true);
                  }}
                  className="no-print min-h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  تعديل التوجيه
                </button>
              )}
            </div>
            {batch.routingNote && !editingRouting && (
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">{batch.routingNote}</p>
            )}
            {batch.routingUpdatedAt && !editingRouting && (
              <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                آخر تعديل: {batch.routingUpdatedByName} · {formatDateTimeAr(batch.routingUpdatedAt)}
              </p>
            )}
            {canRoute && editingRouting && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const specs: BatchQualitySpecsUpdate = {
                    brix: brixDraft.trim() === '' ? null : Number(brixDraft),
                    ...(canEditMaxLimit
                      ? { maxCapacityQty: maxCapDraft.trim() === '' ? null : Number(maxCapDraft) }
                      : {}),
                  };
                  const res = await onUpdateRouting([batch.id], routingDraft, routingNoteDraft, specs);
                  if (res.error) {
                    setActionFeedback({ type: 'err', text: res.error });
                  } else {
                    setEditingRouting(false);
                  }
                }}
                className="no-print mt-3 space-y-2.5"
              >
                <input
                  type="text"
                  list="drawer-routing-suggestions"
                  autoFocus
                  dir="auto"
                  value={routingDraft}
                  onChange={(e) => setRoutingDraft(e.target.value)}
                  placeholder={`اكتب التوجيه (فارغ = ${DEFAULT_ROUTING})`}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <datalist id="drawer-routing-suggestions">
                  {routingSuggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                <div className={`grid gap-2 ${canEditMaxLimit ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    dir="ltr"
                    value={brixDraft}
                    onChange={(e) => setBrixDraft(e.target.value)}
                    placeholder="Brix %"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  {canEditMaxLimit && (
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      dir="ltr"
                      value={maxCapDraft}
                      onChange={(e) => setMaxCapDraft(e.target.value)}
                      placeholder="الحد الأقصى للباتش"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  )}
                </div>
                <input
                  type="text"
                  value={routingNoteDraft}
                  onChange={(e) => setRoutingNoteDraft(e.target.value)}
                  placeholder="ملاحظة التوجيه (اختياري)"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {routingSuggestions.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      dir="ltr"
                      onClick={() => setRoutingDraft(sug === DEFAULT_ROUTING ? '' : sug)}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    className="min-h-[38px] rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59]"
                  >
                    حفظ
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRouting(false)}
                    className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Printable Barcode & Label */}
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
            <div className="text-center text-[11px] text-slate-500 dark:text-slate-400">
              ملصق تتبع الباتش (قابل للمسح بالكاميرا) · Tracking System
            </div>
            <div className="mt-2 text-center text-xs">
              <span className="text-slate-500">التوجيه: </span>
              <RoutingTag routing={batch.routing} />
            </div>
            <div className="mt-3 flex flex-col items-center justify-center gap-4 sm:flex-row sm:justify-around">
              <div className="flex flex-col items-center gap-1.5">
                <BatchBarcodeSvg code={batch.batchCode} height={42} />
                <div className="font-mono text-xs font-semibold tracking-wider text-slate-900 dark:text-white">
                  {batch.batchCode}
                </div>
              </div>
              <div className="flex flex-col items-center gap-1">
                <BatchQrCode
                  value={buildBatchQrPayload(batch, item)}
                  size={84}
                  label={`رمز الباتش ${batch.batchCode}`}
                />
                <span className="text-[10px] text-slate-500 dark:text-slate-400">رمز التعبئة التلقائية</span>
              </div>
            </div>
          </div>

          {/* Supervisor / Admin Quality Hold Action */}
          {canHold && (
            <div className="no-print border-t border-slate-200 pt-4 dark:border-slate-800">
              {batch.status === 'on_hold' ? (
                <button
                  type="button"
                  onClick={() => onToggleHold(batch.id, false, 'تمت إعادة الفحص والموافقة من المشرف العام')}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>تحرير الباتش وإتاحته للتصنيع والتعبئة</span>
                </button>
              ) : !showHoldForm ? (
                <button
                  type="button"
                  onClick={() => setShowHoldForm(true)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <ShieldAlert className="h-4 w-4" />
                  <span>إيقاف الباتش مؤقتاً للجودة</span>
                </button>
              ) : (
                <form onSubmit={handleConfirmHold} className="space-y-3 rounded-lg border border-red-200 p-3.5 dark:border-red-900/60">
                  <label className="block text-xs font-medium text-red-800 dark:text-red-300">
                    سبب إيقاف الباتش (يظهر لجميع المهندسين ويُوثق في سجل التدقيق)
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={holdReason}
                    onChange={(e) => setHoldReason(e.target.value)}
                    placeholder="مثال: بانتظار نتيجة التحليل المخبري أو وجود تلف ظاهري في العبوات..."
                    className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="min-h-[38px] rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      تأكيد الإيقاف
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowHoldForm(false)}
                      className="min-h-[38px] rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      إلغاء
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Traceability Timeline */}
          <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              سلسلة حركات الباتش ({batchMovements.length})
            </h3>
            {batchMovements.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">لا توجد حركات مسجلة لهذا الباتش حتى الآن.</p>
            ) : (
              <ol className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                {batchMovements.map((mv) => {
                  const Icon =
                    mv.stage === 'receiving'
                      ? ArrowDownLeft
                      : mv.stage === 'manufacturing'
                      ? Factory
                      : Package;
                  const stageLabel =
                    mv.stage === 'receiving'
                      ? 'استلام خام'
                      : mv.stage === 'manufacturing'
                      ? 'تصنيع وإنتاج'
                      : 'صرف وتعبئة';
                  return (
                    <li key={mv.id} className="py-3.5 flex items-start gap-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                            <span>{stageLabel}</span>
                            {mv.itemNature && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                {mv.itemNature}
                              </span>
                            )}
                            {mv.grade && (
                              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300">
                                {mv.grade}
                              </span>
                            )}
                            {mv.workOrderCode && (
                              <span className="font-mono text-xs font-medium text-[#0F766E] dark:text-teal-400">
                                / {mv.workOrderCode}
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">
                              {formatNumber(mv.quantity)} {mv.unit}
                            </span>
                            {canOpenEditModal && onEditMovement && (
                              <button
                                type="button"
                                onClick={() => setEditingMovement(mv)}
                                title={canEditOperations ? 'تعديل العملية' : 'تعديل تاريخ العملية'}
                                aria-label={canEditOperations ? 'تعديل العملية' : 'تعديل تاريخ العملية'}
                                className="no-print inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>{canEditOperations ? 'تعديل' : 'التاريخ'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{mv.performedByName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{ROLE_META[mv.performedByRole].shortLabel}</span>
                          {(mv.location || batch.warehouseLocation) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                الموقع: {mv.location || batch.warehouseLocation}
                              </span>
                            </>
                          )}
                          {mv.lineName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{mv.lineName}</span>
                            </>
                          )}
                          {mv.referenceNo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{mv.referenceNo}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatDateTimeAr(mv.createdAt)}</span>
                        </div>
                        {mv.notes && (
                          <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
                            {mv.notes}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="no-print flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
            تتبع مترابط عبر جميع المراحل
          </span>
          <span className="tabular-nums">آخر تحديث: {formatDateTimeAr(batch.updatedAt)}</span>
        </div>
      </div>

      {canOpenEditModal && onEditMovement && (
        <EditMovementModal
          movement={editingMovement}
          batches={allBatches}
          items={allItems && allItems.length > 0 ? allItems : item ? [item] : []}
          movements={movements}
          locations={uniqueLocations}
          grades={uniqueGrades}
          itemNatures={uniqueNatures}
          canEditFields={canEditOperations}
          canEditDate={canEditOperationDate}
          onClose={() => setEditingMovement(null)}
          onSave={async (movementId, input) => {
            const res = await onEditMovement(movementId, input);
            if (res.message && !res.error) {
              setActionFeedback({ type: 'ok', text: res.message });
            }
            return res;
          }}
        />
      )}
    </div>
  );
};
