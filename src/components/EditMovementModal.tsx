import React, { useEffect, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import type { StageMovement } from '../types/domain';
import {
  DEFAULT_GRADE_SUGGESTIONS,
  DEFAULT_ITEM_NATURE_SUGGESTIONS,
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
  locations,
  grades,
  itemNatures = [],
  canEditFields = true,
  canEditDate = false,
  onClose,
  onSave,
}) => {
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

  if (!movement) return null;

  const gradeOptions = Array.from(new Set([...DEFAULT_GRADE_SUGGESTIONS, ...grades]));
  const natureOptions = Array.from(new Set([...DEFAULT_ITEM_NATURE_SUGGESTIONS, ...itemNatures]));
  const showNatureField = movement.stage !== 'receiving' || Boolean(movement.itemNature);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numQty = Number(quantity);
    if (!Number.isFinite(numQty) || numQty <= 0) {
      setError('يجب إدخال كمية أكبر من صفر.');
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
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
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {!canEditFields && canEditDate && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              صلاحيتك الحالية تسمح بتعديل <strong>تاريخ العملية</strong> فقط؛ بقية البيانات للعرض.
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
              disabled={submitting}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              <span>
                {submitting
                  ? 'جاري الحفظ...'
                  : canEditFields
                  ? 'حفظ التعديل وإعادة الحساب'
                  : 'حفظ تاريخ العملية'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
