import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  FlaskConical,
  Plus,
  Route,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type { AppDatabaseState, AppUser, BatchRecord, PesticideEntry } from '../types/domain';
import {
  DEFAULT_ROUTING,
  formatDateTimeAr,
  formatNumber,
  getBatchRouting,
  getUniquePesticideNames,
  getUniqueRoutings,
  hasPermission,
  normalizePesticideName,
  type BatchQualitySpecsUpdate,
} from '../services/dataService';
import { RoutingTag } from './RoutingTag';

type ActionResult = { error?: string; message?: string };

interface PesticideDraftRow {
  name: string;
  concentration: string;
}

interface BatchRoutingViewProps {
  state: AppDatabaseState;
  currentUser: AppUser;
  onUpdateRouting: (
    batchIds: string[],
    routing: string,
    note?: string,
    specs?: BatchQualitySpecsUpdate
  ) => ActionResult | Promise<ActionResult>;
  onOpenBatch: (batchId: string) => void;
  onOpenItem: (itemId: string) => void;
}

const PRESET_SUGGESTIONS = ['EU', 'FDA', 'DROP', DEFAULT_ROUTING];

export const BatchRoutingView: React.FC<BatchRoutingViewProps> = ({
  state,
  currentUser,
  onUpdateRouting,
  onOpenBatch,
  onOpenItem,
}) => {
  const canRoute = hasPermission(currentUser, state.rolePermissions, 'manage_batch_routing');
  const canEditMaxLimit = hasPermission(currentUser, state.rolePermissions, 'manage_batch_max_limit');

  const [query, setQuery] = useState('');
  const [routingFilter, setRoutingFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkRouting, setBulkRouting] = useState('');
  const [bulkNote, setBulkNote] = useState('');

  // Quality Matching Filter state
  const [showQualityFilter, setShowQualityFilter] = useState(false);
  const [itemFilter, setItemFilter] = useState<string>('all');
  const [brixMin, setBrixMin] = useState('');
  const [brixMax, setBrixMax] = useState('');
  const [maxPesticideCount, setMaxPesticideCount] = useState('');
  const [excludeInput, setExcludeInput] = useState('');
  const [excludedPesticides, setExcludedPesticides] = useState<string[]>([]);
  const [limitPesticideName, setLimitPesticideName] = useState('');
  const [limitPesticideMax, setLimitPesticideMax] = useState('');
  const [onlyTestedPesticides, setOnlyTestedPesticides] = useState(false);

  // Single Batch Edit state (Routing + Max Capacity + Brix + Structured Pesticides)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRouting, setEditRouting] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editMaxCapacity, setEditMaxCapacity] = useState('');
  const [editBrix, setEditBrix] = useState('');
  const [editPesticidesTested, setEditPesticidesTested] = useState(false);
  const [editPesticides, setEditPesticides] = useState<PesticideDraftRow[]>([]);
  const [saving, setSaving] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const uniqueRoutings = useMemo(() => getUniqueRoutings(state.batches), [state.batches]);
  const uniquePesticideNames = useMemo(() => getUniquePesticideNames(state.batches), [state.batches]);
  const suggestionList = useMemo(() => {
    const merged = new Set<string>([...PRESET_SUGGESTIONS, ...uniqueRoutings]);
    return Array.from(merged);
  }, [uniqueRoutings]);

  const waitingCount = useMemo(
    () => state.batches.filter((b) => getBatchRouting(b) === DEFAULT_ROUTING).length,
    [state.batches]
  );
  const routedCount = state.batches.length - waitingCount;
  const customRoutingCount = uniqueRoutings.filter((r) => r !== DEFAULT_ROUTING).length;

  const activeQualityFilterCount = useMemo(() => {
    let count = 0;
    if (itemFilter !== 'all') count += 1;
    if (brixMin.trim() !== '' || brixMax.trim() !== '') count += 1;
    if (maxPesticideCount.trim() !== '') count += 1;
    if (excludedPesticides.length > 0) count += 1;
    if (limitPesticideName.trim() !== '' && limitPesticideMax.trim() !== '') count += 1;
    if (onlyTestedPesticides) count += 1;
    return count;
  }, [
    itemFilter,
    brixMin,
    brixMax,
    maxPesticideCount,
    excludedPesticides,
    limitPesticideName,
    limitPesticideMax,
    onlyTestedPesticides,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const minBrixNum = brixMin.trim() !== '' ? Number(brixMin) : null;
    const maxBrixNum = brixMax.trim() !== '' ? Number(brixMax) : null;
    const maxPestNum = maxPesticideCount.trim() !== '' ? Number(maxPesticideCount) : null;
    const excludedKeys = new Set(excludedPesticides.map(normalizePesticideName).filter(Boolean));
    const limitKey = normalizePesticideName(limitPesticideName);
    const limitConcNum = limitPesticideMax.trim() !== '' ? Number(limitPesticideMax) : null;
    const requiresPestTest =
      onlyTestedPesticides ||
      maxPestNum !== null ||
      excludedKeys.size > 0 ||
      (limitKey !== '' && limitConcNum !== null);

    return state.batches.filter((b) => {
      const r = getBatchRouting(b);
      if (routingFilter !== 'all' && r.toLowerCase() !== routingFilter.toLowerCase()) return false;
      if (itemFilter !== 'all' && b.itemId !== itemFilter) return false;

      if (minBrixNum !== null && Number.isFinite(minBrixNum)) {
        if (typeof b.brix !== 'number' || b.brix < minBrixNum) return false;
      }
      if (maxBrixNum !== null && Number.isFinite(maxBrixNum)) {
        if (typeof b.brix !== 'number' || b.brix > maxBrixNum) return false;
      }

      const pestList = b.pesticides || [];
      const isTested = Boolean(b.pesticidesTested) || pestList.length > 0;
      if (requiresPestTest && !isTested) return false;

      if (maxPestNum !== null && Number.isFinite(maxPestNum)) {
        if (pestList.length > maxPestNum) return false;
      }

      if (excludedKeys.size > 0) {
        const hasExcluded = pestList.some((p) => excludedKeys.has(normalizePesticideName(p.name)));
        if (hasExcluded) return false;
      }

      if (limitKey && limitConcNum !== null && Number.isFinite(limitConcNum)) {
        const found = pestList.find((p) => normalizePesticideName(p.name) === limitKey);
        if (found && found.concentration > limitConcNum) return false;
      }

      if (!q) return true;
      const item = state.items.find((i) => i.id === b.itemId);
      return (
        b.batchCode.toLowerCase().includes(q) ||
        r.toLowerCase().includes(q) ||
        (b.routingNote?.toLowerCase().includes(q) ?? false) ||
        b.supplier.toLowerCase().includes(q) ||
        pestList.some((p) => p.name.toLowerCase().includes(q)) ||
        (item?.name.toLowerCase().includes(q) ?? false) ||
        (item?.sku.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    state.batches,
    state.items,
    query,
    routingFilter,
    itemFilter,
    brixMin,
    brixMax,
    maxPesticideCount,
    excludedPesticides,
    limitPesticideName,
    limitPesticideMax,
    onlyTestedPesticides,
  ]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    const visibleIds = filtered.map((b) => b.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...visibleIds])));
    }
  };

  const clearQualityFilters = () => {
    setItemFilter('all');
    setBrixMin('');
    setBrixMax('');
    setMaxPesticideCount('');
    setExcludeInput('');
    setExcludedPesticides([]);
    setLimitPesticideName('');
    setLimitPesticideMax('');
    setOnlyTestedPesticides(false);
  };

  const addExcludedPesticide = () => {
    const clean = excludeInput.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    const key = normalizePesticideName(clean);
    if (!excludedPesticides.some((p) => normalizePesticideName(p) === key)) {
      setExcludedPesticides((prev) => [...prev, clean]);
    }
    setExcludeInput('');
  };

  const startEdit = (batch: BatchRecord) => {
    setEditingId(batch.id);
    const current = getBatchRouting(batch);
    setEditRouting(current === DEFAULT_ROUTING ? '' : current);
    setEditNote(batch.routingNote || '');
    setEditMaxCapacity(batch.maxCapacityQty !== undefined ? String(batch.maxCapacityQty) : '');
    setEditBrix(batch.brix !== undefined ? String(batch.brix) : '');
    const existingPests = batch.pesticides || [];
    setEditPesticidesTested(Boolean(batch.pesticidesTested) || existingPests.length > 0);
    setEditPesticides(
      existingPests.map((p) => ({
        name: p.name,
        concentration: String(p.concentration),
      }))
    );
    setFeedback(null);
  };

  const addPesticideRow = () => {
    setEditPesticides((prev) => [...prev, { name: '', concentration: '' }]);
    setEditPesticidesTested(true);
  };

  const updatePesticideRow = (index: number, field: keyof PesticideDraftRow, value: string) => {
    setEditPesticides((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
    if (field === 'name' && value.trim()) {
      setEditPesticidesTested(true);
    }
  };

  const removePesticideRow = (index: number) => {
    setEditPesticides((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveSingle = async (e: React.FormEvent, batchId: string) => {
    e.preventDefault();
    if (saving) return;

    const cleanPesticideEntries: PesticideEntry[] = [];
    for (const row of editPesticides) {
      const cleanName = row.name.trim();
      if (!cleanName && !row.concentration.trim()) continue;
      if (!cleanName) {
        setFeedback({ type: 'err', text: 'يرجى كتابة اسم المبيد لكل صف يحتوي على تركيز، أو حذف الصف الفارغ.' });
        return;
      }
      const conc = row.concentration.trim() === '' ? 0 : Number(row.concentration);
      if (!Number.isFinite(conc) || conc < 0) {
        setFeedback({ type: 'err', text: `تركيز المبيد (${cleanName}) يجب أن يكون رقماً غير سالب.` });
        return;
      }
      cleanPesticideEntries.push({ name: cleanName, concentration: conc });
    }

    const specs: BatchQualitySpecsUpdate = {
      brix: editBrix.trim() === '' ? null : Number(editBrix),
      ...(canEditMaxLimit
        ? { maxCapacityQty: editMaxCapacity.trim() === '' ? null : Number(editMaxCapacity) }
        : {}),
      pesticides: cleanPesticideEntries,
      pesticidesTested: cleanPesticideEntries.length > 0 ? true : editPesticidesTested,
    };

    setSaving(true);
    try {
      const res = await onUpdateRouting([batchId], editRouting, editNote, specs);
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: res.message || 'تم تحديث التوجيه والمواصفات.' });
        setEditingId(null);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApplyBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const res = await onUpdateRouting(selectedIds, bulkRouting, bulkNote);
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: res.message || 'تم تحديث التوجيه.' });
        setSelectedIds([]);
        setBulkRouting('');
        setBulkNote('');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetSelectedToWaiting = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await onUpdateRouting(selectedIds, DEFAULT_ROUTING, bulkNote || undefined);
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: res.message || 'تمت إعادة الباتشات إلى حالة الانتظار.' });
        setSelectedIds([]);
        setBulkRouting('');
        setBulkNote('');
      }
    } finally {
      setSaving(false);
    }
  };

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((b) => selectedIds.includes(b.id));

  const renderLabSpecsEditor = (batch: BatchRecord) => {
    const validRowCount = editPesticides.filter((r) => r.name.trim()).length;
    return (
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <FlaskConical className="h-4 w-4 text-[#0F766E]" />
            <span>مواصفات الجودة وسعة الباتش</span>
          </div>
          <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            عدد المبيدات المسجلة: {validRowCount}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              نسبة السكر (Brix %)
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="100"
              dir="ltr"
              value={editBrix}
              onChange={(e) => setEditBrix(e.target.value)}
              placeholder="مثال: 9.5"
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
              الحد الأقصى للباتش ({state.items.find((i) => i.id === batch.itemId)?.unit || 'وحدة'})
            </label>
            {canEditMaxLimit ? (
              <input
                type="number"
                step="0.01"
                min="0.01"
                dir="ltr"
                value={editMaxCapacity}
                onChange={(e) => setEditMaxCapacity(e.target.value)}
                placeholder="اختياري — مثال: 10000"
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-left font-mono text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            ) : (
              <div
                title="يتطلب صلاحية تحديد وتعديل الحد الأقصى للباتش"
                className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-100 px-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400"
              >
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {typeof batch.maxCapacityQty === 'number' ? formatNumber(batch.maxCapacityQty) : 'غير محدد'}
                </span>
                <span className="text-[11px]">للقراءة فقط</span>
              </div>
            )}
          </div>

          <div className="flex items-end">
            <label className="flex min-h-[40px] w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
              <input
                type="checkbox"
                checked={editPesticidesTested || validRowCount > 0}
                onChange={(e) => setEditPesticidesTested(e.target.checked)}
                className="h-4 w-4 accent-[#0F766E]"
              />
              <span>تم فحص المبيدات (خالٍ عند 0)</span>
            </label>
          </div>
        </div>

        {/* Dynamic Pesticide Repeater Fields */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              المبيدات المكتشفة وتركيزها (mg/kg أو ppm)
            </span>
            <button
              type="button"
              onClick={addPesticideRow}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#0F766E]/40 bg-[#0F766E]/10 px-3 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E]/15 dark:border-teal-500/40 dark:text-teal-300"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة مبيد</span>
            </button>
          </div>

          {editPesticides.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              لا توجد مبيدات مضافة. اضغط «إضافة مبيد» لإدخال اسم المبيد وتركيزه في حقول مستقلة، أو فعّل «تم فحص المبيدات» لتسجيله كباتش خالٍ (0).
            </p>
          ) : (
            <div className="space-y-2">
              {editPesticides.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-6 sm:col-span-7">
                    <input
                      type="text"
                      list="pesticide-name-suggestions"
                      dir="auto"
                      value={row.name}
                      onChange={(e) => updatePesticideRow(idx, 'name', e.target.value)}
                      placeholder="اسم المبيد (مثال: Carbendazim)"
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div className="col-span-4">
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      dir="ltr"
                      value={row.concentration}
                      onChange={(e) => updatePesticideRow(idx, 'concentration', e.target.value)}
                      placeholder="التركيز ppm"
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-left font-mono text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removePesticideRow(idx)}
                      title="حذف المبيد"
                      aria-label="حذف المبيد"
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F766E] dark:text-teal-400">
            <Route className="h-4 w-4" />
            <span>التصنيف والوجهة ومطابقة الجودة</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            توجيه الباتشات
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            حدد توجيه كل باتش (EU أو FDA أو DROP) وسجّل نسبة السكر (Brix %) والمبيدات وتركيزاتها، وابحث بمطابقة الجودة مباشرة.
          </p>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">إجمالي الباتشات</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {state.batches.length}
          </div>
        </div>
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            بدون توجيه (<span dir="ltr" className="font-mono">{DEFAULT_ROUTING}</span>)
          </div>
          <div className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${waitingCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
            {waitingCount}
          </div>
        </div>
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">باتشات موجّهة</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#0F766E] tabular-nums dark:text-teal-400">
            {routedCount}
          </div>
        </div>
        <div className="bg-white p-4 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">التوجيهات المستخدمة</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
            {customRoutingCount}
          </div>
        </div>
      </div>

      {!canRoute && (
        <div className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>عرض فقط: تعديل توجيه الباتشات يتطلب صلاحية «توجيه الباتشات وتعديل وجهتها» من مدير النظام.</span>
        </div>
      )}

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

      {/* Bulk Routing Bar */}
      {canRoute && selectedIds.length > 0 && (
        <form
          onSubmit={handleApplyBulk}
          className="rounded-xl border border-[#0F766E]/40 bg-teal-50/60 p-4 dark:border-teal-500/40 dark:bg-teal-950/30"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="shrink-0 text-sm font-semibold text-slate-900 dark:text-white">
              توجيه جماعي ({selectedIds.length} محدد)
            </div>
            <div className="grid flex-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                list="routing-suggestions"
                dir="auto"
                value={bulkRouting}
                onChange={(e) => setBulkRouting(e.target.value)}
                placeholder="اكتب التوجيه (مثال: EU، FDA، DROP)"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                placeholder="ملاحظة التوجيه (اختياري)"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-60 whitespace-nowrap"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ التوجيه'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleResetSelectedToWaiting}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
              >
                إرجاع إلى {DEFAULT_ROUTING}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="min-h-[42px] rounded-lg px-2.5 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-400"
              >
                إلغاء التحديد
              </button>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">اقتراحات سريعة:</span>
            {suggestionList.map((sug) => (
              <button
                key={sug}
                type="button"
                dir="ltr"
                onClick={() => setBulkRouting(sug === DEFAULT_ROUTING ? '' : sug)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                {sug}
              </button>
            ))}
          </div>
        </form>
      )}

      {/* Search & Quality Matching Filter Bar */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex w-full items-center gap-2 lg:max-w-xl">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث برقم الباتش أو الصنف أو اسم المبيد أو التوجيه..."
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white pr-10 pl-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowQualityFilter((v) => !v)}
              className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                showQualityFilter || activeQualityFilterCount > 0
                  ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:border-teal-500 dark:text-teal-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>مطابقة الجودة</span>
              {activeQualityFilterCount > 0 && (
                <span className="rounded bg-[#0F766E] px-1.5 py-0.5 font-mono text-[10px] text-white">
                  {activeQualityFilterCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setRoutingFilter('all')}
              className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                routingFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              الكل ({state.batches.length})
            </button>
            {uniqueRoutings.map((rt) => {
              const count = state.batches.filter((b) => getBatchRouting(b) === rt).length;
              return (
                <button
                  key={rt}
                  type="button"
                  dir="ltr"
                  onClick={() => setRoutingFilter(rt)}
                  className={`min-h-[34px] rounded-md px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap shrink-0 ${
                    routingFilter === rt
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {rt} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Advanced Quality Compliance Search Panel */}
        {showQualityFilter && (
          <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <FlaskConical className="h-4 w-4 text-[#0F766E]" />
                <span>بحث متقدم بمطابقة الصنف ونسبة السكر والمبيدات</span>
              </div>
              <div className="flex items-center gap-2">
                {activeQualityFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={clearQualityFilters}
                    className="text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                  >
                    مسح جميع الشروط
                  </button>
                )}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  الصنف المرتبط بالباتش
                </label>
                <select
                  value={itemFilter}
                  onChange={(e) => setItemFilter(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="all">كل الأصناف</option>
                  {state.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.sku})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Brix من (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    dir="ltr"
                    value={brixMin}
                    onChange={(e) => setBrixMin(e.target.value)}
                    placeholder="8.0"
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Brix إلى (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    dir="ltr"
                    value={brixMax}
                    onChange={(e) => setBrixMax(e.target.value)}
                    placeholder="12.0"
                    className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  أقصى عدد مبيدات مسموح
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  dir="ltr"
                  value={maxPesticideCount}
                  onChange={(e) => setMaxPesticideCount(e.target.value)}
                  placeholder="مثال: 0 (خالٍ) أو 3"
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex items-end">
                <label className="flex min-h-[40px] w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={
                      onlyTestedPesticides ||
                      maxPesticideCount.trim() !== '' ||
                      excludedPesticides.length > 0 ||
                      (limitPesticideName.trim() !== '' && limitPesticideMax.trim() !== '')
                    }
                    onChange={(e) => setOnlyTestedPesticides(e.target.checked)}
                    className="h-4 w-4 accent-[#0F766E]"
                  />
                  <span>الباتشات المفحوصة فقط</span>
                </label>
              </div>
            </div>

            <div className="grid gap-3 border-t border-slate-100 pt-3 lg:grid-cols-2 dark:border-slate-800">
              {/* Exclude specific pesticides */}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  خلو الباتش من مبيدات معينة (استبعاد)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    list="pesticide-name-suggestions"
                    dir="auto"
                    value={excludeInput}
                    onChange={(e) => setExcludeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addExcludedPesticide();
                      }
                    }}
                    placeholder="اكتب اسم مبيد للاستبعاد..."
                    className="min-h-[38px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={addExcludedPesticide}
                    className="min-h-[38px] shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    استبعاد
                  </button>
                </div>
                {excludedPesticides.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {excludedPesticides.map((pName) => (
                      <span
                        key={pName}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
                      >
                        <span>خالٍ من: {pName}</span>
                        <button
                          type="button"
                          onClick={() => setExcludedPesticides((prev) => prev.filter((x) => x !== pName))}
                          aria-label={`إزالة استبعاد ${pName}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Specific pesticide max concentration */}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                  التحقق من تركيز مبيد معين (أقل من أو يساوي)
                </label>
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    list="pesticide-name-suggestions"
                    dir="auto"
                    value={limitPesticideName}
                    onChange={(e) => setLimitPesticideName(e.target.value)}
                    placeholder="اسم المبيد"
                    className="col-span-7 min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <input
                    type="number"
                    step="0.0001"
                    min="0"
                    dir="ltr"
                    value={limitPesticideMax}
                    onChange={(e) => setLimitPesticideMax(e.target.value)}
                    placeholder="أقصى تركيز ppm"
                    className="col-span-5 min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-left font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">
                النتائج المطابقة: <strong className="font-mono text-slate-900 dark:text-white">{filtered.length}</strong> باتش
              </span>
              {canRoute && filtered.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(filtered.map((b) => b.id))}
                  className="rounded-lg border border-[#0F766E]/40 bg-[#0F766E]/10 px-3 py-1.5 font-semibold text-[#0F766E] hover:bg-[#0F766E]/15 dark:text-teal-300"
                >
                  تحديد النتائج المطابقة ({filtered.length}) للتوجيه الجماعي
                </button>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Datalists for routing & pesticides */}
      <datalist id="routing-suggestions">
        {suggestionList.map((sug) => (
          <option key={sug} value={sug} />
        ))}
      </datalist>
      <datalist id="pesticide-name-suggestions">
        {uniquePesticideNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {/* Batches Routing Table / Cards */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            {state.batches.length === 0
              ? 'لا توجد باتشات مسجلة بعد. ابدأ بتسجيل استلام أول باتش لتوجيهه.'
              : 'لا توجد باتشات مطابقة للبحث أو شروط الجودة الحالية.'}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-right text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    {canRoute && (
                      <th className="w-10 px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          aria-label="تحديد جميع الباتشات الظاهرة"
                          className="h-4 w-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                        />
                      </th>
                    )}
                    <th className="px-4 py-3">رقم الباتش</th>
                    <th className="px-4 py-3">الصنف</th>
                    <th className="px-4 py-3">التوجيه الحالي</th>
                    <th className="px-4 py-3">السكر والمبيدات</th>
                    <th className="px-4 py-3">الملاحظة وآخر تحديث</th>
                    <th className="px-4 py-3 text-left">الرصيد / الحد الأقصى</th>
                    {canRoute && <th className="px-4 py-3 text-left">إجراء</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((b) => {
                    const item = state.items.find((i) => i.id === b.itemId);
                    const isEditing = editingId === b.id;
                    const checked = selectedIds.includes(b.id);
                    const pestList = b.pesticides || [];
                    const isTested = Boolean(b.pesticidesTested) || pestList.length > 0;
                    const remainingToMax =
                      typeof b.maxCapacityQty === 'number' && b.maxCapacityQty > 0
                        ? Math.max(0, Number((b.maxCapacityQty - b.receivedQty).toFixed(2)))
                        : null;

                    return (
                      <React.Fragment key={b.id}>
                        <tr className={checked ? 'bg-teal-50/40 dark:bg-teal-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}>
                          {canRoute && (
                            <td className="px-4 py-3.5 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSelect(b.id)}
                                aria-label={`تحديد الباتش ${b.batchCode}`}
                                className="h-4 w-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                              />
                            </td>
                          )}
                          <td className="px-4 py-3.5">
                            <button
                              type="button"
                              onClick={() => onOpenBatch(b.id)}
                              className="font-mono text-xs font-semibold text-slate-900 hover:text-[#0F766E] hover:underline dark:text-white dark:hover:text-teal-400"
                            >
                              {b.batchCode}
                            </button>
                          </td>
                          <td className="px-4 py-3.5">
                            {item ? (
                              <button
                                type="button"
                                onClick={() => onOpenItem(item.id)}
                                className="text-right font-medium text-slate-900 hover:text-[#0F766E] hover:underline dark:text-slate-100 dark:hover:text-teal-400"
                              >
                                {item.name}
                              </button>
                            ) : (
                              '—'
                            )}
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{b.supplier}</div>
                          </td>
                          <td className="px-4 py-3.5">
                            <RoutingTag routing={b.routing} />
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            <div className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                              Brix: {typeof b.brix === 'number' ? `${b.brix}%` : '—'}
                            </div>
                            {isTested ? (
                              pestList.length === 0 ? (
                                <div className="mt-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                                  خالٍ من المبيدات (0)
                                </div>
                              ) : (
                                <div className="mt-0.5 space-y-0.5">
                                  <div className="font-medium text-amber-700 dark:text-amber-400">
                                    عدد المبيدات: <span className="font-mono">{pestList.length}</span>
                                  </div>
                                  <div className="max-w-[240px] text-[11px] text-slate-600 dark:text-slate-300">
                                    {pestList.map((p) => `${p.name} (${p.concentration} ppm)`).join(' · ')}
                                  </div>
                                </div>
                              )
                            ) : (
                              <div className="mt-0.5 text-[11px] text-slate-400">تحليل المبيدات: لم يُفحص</div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                            <div>{b.routingNote || '—'}</div>
                            {b.routingUpdatedAt && (
                              <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                                {b.routingUpdatedByName} · {formatDateTimeAr(b.routingUpdatedAt)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-left font-mono text-xs tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {formatNumber(b.remainingQty)} {item?.unit}
                            </div>
                            {typeof b.maxCapacityQty === 'number' && b.maxCapacityQty > 0 && (
                              <div className="mt-0.5 text-[11px] text-[#0F766E] dark:text-teal-400">
                                حد: {formatNumber(b.maxCapacityQty)}
                                {remainingToMax !== null && remainingToMax > 0
                                  ? ` (يلزم ${formatNumber(remainingToMax)})`
                                  : ' (مكتمل)'}
                              </div>
                            )}
                          </td>
                          {canRoute && (
                            <td className="px-4 py-3.5 text-left">
                              <button
                                type="button"
                                onClick={() => (isEditing ? setEditingId(null) : startEdit(b))}
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>{isEditing ? 'إغلاق' : 'توجيه وفحص'}</span>
                              </button>
                            </td>
                          )}
                        </tr>

                        {canRoute && isEditing && (
                          <tr className="bg-slate-50/80 dark:bg-slate-800/40">
                            <td colSpan={8} className="px-5 py-4">
                              <form onSubmit={(e) => handleSaveSingle(e, b.id)} className="space-y-3">
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                  <div>
                                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                                      التوجيه المخصص (اتركه فارغاً لحالة {DEFAULT_ROUTING})
                                    </label>
                                    <input
                                      type="text"
                                      list="routing-suggestions"
                                      autoFocus
                                      dir="auto"
                                      value={editRouting}
                                      onChange={(e) => setEditRouting(e.target.value)}
                                      placeholder="اكتب التوجيه (مثال: EU، FDA، DROP)"
                                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                    />
                                  </div>
                                  <div className="lg:col-span-2">
                                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                                      ملاحظة التوجيه (اختياري)
                                    </label>
                                    <input
                                      type="text"
                                      value={editNote}
                                      onChange={(e) => setEditNote(e.target.value)}
                                      placeholder="سبب التوجيه أو تعليمات خاصة بهذا الباتش"
                                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                                    />
                                  </div>
                                </div>

                                {renderLabSpecsEditor(b)}

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {suggestionList.map((sug) => (
                                      <button
                                        key={sug}
                                        type="button"
                                        dir="ltr"
                                        onClick={() => setEditRouting(sug === DEFAULT_ROUTING ? '' : sug)}
                                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                      >
                                        {sug}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="submit"
                                      disabled={saving}
                                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-60"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                      <span>{saving ? 'جاري الحفظ...' : 'حفظ التوجيه والمواصفات'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingId(null)}
                                      className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                </div>
                              </form>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {filtered.map((b) => {
                const item = state.items.find((i) => i.id === b.itemId);
                const isEditing = editingId === b.id;
                const checked = selectedIds.includes(b.id);
                const pestList = b.pesticides || [];
                const isTested = Boolean(b.pesticidesTested) || pestList.length > 0;
                const remainingToMax =
                  typeof b.maxCapacityQty === 'number' && b.maxCapacityQty > 0
                    ? Math.max(0, Number((b.maxCapacityQty - b.receivedQty).toFixed(2)))
                    : null;

                return (
                  <li key={b.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canRoute && (
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(b.id)}
                            aria-label={`تحديد الباتش ${b.batchCode}`}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0F766E]"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenBatch(b.id)}
                              className="font-mono text-xs font-semibold text-slate-900 dark:text-white"
                            >
                              {b.batchCode}
                            </button>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <RoutingTag routing={b.routing} />
                          </div>
                          <div className="mt-0.5 text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                            {item?.name || '—'}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            المتبقي: <span className="font-mono font-semibold text-slate-900 dark:text-white">{formatNumber(b.remainingQty)}</span> {item?.unit}
                            {remainingToMax !== null && (
                              <span className="mr-2 text-[#0F766E] dark:text-teal-400">
                                · حد: {formatNumber(b.maxCapacityQty!)} {remainingToMax > 0 ? `(يلزم ${formatNumber(remainingToMax)})` : '(مكتمل)'}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                              Brix: {typeof b.brix === 'number' ? `${b.brix}%` : '—'}
                            </span>
                            <span>·</span>
                            {isTested ? (
                              pestList.length === 0 ? (
                                <span className="font-medium text-emerald-700 dark:text-emerald-400">خالٍ من المبيدات (0)</span>
                              ) : (
                                <span className="font-medium text-amber-700 dark:text-amber-400">
                                  {pestList.length} مبيد ({pestList.map((p) => `${p.name} ${p.concentration}`).join('، ')})
                                </span>
                              )
                            ) : (
                              <span className="text-slate-400">لم يُفحص بعد</span>
                            )}
                          </div>
                        </div>
                      </div>
                      {canRoute && (
                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingId(null) : startEdit(b))}
                          className="min-h-[38px] shrink-0 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                        >
                          {isEditing ? 'إغلاق' : 'توجيه وفحص'}
                        </button>
                      )}
                    </div>

                    {b.routingNote && !isEditing && (
                      <p className="text-xs text-slate-600 dark:text-slate-400">{b.routingNote}</p>
                    )}

                    {canRoute && isEditing && (
                      <form onSubmit={(e) => handleSaveSingle(e, b.id)} className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <input
                          type="text"
                          list="routing-suggestions"
                          dir="auto"
                          value={editRouting}
                          onChange={(e) => setEditRouting(e.target.value)}
                          placeholder={`التوجيه (فارغ = ${DEFAULT_ROUTING})`}
                          className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="ملاحظة التوجيه (اختياري)"
                          className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />

                        {renderLabSpecsEditor(b)}

                        <div className="flex flex-wrap gap-1.5">
                          {suggestionList.map((sug) => (
                            <button
                              key={sug}
                              type="button"
                              dir="ltr"
                              onClick={() => setEditRouting(sug === DEFAULT_ROUTING ? '' : sug)}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            >
                              {sug}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={saving}
                            className="min-h-[42px] flex-1 rounded-lg bg-[#0F766E] text-xs font-semibold text-white disabled:opacity-60"
                          >
                            {saving ? 'جاري الحفظ...' : 'حفظ التوجيه والمواصفات'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-[42px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            إلغاء
                          </button>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
