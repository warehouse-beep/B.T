import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Check, CheckCircle2, Pencil, X } from 'lucide-react';
import type { BatchRecord, ItemCatalog, StageMovement } from '../types/domain';
import {
  DEFAULT_GRADE_SUGGESTIONS,
  DEFAULT_ITEM_NATURE_SUGGESTIONS,
  checkNatureGradePackagingBalance,
  formatDateTimeAr,
  formatNumber,
  toLocalDateInputValue,
  type UpdateMovementInput,
} from '../services/dataService';

interface ActionResult {
  error?: string;
  message?: string;
}

interface EditMovementModalProps {
  movement: StageMovement | null;
  batches?: BatchRecord[];
  items?: ItemCatalog[];
  movements?: StageMovement[];
  locations: string[];
  grades: string[];
  itemNatures?: string[];
  canEditFields?: boolean;
  canEditDate?: boolean;
  onClose: () => void;
  onSave: (movementId: string, input: UpdateMovementInput) => ActionResult | Promise<ActionResult>;
}

const STAGE_LABEL_AR: Record<StageMovement['stage'], string> = {
  receiving: 'استلام',
  manufacturing: 'تصنيع',
  packaging: 'تعبئة وأمر شغل',
};

export const EditMovementModal: React.FC<EditMovementModalProps> = ({
  movement,
  batches = [],
  items = [],
  movements = [],
  locations,
  grades,
  itemNatures = [],
  canEditFields = true,
  canEditDate = false,
  onClose,
  onSave,
}) => {
  const [targetBatchId, setTargetBatchId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [operationDate, setOperationDate] = useState('');
  const [itemNature, setItemNature] = useState('');
  const [grade, setGrade] = useState('');
  const [location, setLocation] = useState('');
  const [workOrderCode, setWorkOrderCode] = useState('');
  const [lineName, setLineName] = useState('');
  const [shift, setShift] = useState<'صباحية' | 'مسائية' | 'ليلية'>('صباحية');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!movement) return;
    setTargetBatchId(movement.batchId);
    setQuantity(String(movement.quantity));
    setOperationDate(toLocalDateInputValue(movement.createdAt));
    setItemNature(movement.itemNature || '');
    setGrade(movement.grade || '');
    setLocation(movement.location || '');
    setWorkOrderCode(movement.workOrderCode || '');
    setLineName(movement.lineName || '');
    setShift(movement.shift || 'صباحية');
    setReferenceNo(movement.referenceNo || '');
    setNotes(movement.notes || '');
    setError('');
    setSubmitting(false);
  }, [movement]);

  const itemsById = useMemo(() => {
    const map = new Map<string, ItemCatalog>();
    for (const item of items) map.set(item.id, item);
    return map;
  }, [items]);

  const sourceBatch = useMemo(() => {
    if (!movement) return undefined;
    return batches.find((b) => b.id === movement.batchId);
  }, [batches, movement]);

  const selectedTargetBatch = useMemo(() => {
    if (!movement) return undefined;
    const id = targetBatchId || movement.batchId;
    return batches.find((b) => b.id === id) || sourceBatch;
  }, [batches, movement, sourceBatch, targetBatchId]);

  const chainCheck = useMemo(() => {
    if (!movement || !sourceBatch) {
      return {
        isMoving: false,
        itemMismatch: false,
        blockingError: null as string | null,
        sourceAfter: null as null | { rec: number; mfg: number; pkg: number; unit: string },
        targetAfter: null as null | { rec: number; mfg: number; pkg: number; unit: string },
      };
    }

    const effectiveTarget = selectedTargetBatch || sourceBatch;
    const isMoving = canEditFields && effectiveTarget.id !== sourceBatch.id;
    const srcUnit = itemsById.get(sourceBatch.itemId)?.unit || movement.unit || '';
    const tgtUnit = itemsById.get(effectiveTarget.itemId)?.unit || movement.unit || '';
    const itemMismatch = isMoving && effectiveTarget.itemId !== sourceBatch.itemId;

    const parsedQty = Number(quantity);
    const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? Number(parsedQty.toFixed(2)) : movement.quantity;
    const delta = Number((validQty - movement.quantity).toFixed(2));

    if (!canEditFields) {
      return {
        isMoving: false,
        itemMismatch: false,
        blockingError: null,
        sourceAfter: {
          rec: sourceBatch.receivedQty,
          mfg: sourceBatch.manufacturedQty,
          pkg: sourceBatch.packagedQty,
          unit: srcUnit,
        },
        targetAfter: null,
      };
    }

    const simulatedMv: StageMovement = {
      ...movement,
      batchId: effectiveTarget.id,
      batchCode: effectiveTarget.batchCode,
      itemId: effectiveTarget.itemId,
      quantity: validQty,
      itemNature: itemNature.trim() || undefined,
      grade: grade.trim() || undefined,
    };
    const simulatedMovements =
      movements.length > 0 ? movements.map((m) => (m.id === movement.id ? simulatedMv : m)) : [];

    if (!isMoving) {
      const nextRec =
        movement.stage === 'receiving'
          ? Number((sourceBatch.receivedQty + delta).toFixed(2))
          : sourceBatch.receivedQty;
      const nextMfg =
        movement.stage === 'manufacturing'
          ? Number((sourceBatch.manufacturedQty + delta).toFixed(2))
          : sourceBatch.manufacturedQty;
      const nextPkg =
        movement.stage === 'packaging'
          ? Number((sourceBatch.packagedQty + delta).toFixed(2))
          : sourceBatch.packagedQty;

      let blockingError: string | null = null;
      if (nextRec < 0 || nextMfg < 0 || nextPkg < 0) {
        blockingError = 'التعديل يؤدي إلى رصيد سالب للباتش.';
      } else if (movement.stage === 'receiving') {
        if (sourceBatch.maxCapacityQty !== undefined && nextRec > sourceBatch.maxCapacityQty) {
          blockingError = `إجمالي المستلم (${formatNumber(nextRec)} ${srcUnit}) يتجاوز الحد الأقصى للباتش (${formatNumber(sourceBatch.maxCapacityQty)} ${srcUnit}).`;
        } else if (nextRec < sourceBatch.manufacturedQty) {
          blockingError = `لا يمكن تقليل الاستلام إلى ${formatNumber(nextRec)} ${srcUnit} لأن هناك كمية مصنّعة (${formatNumber(sourceBatch.manufacturedQty)} ${srcUnit}) — عدّل مرحلة التصنيع أولاً.`;
        } else if (nextRec < sourceBatch.packagedQty) {
          blockingError = `لا يمكن تقليل الاستلام إلى ${formatNumber(nextRec)} ${srcUnit} لأن هناك كمية معبأة (${formatNumber(sourceBatch.packagedQty)} ${srcUnit}) — عدّل المراحل اللاحقة أولاً.`;
        }
      } else if (movement.stage === 'manufacturing') {
        if (sourceBatch.receivedQty <= 0) {
          blockingError = `لا يمكن تعديل التصنيع لعدم وجود استلام مسجل على الباتش ${sourceBatch.batchCode} — سجّل أو عدّل الاستلام أولاً.`;
        } else if (nextMfg < nextPkg) {
          blockingError = `إجمالي التصنيع بعد التعديل (${formatNumber(nextMfg)} ${srcUnit}) أقل من الكمية المعبأة بالفعل (${formatNumber(nextPkg)} ${srcUnit}) — عدّل مرحلة التعبئة أولاً.`;
        } else if (simulatedMovements.length > 0) {
          blockingError = checkNatureGradePackagingBalance(simulatedMovements, sourceBatch.id, srcUnit, sourceBatch.batchCode);
        }
      } else if (movement.stage === 'packaging') {
        if (sourceBatch.receivedQty <= 0 || sourceBatch.manufacturedQty <= 0) {
          blockingError = `لا يمكن تعديل التعبئة لعدم اكتمال المراحل السابقة (الاستلام والتصنيع) للباتش ${sourceBatch.batchCode} — عدّل المراحل السابقة أولاً.`;
        } else if (nextPkg > nextMfg) {
          blockingError = `إجمالي التعبئة بعد التعديل (${formatNumber(nextPkg)} ${srcUnit}) يتجاوز المصنّع (${formatNumber(nextMfg)} ${srcUnit}) — عدّل مرحلة التصنيع أولاً.`;
        } else if (simulatedMovements.length > 0) {
          blockingError = checkNatureGradePackagingBalance(simulatedMovements, sourceBatch.id, srcUnit, sourceBatch.batchCode);
        }
      }

      return {
        isMoving: false,
        itemMismatch: false,
        blockingError,
        sourceAfter: { rec: nextRec, mfg: nextMfg, pkg: nextPkg, unit: srcUnit },
        targetAfter: null,
      };
    }

    const srcAfterRec =
      movement.stage === 'receiving'
        ? Number((sourceBatch.receivedQty - movement.quantity).toFixed(2))
        : sourceBatch.receivedQty;
    const srcAfterMfg =
      movement.stage === 'manufacturing'
        ? Number((sourceBatch.manufacturedQty - movement.quantity).toFixed(2))
        : sourceBatch.manufacturedQty;
    const srcAfterPkg =
      movement.stage === 'packaging'
        ? Number((sourceBatch.packagedQty - movement.quantity).toFixed(2))
        : sourceBatch.packagedQty;

    const tgtAfterRec =
      movement.stage === 'receiving'
        ? Number((effectiveTarget.receivedQty + validQty).toFixed(2))
        : effectiveTarget.receivedQty;
    const tgtAfterMfg =
      movement.stage === 'manufacturing'
        ? Number((effectiveTarget.manufacturedQty + validQty).toFixed(2))
        : effectiveTarget.manufacturedQty;
    const tgtAfterPkg =
      movement.stage === 'packaging'
        ? Number((effectiveTarget.packagedQty + validQty).toFixed(2))
        : effectiveTarget.packagedQty;

    let blockingError: string | null = null;
    if (effectiveTarget.status === 'on_hold') {
      blockingError = `الباتش الهدف (${effectiveTarget.batchCode}) موقوف للجودة ولا يمكن نقل العملية إليه.`;
    } else if (srcAfterRec < 0 || srcAfterMfg < 0 || srcAfterPkg < 0) {
      blockingError = `نقل العملية يؤدي إلى رصيد سالب في الباتش ${sourceBatch.batchCode}.`;
    } else if (movement.stage === 'receiving' && srcAfterRec < sourceBatch.manufacturedQty) {
      blockingError = `لا يمكن نقل الاستلام من الباتش ${sourceBatch.batchCode} لأن هناك كمية مصنّعة (${formatNumber(sourceBatch.manufacturedQty)} ${srcUnit}) مرتبطة به — عدّل أو انقل مرحلة التصنيع أولاً.`;
    } else if (movement.stage === 'receiving' && srcAfterRec < sourceBatch.packagedQty) {
      blockingError = `لا يمكن نقل الاستلام من الباتش ${sourceBatch.batchCode} لأن هناك كمية معبأة (${formatNumber(sourceBatch.packagedQty)} ${srcUnit}) — عدّل المراحل اللاحقة أولاً.`;
    } else if (movement.stage === 'manufacturing' && srcAfterMfg < srcAfterPkg) {
      blockingError = `لا يمكن نقل التصنيع من الباتش ${sourceBatch.batchCode} لأن هناك كمية معبأة (${formatNumber(srcAfterPkg)} ${srcUnit}) مرتبطة به — عدّل أو انقل مرحلة التعبئة أولاً.`;
    } else if (movement.stage === 'receiving' && effectiveTarget.maxCapacityQty !== undefined && tgtAfterRec > effectiveTarget.maxCapacityQty) {
      blockingError = `نقل الكمية إلى الباتش ${effectiveTarget.batchCode} يجعل المستلم (${formatNumber(tgtAfterRec)} ${tgtUnit}) يتجاوز الحد الأقصى للباتش (${formatNumber(effectiveTarget.maxCapacityQty)} ${tgtUnit}).`;
    } else if (movement.stage === 'manufacturing' && effectiveTarget.receivedQty <= 0) {
      blockingError = `لا يمكن نقل التصنيع إلى الباتش ${effectiveTarget.batchCode} لأنه لم يُسجَّل له استلام بعد — عدّل أو سجّل مرحلة الاستلام أولاً.`;
    } else if (movement.stage === 'packaging' && (effectiveTarget.receivedQty <= 0 || effectiveTarget.manufacturedQty <= 0)) {
      blockingError = `لا يمكن نقل التعبئة إلى الباتش ${effectiveTarget.batchCode} لعدم اكتمال المراحل السابقة (الاستلام والتصنيع) — عدّل المراحل السابقة أولاً.`;
    } else if (movement.stage === 'packaging' && tgtAfterPkg > tgtAfterMfg) {
      blockingError = `نقل التعبئة إلى الباتش ${effectiveTarget.batchCode} يجعل المعبأ (${formatNumber(tgtAfterPkg)} ${tgtUnit}) يتجاوز المصنّع (${formatNumber(tgtAfterMfg)} ${tgtUnit}) — عدّل مرحلة التصنيع أولاً.`;
    } else if (simulatedMovements.length > 0 && movement.stage === 'manufacturing') {
      blockingError = checkNatureGradePackagingBalance(simulatedMovements, sourceBatch.id, srcUnit, sourceBatch.batchCode);
    } else if (simulatedMovements.length > 0 && movement.stage === 'packaging') {
      blockingError = checkNatureGradePackagingBalance(simulatedMovements, effectiveTarget.id, tgtUnit, effectiveTarget.batchCode);
    }

    return {
      isMoving: true,
      itemMismatch,
      blockingError,
      sourceAfter: { rec: srcAfterRec, mfg: srcAfterMfg, pkg: srcAfterPkg, unit: srcUnit },
      targetAfter: { rec: tgtAfterRec, mfg: tgtAfterMfg, pkg: tgtAfterPkg, unit: tgtUnit },
    };
  }, [
    canEditFields,
    grade,
    itemNature,
    itemsById,
    movement,
    movements,
    quantity,
    selectedTargetBatch,
    sourceBatch,
  ]);

  if (!movement) return null;

  const gradeOptions = Array.from(new Set([...DEFAULT_GRADE_SUGGESTIONS, ...grades]));
  const natureOptions = Array.from(new Set([...DEFAULT_ITEM_NATURE_SUGGESTIONS, ...itemNatures]));
  const showNatureField = movement.stage !== 'receiving' || Boolean(movement.itemNature);

  const sortedBatches = [...batches].sort((a, b) => a.batchCode.localeCompare(b.batchCode, 'en'));

  const getBatchOptionState = (b: BatchRecord): { disabled: boolean; note: string } => {
    if (b.id === movement.batchId) {
      return { disabled: false, note: 'الحالي' };
    }
    if (b.status === 'on_hold') {
      return { disabled: true, note: 'موقوف للجودة' };
    }
    if (movement.stage === 'manufacturing' && b.receivedQty <= 0) {
      return { disabled: true, note: 'بدون استلام' };
    }
    if (movement.stage === 'packaging' && (b.receivedQty <= 0 || b.manufacturedQty <= 0)) {
      return { disabled: true, note: 'بدون تصنيع/استلام' };
    }
    return { disabled: false, note: '' };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numQty = Number(quantity);
    if (!Number.isFinite(numQty) || numQty <= 0) {
      setError('يجب إدخال كمية أكبر من صفر.');
      return;
    }
    if (chainCheck.blockingError) {
      setError(chainCheck.blockingError);
      return;
    }
    if (movement.stage === 'packaging' && !workOrderCode.trim()) {
      setError('يجب ربط عملية التعبئة برقم أمر الشغل.');
      return;
    }
    if (canEditDate && !operationDate.trim()) {
      setError('يرجى إدخال تاريخ العملية.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const res = await onSave(movement.id, {
        quantity: canEditFields ? numQty : movement.quantity,
        targetBatchId: canEditFields ? targetBatchId || movement.batchId : undefined,
        itemNature: canEditFields
          ? showNatureField
            ? itemNature.trim()
            : undefined
          : movement.itemNature,
        grade: canEditFields ? grade.trim() : movement.grade,
        location: canEditFields ? location.trim() : movement.location,
        workOrderCode: canEditFields
          ? movement.stage === 'packaging'
            ? workOrderCode.trim().toUpperCase()
            : undefined
          : movement.stage === 'packaging'
          ? movement.workOrderCode
          : undefined,
        lineName: canEditFields
          ? movement.stage !== 'receiving'
            ? lineName.trim()
            : undefined
          : movement.lineName,
        shift: canEditFields ? shift : movement.shift,
        referenceNo: canEditFields
          ? movement.stage === 'receiving'
            ? referenceNo.trim()
            : undefined
          : movement.referenceNo,
        operationDate: canEditDate ? operationDate.trim() : undefined,
        notes: canEditFields ? notes.trim() : movement.notes,
      });
      if (res.error) {
        setError(res.error);
      } else {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const sourceItemName = sourceBatch ? itemsById.get(sourceBatch.itemId)?.name : undefined;
  const targetItemName = selectedTargetBatch ? itemsById.get(selectedTargetBatch.itemId)?.name : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Pencil className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
              <span>
                {canEditFields
                  ? `تعديل عملية ${STAGE_LABEL_AR[movement.stage]}`
                  : `تعديل تاريخ عملية ${STAGE_LABEL_AR[movement.stage]}`}
              </span>
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              الباتش <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{movement.batchCode}</span>
              {' · '}
              الكمية: <span className="font-mono font-semibold">{formatNumber(movement.quantity)} {movement.unit}</span>
              {' · '}
              {formatDateTimeAr(movement.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="إغلاق نافذة التعديل"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {(error || chainCheck.blockingError) && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error || chainCheck.blockingError}</span>
            </div>
          )}

          {!canEditFields && canEditDate && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              صلاحيتك الحالية تسمح بتعديل <strong>تاريخ العملية</strong> فقط؛ بقية البيانات ونقل الباتش للعرض.
            </div>
          )}

          {sortedBatches.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                <span>الباتش المرتبط بالعملية</span>
              </label>
              <select
                disabled={!canEditFields}
                value={targetBatchId || movement.batchId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setTargetBatchId(nextId);
                  setError('');
                  const nextBatch = batches.find((b) => b.id === nextId);
                  if (
                    nextBatch &&
                    sourceBatch &&
                    nextId !== movement.batchId &&
                    (!location.trim() || location.trim() === sourceBatch.warehouseLocation)
                  ) {
                    setLocation(nextBatch.warehouseLocation);
                  }
                }}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
              >
                {sortedBatches.map((b) => {
                  const itemObj = itemsById.get(b.itemId);
                  const stateInfo = getBatchOptionState(b);
                  const unitText = itemObj?.unit ? ` ${itemObj.unit}` : '';
                  return (
                    <option key={b.id} value={b.id} disabled={stateInfo.disabled}>
                      {b.batchCode} — {itemObj?.name || 'صنف غير معروف'} (مستلم: {formatNumber(b.receivedQty)} · مصنّع: {formatNumber(b.manufacturedQty)} · معبأ: {formatNumber(b.packagedQty)}{unitText})
                      {stateInfo.note ? ` [${stateInfo.note}]` : ''}
                    </option>
                  );
                })}
              </select>

              {chainCheck.itemMismatch && (
                <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/35 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    تنبيه: سيتم تغيير صنف هذه الحركة من <strong>{sourceItemName || 'غير محدد'}</strong> إلى{' '}
                    <strong>{targetItemName || 'غير محدد'}</strong> ليتوافق مع الباتش الهدف.
                  </span>
                </div>
              )}

              {sourceBatch && chainCheck.sourceAfter && (
                <div className="mt-2.5 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                    {chainCheck.blockingError ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span>فحص تسلسل المراحل بعد الحفظ</span>
                  </div>
                  <div className="space-y-1 text-slate-600 dark:text-slate-300">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {chainCheck.isMoving ? `المصدر (${sourceBatch.batchCode}):` : `${sourceBatch.batchCode}:`}
                      </span>
                      <span className="font-mono">
                        مستلم {formatNumber(chainCheck.sourceAfter.rec)} · مصنّع {formatNumber(chainCheck.sourceAfter.mfg)} · معبأ {formatNumber(chainCheck.sourceAfter.pkg)} {chainCheck.sourceAfter.unit}
                      </span>
                    </div>
                    {chainCheck.isMoving && selectedTargetBatch && chainCheck.targetAfter && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-1 dark:border-slate-800">
                        <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400">
                          الهدف ({selectedTargetBatch.batchCode}):
                        </span>
                        <span className="font-mono">
                          مستلم {formatNumber(chainCheck.targetAfter.rec)} · مصنّع {formatNumber(chainCheck.targetAfter.mfg)} · معبأ {formatNumber(chainCheck.targetAfter.pkg)} {chainCheck.targetAfter.unit}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                تاريخ العملية
              </label>
              <input
                type="date"
                required={canEditDate}
                disabled={!canEditDate}
                value={operationDate}
                onChange={(e) => setOperationDate(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
              />
              {!canEditDate && (
                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                  تعديل التاريخ يتطلب صلاحية «تحديد وتعديل تاريخ العمليات».
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                الكمية ({movement.unit || 'وحدة'}) *
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                required
                disabled={!canEditFields}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
              />
            </div>

            {showNatureField && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  طبيعة الصنف (اختياري)
                </label>
                <input
                  type="text"
                  list="edit-movement-natures-list"
                  disabled={!canEditFields}
                  value={itemNature}
                  onChange={(e) => setItemNature(e.target.value)}
                  placeholder="مثال: حب / شرائح / مكعبات / بيوريه"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                />
                <datalist id="edit-movement-natures-list">
                  {natureOptions.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                الدرجة (اختياري)
              </label>
              <input
                type="text"
                list="edit-movement-grades-list"
                disabled={!canEditFields}
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                placeholder="مثال: درجة أولى / درجة ثانية"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
              />
              <datalist id="edit-movement-grades-list">
                {gradeOptions.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                الموقع
              </label>
              <input
                type="text"
                list="edit-movement-locations-list"
                disabled={!canEditFields}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="مثال: عنبر 1 / ثلاجة A"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
              />
              <datalist id="edit-movement-locations-list">
                {locations.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                الوردية
              </label>
              <select
                disabled={!canEditFields}
                value={shift}
                onChange={(e) => setShift(e.target.value as 'صباحية' | 'مسائية' | 'ليلية')}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
              >
                <option value="صباحية">صباحية</option>
                <option value="مسائية">مسائية</option>
                <option value="ليلية">ليلية</option>
              </select>
            </div>

            {movement.stage === 'packaging' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  رقم أمر الشغل *
                </label>
                <input
                  type="text"
                  required
                  disabled={!canEditFields}
                  value={workOrderCode}
                  onChange={(e) => setWorkOrderCode(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm uppercase text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                />
              </div>
            )}

            {movement.stage !== 'receiving' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  خط التشغيل
                </label>
                <input
                  type="text"
                  disabled={!canEditFields}
                  value={lineName}
                  onChange={(e) => setLineName(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                />
              </div>
            )}

            {movement.stage === 'receiving' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  رقم المرجع / إذن التوريد
                </label>
                <input
                  type="text"
                  disabled={!canEditFields}
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                />
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              ملاحظات التعديل / التشغيل
            </label>
            <textarea
              rows={2}
              disabled={!canEditFields}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="اذكر سبب التعديل أو أي ملاحظة فنية..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting || Boolean(chainCheck.blockingError)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              <span>
                {submitting
                  ? 'جاري الحفظ...'
                  : canEditFields
                  ? chainCheck.isMoving
                    ? 'نقل الباتش وحفظ التعديل'
                    : 'حفظ التعديل وإعادة الحساب'
                  : 'حفظ تاريخ العملية'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
