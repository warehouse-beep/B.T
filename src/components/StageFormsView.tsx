import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  CheckCircle2,
  Factory,
  MapPin,
  Package,
  Pencil,
  Plus,
  ScanLine,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { AppDatabaseState, AppUser, ItemCatalog, StageMovement } from '../types/domain';
import {
  formatDateTimeAr,
  formatNumber,
  generateNextItemSku,
  getBatchGradeBalances,
  getBatchNatureBalances,
  getBatchRouting,
  getTodayDateInputValue,
  getUniqueGrades,
  getUniqueItemNatures,
  getUniqueLocations,
  hasPermission,
  type AddManufacturingInput,
  type AddPackagingInput,
  type AddReceivingInput,
  type UpdateMovementInput,
} from '../services/dataService';
import { CameraScannerModal } from './CameraScannerModal';
import { EditMovementModal } from './EditMovementModal';
import { RoutingTag } from './RoutingTag';
import { SearchableItemSelect } from './SearchableItemSelect';
import { parseScanCode } from '../utils/scanParser';

type ActionResult = { error?: string; message?: string };

interface StageFormProps {
  stage: 'receiving' | 'manufacturing' | 'packaging';
  state: AppDatabaseState;
  currentUser: AppUser;
  onReceivingSubmit: (input: AddReceivingInput) => ActionResult | Promise<ActionResult>;
  onManufacturingSubmit: (input: AddManufacturingInput) => ActionResult | Promise<ActionResult>;
  onPackagingSubmit: (input: AddPackagingInput) => ActionResult | Promise<ActionResult>;
  onCreateItem: (item: Omit<ItemCatalog, 'id' | 'createdAt'>) => ActionResult | Promise<ActionResult>;
  onOpenBatch: (batchId: string) => void;
  onEditMovement?: (movementId: string, input: UpdateMovementInput) => ActionResult | Promise<ActionResult>;
}

const today = () => new Date().toISOString().slice(0, 10);
const nextYear = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
};

export const StageFormsView: React.FC<StageFormProps> = ({
  stage,
  state,
  currentUser,
  onReceivingSubmit,
  onManufacturingSubmit,
  onPackagingSubmit,
  onCreateItem,
  onOpenBatch,
  onEditMovement,
}) => {
  const perm =
    stage === 'receiving'
      ? 'create_receiving'
      : stage === 'manufacturing'
      ? 'create_manufacturing'
      : 'create_packaging';
  const allowed = hasPermission(currentUser, state.rolePermissions, perm);
  const canCreateItem = hasPermission(currentUser, state.rolePermissions, 'create_item');
  const canEditMaxLimit = hasPermission(currentUser, state.rolePermissions, 'manage_batch_max_limit');
  const canEditOperations = hasPermission(currentUser, state.rolePermissions, 'edit_operations');
  const canEditOperationDate = hasPermission(currentUser, state.rolePermissions, 'edit_operation_date');
  const canOpenEditModal = canEditOperations || canEditOperationDate;

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showNewItem, setShowNewItem] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<null | 'batch' | 'work_order'>(null);
  const [editingMovement, setEditingMovement] = useState<StageMovement | null>(null);

  const recQtyRef = useRef<HTMLInputElement | null>(null);
  const mfgQtyRef = useRef<HTMLInputElement | null>(null);
  const pkgQtyRef = useRef<HTMLInputElement | null>(null);

  // New item state
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newUnit, setNewUnit] = useState<ItemCatalog['unit']>('كجم');
  const [newShelfLife, setNewShelfLife] = useState('365');
  const [newMinAlert, setNewMinAlert] = useState('0');

  // Receiving state
  const [recItemId, setRecItemId] = useState(state.items[0]?.id || '');
  const [recBatchCode, setRecBatchCode] = useState('');
  const [recQty, setRecQty] = useState('');
  const [recGrade, setRecGrade] = useState('');
  const [recMaxCapacity, setRecMaxCapacity] = useState('');
  const [recSupplier, setRecSupplier] = useState('');
  const [recLocation, setRecLocation] = useState('');
  const [recRef, setRecRef] = useState('');
  const [recShift, setRecShift] = useState<'صباحية' | 'مسائية' | 'ليلية'>('صباحية');
  const [recProdDate, setRecProdDate] = useState(today());
  const [recExpiryDate, setRecExpiryDate] = useState(nextYear());
  const [recOpDate, setRecOpDate] = useState(getTodayDateInputValue());
  const [recNotes, setRecNotes] = useState('');

  // Manufacturing state (supports splitting output across multiple item natures / grades in one run)
  const mfgEligible = useMemo(
    () => state.batches.filter((b) => b.status !== 'completed'),
    [state.batches]
  );
  const [mfgBatchId, setMfgBatchId] = useState(mfgEligible[0]?.id || '');
  const [mfgOutputs, setMfgOutputs] = useState<
    Array<{ id: string; itemNature: string; grade: string; quantity: string }>
  >([{ id: 'out-1', itemNature: '', grade: 'درجة أولى', quantity: '' }]);
  const [mfgLocation, setMfgLocation] = useState('');
  const [mfgLine, setMfgLine] = useState('');
  const [mfgShift, setMfgShift] = useState<'صباحية' | 'مسائية' | 'ليلية'>('صباحية');
  const [mfgOpDate, setMfgOpDate] = useState(getTodayDateInputValue());
  const [mfgNotes, setMfgNotes] = useState('');

  // Packaging state
  const pkgEligible = useMemo(
    () => state.batches.filter((b) => b.manufacturedQty > 0 && b.manufacturedQty > b.packagedQty && b.status !== 'on_hold'),
    [state.batches]
  );
  const [pkgBatchId, setPkgBatchId] = useState(pkgEligible[0]?.id || '');
  const [pkgWoCode, setPkgWoCode] = useState(state.workOrders.find((w) => w.status !== 'completed')?.orderCode || '');
  const [pkgQty, setPkgQty] = useState('');
  const [pkgNature, setPkgNature] = useState('');
  const [pkgGrade, setPkgGrade] = useState('');
  const [pkgLocation, setPkgLocation] = useState('');
  const [pkgLine, setPkgLine] = useState('خط التعبئة الآلي 1');
  const [pkgShift, setPkgShift] = useState<'صباحية' | 'مسائية' | 'ليلية'>('مسائية');
  const [pkgOpDate, setPkgOpDate] = useState(getTodayDateInputValue());
  const [pkgNotes, setPkgNotes] = useState('');

  const uniqueLocations = useMemo(
    () => getUniqueLocations(state.batches, state.movements),
    [state.batches, state.movements]
  );

  const uniqueGrades = useMemo(
    () => getUniqueGrades(state.movements),
    [state.movements]
  );

  const uniqueNatures = useMemo(
    () => getUniqueItemNatures(state.movements),
    [state.movements]
  );

  const effectiveRecItemId = state.items.some((i) => i.id === recItemId)
    ? recItemId
    : state.items[0]?.id || '';
  const effectiveMfgBatchId = mfgEligible.some((b) => b.id === mfgBatchId)
    ? mfgBatchId
    : mfgEligible[0]?.id || '';
  const effectivePkgBatchId = pkgEligible.some((b) => b.id === pkgBatchId)
    ? pkgBatchId
    : pkgEligible[0]?.id || '';

  const selectedMfgBatch = state.batches.find((b) => b.id === effectiveMfgBatchId);
  const selectedMfgItem = state.items.find((i) => i.id === selectedMfgBatch?.itemId);
  const mfgGradeBalances = useMemo(
    () => (selectedMfgBatch ? getBatchGradeBalances(state.movements, selectedMfgBatch.id) : []),
    [state.movements, selectedMfgBatch]
  );
  const mfgNatureBalances = useMemo(
    () => (selectedMfgBatch ? getBatchNatureBalances(state.movements, selectedMfgBatch.id) : []),
    [state.movements, selectedMfgBatch]
  );
  const mfgTotalOutput = useMemo(
    () =>
      Number(
        mfgOutputs
          .reduce((sum, row) => {
            const v = Number(row.quantity);
            return sum + (Number.isFinite(v) && v > 0 ? v : 0);
          }, 0)
          .toFixed(2)
      ),
    [mfgOutputs]
  );

  const selectedPkgBatch = state.batches.find((b) => b.id === effectivePkgBatchId);
  const selectedPkgItem = state.items.find((i) => i.id === selectedPkgBatch?.itemId);
  const availablePkgQty = selectedPkgBatch
    ? Math.max(0, Number((selectedPkgBatch.manufacturedQty - selectedPkgBatch.packagedQty).toFixed(2)))
    : 0;
  const pkgGradeBalances = useMemo(
    () => (selectedPkgBatch ? getBatchGradeBalances(state.movements, selectedPkgBatch.id) : []),
    [state.movements, selectedPkgBatch]
  );
  const pkgNatureBalances = useMemo(
    () => (selectedPkgBatch ? getBatchNatureBalances(state.movements, selectedPkgBatch.id) : []),
    [state.movements, selectedPkgBatch]
  );
  const hasPkgNatureMfg = pkgNatureBalances.some((n) => n.itemNature && n.manufacturedQty > 0);
  const hasPkgGradedMfg = pkgGradeBalances.some((g) => g.manufacturedQty > 0);
  const selectedPkgGradeRow = pkgGrade.trim()
    ? pkgGradeBalances.find((g) => g.grade === pkgGrade.trim())
    : undefined;
  const effectivePkgAvailable = useMemo(() => {
    const cleanN = pkgNature.trim().toLowerCase();
    const cleanG = pkgGrade.trim().toLowerCase();
    if (hasPkgNatureMfg && cleanN) {
      const matched = pkgNatureBalances.filter(
        (n) =>
          n.itemNature.toLowerCase() === cleanN &&
          (!cleanG || n.grade.toLowerCase() === cleanG)
      );
      const totalMfg = Number(matched.reduce((s, r) => s + r.manufacturedQty, 0).toFixed(2));
      const totalPkg = Number(matched.reduce((s, r) => s + r.packagedQty, 0).toFixed(2));
      return Math.max(0, Number((totalMfg - totalPkg).toFixed(2)));
    }
    if (hasPkgGradedMfg && pkgGrade.trim()) {
      return selectedPkgGradeRow?.availableToPackageQty ?? 0;
    }
    return availablePkgQty;
  }, [hasPkgNatureMfg, hasPkgGradedMfg, pkgNature, pkgGrade, pkgNatureBalances, selectedPkgGradeRow, availablePkgQty]);

  const selectedRecItem = state.items.find((i) => i.id === effectiveRecItemId);
  const cleanRecBatchCode = recBatchCode.trim().toUpperCase();
  const matchedRecBatch = useMemo(
    () =>
      cleanRecBatchCode
        ? state.batches.find((b) => b.batchCode.toUpperCase() === cleanRecBatchCode)
        : undefined,
    [state.batches, cleanRecBatchCode]
  );

  const incompleteMaxBatches = useMemo(
    () =>
      state.batches
        .filter(
          (b) =>
            typeof b.maxCapacityQty === 'number' &&
            b.maxCapacityQty > 0 &&
            b.receivedQty < b.maxCapacityQty &&
            b.status !== 'completed'
        )
        .sort((a, b) => {
          const aMatch = a.itemId === effectiveRecItemId ? 0 : 1;
          const bMatch = b.itemId === effectiveRecItemId ? 0 : 1;
          return aMatch - bMatch;
        }),
    [state.batches, effectiveRecItemId]
  );

  const parsedRecMax = canEditMaxLimit && recMaxCapacity.trim() ? Number(recMaxCapacity) : undefined;
  const effectiveRecMax =
    parsedRecMax !== undefined && Number.isFinite(parsedRecMax) && parsedRecMax > 0
      ? parsedRecMax
      : matchedRecBatch?.maxCapacityQty;
  const recCurrentReceived = matchedRecBatch?.receivedQty ?? 0;
  const remainingToCompleteMax =
    effectiveRecMax !== undefined
      ? Math.max(0, Number((effectiveRecMax - recCurrentReceived).toFixed(2)))
      : undefined;
  const parsedRecQty = Number(recQty) || 0;
  const recExceedsMax =
    effectiveRecMax !== undefined &&
    parsedRecQty > 0 &&
    Number((recCurrentReceived + parsedRecQty).toFixed(2)) > effectiveRecMax;

  const recentStageMovements = state.movements.filter((m) => m.stage === stage).slice(0, 10);

  const handleRecSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await onReceivingSubmit({
        itemId: effectiveRecItemId,
        batchCode: recBatchCode,
        quantity: Number(recQty),
        maxCapacityQty:
          canEditMaxLimit && parsedRecMax !== undefined && Number.isFinite(parsedRecMax) && parsedRecMax > 0
            ? parsedRecMax
            : undefined,
        grade: recGrade.trim() || undefined,
        supplier: recSupplier,
        warehouseLocation: recLocation,
        referenceNo: recRef,
        shift: recShift,
        productionDate: recProdDate,
        expiryDate: recExpiryDate,
        operationDate: canEditOperationDate ? recOpDate : undefined,
        notes: recNotes,
      });
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: res.message || 'تم الحفظ بنجاح.' });
        setRecQty('');
        setRecGrade('');
        setRecMaxCapacity('');
        setRecRef('');
        setRecNotes('');
        setRecBatchCode('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfgSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const validRows = mfgOutputs
      .map((r) => ({ ...r, numQty: Number(r.quantity) }))
      .filter((r) => Number.isFinite(r.numQty) && r.numQty > 0);
    if (validRows.length === 0) {
      setFeedback({ type: 'err', text: 'يرجى إدخال كمية مصنّعة واحدة على الأقل أكبر من صفر.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const resolvedLocation = mfgLocation.trim() || selectedMfgBatch?.warehouseLocation || 'الموقع الرئيسي';
      const savedSummaries: string[] = [];
      let failedIdx = -1;

      for (let i = 0; i < validRows.length; i += 1) {
        const row = validRows[i];
        const res = await onManufacturingSubmit({
          batchId: effectiveMfgBatchId,
          quantity: row.numQty,
          itemNature: row.itemNature.trim() || undefined,
          grade: row.grade.trim() || undefined,
          location: resolvedLocation,
          lineName: mfgLine,
          shift: mfgShift,
          operationDate: canEditOperationDate ? mfgOpDate : undefined,
          notes: mfgNotes,
        });
        if (res.error) {
          setFeedback({ type: 'err', text: res.error });
          failedIdx = i;
          break;
        }
        const metaTag = [row.itemNature.trim(), row.grade.trim()].filter(Boolean).join(' · ');
        savedSummaries.push(
          `${formatNumber(row.numQty)} ${selectedMfgItem?.unit || ''}${metaTag ? ` (${metaTag})` : ''}`
        );
      }

      if (failedIdx === -1) {
        setFeedback({
          type: 'ok',
          text:
            validRows.length === 1
              ? `تم تسجيل تصنيع ${savedSummaries[0]} للباتش ${selectedMfgBatch?.batchCode || ''}.`
              : `تم تسجيل ${validRows.length} مخرجات مصنّعة للباتش ${selectedMfgBatch?.batchCode || ''}: ${savedSummaries.join(' + ')}.`,
        });
        setMfgOutputs([{ id: `out-${Date.now()}`, itemNature: '', grade: 'درجة أولى', quantity: '' }]);
        setMfgNotes('');
      } else if (failedIdx > 0) {
        setMfgOutputs(
          validRows
            .slice(failedIdx)
            .map((r) => ({ id: r.id, itemNature: r.itemNature, grade: r.grade, quantity: r.quantity }))
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePkgSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await onPackagingSubmit({
        batchId: effectivePkgBatchId,
        workOrderCode: pkgWoCode,
        quantity: Number(pkgQty),
        itemNature: pkgNature.trim() || undefined,
        grade: pkgGrade.trim() || undefined,
        location: pkgLocation.trim() || selectedPkgBatch?.warehouseLocation || 'الموقع الرئيسي',
        lineName: pkgLine,
        shift: pkgShift,
        operationDate: canEditOperationDate ? pkgOpDate : undefined,
        notes: pkgNotes,
      });
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: res.message || 'تم الحفظ بنجاح.' });
        setPkgQty('');
        setPkgNature('');
        setPkgGrade('');
        setPkgNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleNewItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const resolvedSku = newSku.trim().toUpperCase() || generateNextItemSku(state.items);
      const res = await onCreateItem({
        sku: resolvedSku,
        name: newName,
        category: newCategory,
        unit: newUnit,
        shelfLifeDays: Number(newShelfLife) || 365,
        minAlertQty: Number(newMinAlert) || 0,
      });
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        setFeedback({ type: 'ok', text: res.message || `تم إضافة الصنف بكود ${resolvedSku}.` });
        setNewSku('');
        setNewName('');
        setShowNewItem(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCameraScan = (decodedText: string) => {
    const parsed = parseScanCode(decodedText);
    const target = scannerTarget || 'batch';
    setScannerTarget(null);

    if (stage === 'receiving') {
      const filled: string[] = [];
      if (parsed.batchCode) {
        setRecBatchCode(parsed.batchCode);
        filled.push(`الباتش ${parsed.batchCode}`);
      }
      if (parsed.sku) {
        const matchedItem = state.items.find((i) => i.sku.toUpperCase() === parsed.sku);
        if (matchedItem) {
          setRecItemId(matchedItem.id);
          filled.push(`الصنف ${matchedItem.name}`);
        }
      }
      if (parsed.quantity) {
        setRecQty(String(parsed.quantity));
        filled.push(`الكمية ${parsed.quantity}`);
      }
      if (parsed.supplier) setRecSupplier(parsed.supplier);
      if (parsed.referenceNo) setRecRef(parsed.referenceNo);
      if (parsed.productionDate) setRecProdDate(parsed.productionDate);
      if (parsed.expiryDate) setRecExpiryDate(parsed.expiryDate);

      if (filled.length === 0) {
        setRecBatchCode(parsed.raw.trim().toUpperCase());
        filled.push(`الباتش ${parsed.raw.trim().toUpperCase()}`);
      }
      setFeedback({ type: 'ok', text: `تمت قراءة الملصق وتعبئة البيانات تلقائياً: ${filled.join(' · ')}.` });
      window.setTimeout(() => recQtyRef.current?.focus(), 120);
      return;
    }

    if (stage === 'manufacturing') {
      const code = (parsed.batchCode || parsed.raw).trim().toUpperCase();
      const matched = state.batches.find((b) => b.batchCode.toUpperCase() === code);
      if (!matched) {
        setFeedback({ type: 'err', text: `لم يتم العثور على الباتش (${code}) في سجل الاستلام.` });
        return;
      }
      if (matched.status === 'on_hold') {
        setFeedback({ type: 'err', text: `تنبيه: الباتش ${matched.batchCode} موقوف للجودة ولا يمكن التصنيع عليه حالياً.` });
        return;
      }
      if (matched.status === 'completed') {
        setFeedback({ type: 'err', text: `الباتش ${matched.batchCode} مكتمل الصرف بالفعل.` });
        return;
      }
      setMfgBatchId(matched.id);
      if (parsed.quantity) {
        setMfgOutputs((prev) =>
          prev.map((row, idx) => (idx === 0 ? { ...row, quantity: String(parsed.quantity) } : row))
        );
      }
      const it = state.items.find((i) => i.id === matched.itemId);
      setFeedback({
        type: 'ok',
        text: `تم اختيار الباتش ${matched.batchCode} (${it?.name || ''}) تلقائياً — المستلم: ${formatNumber(matched.receivedQty)} ${it?.unit || ''}.`,
      });
      window.setTimeout(() => mfgQtyRef.current?.focus(), 120);
      return;
    }

    // Packaging stage
    if (target === 'work_order' || (parsed.workOrderCode && !parsed.batchCode)) {
      const wo = (parsed.workOrderCode || parsed.raw).trim().toUpperCase();
      setPkgWoCode(wo);
      setFeedback({ type: 'ok', text: `تم ربط أمر الشغل ${wo} تلقائياً.` });
      window.setTimeout(() => pkgQtyRef.current?.focus(), 120);
      return;
    }

    const code = (parsed.batchCode || parsed.raw).trim().toUpperCase();
    const matched = state.batches.find((b) => b.batchCode.toUpperCase() === code);
    if (!matched) {
      if (parsed.workOrderCode) {
        setPkgWoCode(parsed.workOrderCode);
        setFeedback({ type: 'ok', text: `تم ربط أمر الشغل ${parsed.workOrderCode} تلقائياً.` });
        return;
      }
      setFeedback({ type: 'err', text: `لم يتم العثور على الباتش (${code}).` });
      return;
    }
    if (matched.status === 'on_hold') {
      setFeedback({ type: 'err', text: `محظور أمنياً: الباتش ${matched.batchCode} موقوف للجودة.` });
      return;
    }
    if (matched.manufacturedQty <= 0) {
      setFeedback({ type: 'err', text: `الباتش ${matched.batchCode} لم يتم تصنيعه بعد ولا يمكن صرفه.` });
      return;
    }
    const avail = matched.manufacturedQty - matched.packagedQty;
    if (avail <= 0) {
      setFeedback({ type: 'err', text: `الرصيد المتاح للباتش ${matched.batchCode} صفر (مكتمل الصرف).` });
      return;
    }
    setPkgBatchId(matched.id);
    if (parsed.workOrderCode) setPkgWoCode(parsed.workOrderCode);
    if (parsed.quantity && parsed.quantity <= avail) setPkgQty(String(parsed.quantity));
    const it = state.items.find((i) => i.id === matched.itemId);
    setFeedback({
      type: 'ok',
      text: `تم اختيار الباتش ${matched.batchCode} (${it?.name || ''}) — متاح للصرف: ${formatNumber(avail)} ${it?.unit || ''}.`,
    });
    window.setTimeout(() => pkgQtyRef.current?.focus(), 120);
  };

  const meta = {
    receiving: {
      title: 'مرحلة الاستلام — مهندس الاستلام',
      subtitle: 'إدخال كميات الباتشات المستلمة من الموردين وتخصيص موقع التخزين وتاريخ الصلاحية.',
      icon: ArrowDownLeft,
      logTitle: 'سجل الاستلامات الأخيرة',
    },
    manufacturing: {
      title: 'مرحلة التصنيع — مهندس التصنيع',
      subtitle: 'تسجيل الكميات المصنعة فعلياً لكل باتش مع احتساب الفاقد ونسبة التحويل تلقائياً.',
      icon: Factory,
      logTitle: 'سجل الإنتاج والتصنيع الأخير',
    },
    packaging: {
      title: 'مرحلة التعبئة والصرف — مهندس التعبئة',
      subtitle: 'صرف الكميات من الباتشات المصنعة وربطها بأمر الشغل مع منع تجاوز الرصيد المتاح.',
      icon: Package,
      logTitle: 'سجل الصرف والتعبئة الأخير',
    },
  }[stage];

  const StageIcon = meta.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F766E] dark:text-teal-400">
            <StageIcon className="h-4 w-4" />
            <span>إدخال بيانات المرحلة</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {meta.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{meta.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {allowed && (
            <button
              type="button"
              onClick={() => setScannerTarget('batch')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#115E59] whitespace-nowrap shrink-0"
            >
              <ScanLine className="h-4 w-4" />
              <span>مسح الملصق بالكاميرا</span>
            </button>
          )}
          {stage === 'receiving' && canCreateItem && (
            <button
              type="button"
              onClick={() => {
                setShowNewItem((s) => {
                  const next = !s;
                  if (next) setNewSku(generateNextItemSku(state.items));
                  return next;
                });
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>تعريف صنف جديد</span>
            </button>
          )}
        </div>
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
          <span>{feedback.text}</span>
        </div>
      )}

      {showNewItem && stage === 'receiving' && canCreateItem && (
        <form
          onSubmit={handleNewItemSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            إضافة صنف جديد إلى دليل الأصناف
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  رمز الصنف (تلقائي)
                </label>
                <button
                  type="button"
                  onClick={() => setNewSku(generateNextItemSku(state.items))}
                  className="text-[11px] font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                >
                  توليد جديد
                </button>
              </div>
              <input
                dir="ltr"
                value={newSku}
                onChange={(e) => setNewSku(e.target.value)}
                placeholder={generateNextItemSku(state.items)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-left font-mono text-sm text-slate-900 focus:border-[#0F766E] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">اسم الصنف</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="أدخل اسم الصنف"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">الفئة</label>
              <input
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="مثال: مواد خام"
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">وحدة القياس</label>
              <select
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value as ItemCatalog['unit'])}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="كجم">كجم</option>
                <option value="لتر">لتر</option>
                <option value="وحدة">وحدة</option>
                <option value="كرتونة">كرتونة</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">مدة الصلاحية (يوم)</label>
              <input
                type="number"
                min="1"
                value={newShelfLife}
                onChange={(e) => setNewShelfLife(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">حد التنبيه الأدنى</label>
              <input
                type="number"
                min="0"
                value={newMinAlert}
                onChange={(e) => setNewMinAlert(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
            >
              حفظ الصنف
            </button>
            <button
              type="button"
              onClick={() => setShowNewItem(false)}
              className="min-h-[42px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Form Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          {!allowed ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <ShieldAlert className="h-8 w-8 text-amber-600 dark:text-amber-400" />
              <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                صلاحية الإدخال مقيدة لدورك الحالي
              </h3>
              <p className="mt-1 max-w-xs text-xs leading-5 text-slate-500 dark:text-slate-400">
                يمكنك الاطلاع على السجلات أدناه للمتابعة، بينما يقتصر إدخال البيانات في هذه المرحلة على المهندس المختص أو من يملك الصلاحية من مدير النظام.
              </p>
            </div>
          ) : stage === 'receiving' ? (
            <form onSubmit={handleRecSubmit} className="space-y-4">
              <div>
                <label htmlFor="rec-item-search" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  الصنف (اكتب الاسم أو الكود للبحث)
                </label>
                <SearchableItemSelect
                  id="rec-item-search"
                  required
                  items={state.items}
                  value={effectiveRecItemId}
                  onChange={setRecItemId}
                  placeholder="ابحث باسم الصنف أو الكود..."
                />
              </div>

              {incompleteMaxBatches.length > 0 && (
                <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
                  <div className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                    باتشات مفتوحة بانتظار إتمام حدها الأقصى (اضغط للاستكمال):
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {incompleteMaxBatches.slice(0, 6).map((b) => {
                      const it = state.items.find((i) => i.id === b.itemId);
                      const rem = Math.max(0, Number(((b.maxCapacityQty || 0) - b.receivedQty).toFixed(2)));
                      const active = b.batchCode.toUpperCase() === cleanRecBatchCode;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setRecItemId(b.itemId);
                            setRecBatchCode(b.batchCode);
                            setRecSupplier(b.supplier);
                            setRecLocation(b.warehouseLocation);
                            setRecProdDate(b.productionDate);
                            setRecExpiryDate(b.expiryDate);
                            setRecMaxCapacity('');
                            window.setTimeout(() => recQtyRef.current?.focus(), 80);
                          }}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[#0F766E] bg-[#0F766E] text-white'
                              : 'border-amber-300/80 bg-white text-slate-800 hover:border-[#0F766E] dark:border-amber-800/60 dark:bg-slate-900 dark:text-slate-100'
                          }`}
                        >
                          <span className="font-mono font-bold">{b.batchCode}</span>
                          {' · '}
                          <span>{it?.name || ''}</span>
                          {' · '}
                          <span className={active ? 'text-teal-100' : 'text-[#0F766E] dark:text-teal-400'}>
                            يلزم {formatNumber(rem)} {it?.unit || ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">رقم الباتش</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      required
                      dir="ltr"
                      value={recBatchCode}
                      onChange={(e) => setRecBatchCode(e.target.value)}
                      placeholder="BT-001"
                      className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setScannerTarget('batch')}
                      title="مسح باركود الباتش"
                      aria-label="مسح باركود الباتش"
                      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
                    >
                      <ScanLine className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    الكمية المستلمة ({selectedRecItem?.unit || 'وحدة'})
                  </label>
                  <input
                    ref={recQtyRef}
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={recQty}
                    onChange={(e) => setRecQty(e.target.value)}
                    placeholder="0.00"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  الدرجة (اختياري)
                </label>
                <input
                  list="operation-grades-list"
                  value={recGrade}
                  onChange={(e) => setRecGrade(e.target.value)}
                  placeholder="مثال: درجة أولى / درجة ثانية / فرز"
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              {canEditMaxLimit && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    الحد الأقصى للباتش ({selectedRecItem?.unit || 'وحدة'}) — اختياري
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={recMaxCapacity}
                    onChange={(e) => setRecMaxCapacity(e.target.value)}
                    placeholder={
                      matchedRecBatch?.maxCapacityQty
                        ? `الحد الحالي: ${formatNumber(matchedRecBatch.maxCapacityQty)} — اكتب رقماً جديداً للتعديل`
                        : 'مثال: 10000 (يُستخدم لحساب الكمية اللازمة لإتمام الباتش)'
                    }
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              )}

              {(matchedRecBatch || effectiveRecMax !== undefined) && (
                <div
                  className={`space-y-2 rounded-lg border p-3 text-xs ${
                    recExceedsMax
                      ? 'border-red-300 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30'
                      : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {matchedRecBatch
                        ? `إضافة كمية إلى الباتش القائم ${matchedRecBatch.batchCode}`
                        : `تجهيز الحد الأقصى للباتش الجديد`}
                    </span>
                    {remainingToCompleteMax !== undefined && remainingToCompleteMax > 0 && (
                      <button
                        type="button"
                        onClick={() => setRecQty(String(remainingToCompleteMax))}
                        className="rounded-md border border-[#0F766E]/40 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] hover:bg-teal-50 dark:bg-slate-900 dark:text-teal-400"
                      >
                        تعبئة المتبقي ({formatNumber(remainingToCompleteMax)})
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">المستلم حالياً</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatNumber(recCurrentReceived)} {selectedRecItem?.unit}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">الحد الأقصى</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {effectiveRecMax !== undefined ? `${formatNumber(effectiveRecMax)} ${selectedRecItem?.unit || ''}` : 'غير محدد'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">يلزم لإتمام الحد</div>
                      <div className="mt-0.5 font-mono font-bold tabular-nums text-[#0F766E] dark:text-teal-400">
                        {remainingToCompleteMax !== undefined
                          ? `${formatNumber(remainingToCompleteMax)} ${selectedRecItem?.unit || ''}`
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {effectiveRecMax !== undefined && effectiveRecMax > 0 && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div
                        className={`h-full transition-all ${recExceedsMax ? 'bg-red-600' : 'bg-[#0F766E]'}`}
                        style={{
                          width: `${Math.min(100, Math.round(((recCurrentReceived + parsedRecQty) / effectiveRecMax) * 100))}%`,
                        }}
                      />
                    </div>
                  )}

                  {recExceedsMax && remainingToCompleteMax !== undefined && (
                    <div className="font-medium text-red-700 dark:text-red-300">
                      تنبيه: الكمية المدخلة تتجاوز الحد الأقصى للباتش. أقصى كمية يمكن إضافتها هي {formatNumber(remainingToCompleteMax)} {selectedRecItem?.unit || ''}.
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">المورد</label>
                  <input
                    required
                    value={recSupplier}
                    onChange={(e) => setRecSupplier(e.target.value)}
                    placeholder="اسم المورد أو المزرعة"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">رقم سند الاستلام</label>
                  <input
                    dir="ltr"
                    value={recRef}
                    onChange={(e) => setRecRef(e.target.value)}
                    placeholder="رقم المستند"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">الموقع (الاستلام / التخزين)</label>
                  <input
                    list="operation-locations-list"
                    value={recLocation}
                    onChange={(e) => setRecLocation(e.target.value)}
                    placeholder="مثال: مستودع 1 · رف A"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">الوردية</label>
                  <select
                    value={recShift}
                    onChange={(e) => setRecShift(e.target.value as 'صباحية' | 'مسائية' | 'ليلية')}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="صباحية">صباحية</option>
                    <option value="مسائية">مسائية</option>
                    <option value="ليلية">ليلية</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">تاريخ الإنتاج</label>
                  <input
                    type="date"
                    value={recProdDate}
                    onChange={(e) => setRecProdDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">تاريخ الانتهاء</label>
                  <input
                    type="date"
                    value={recExpiryDate}
                    onChange={(e) => setRecExpiryDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  تاريخ العملية (الاستلام)
                </label>
                <input
                  type="date"
                  required={canEditOperationDate}
                  disabled={!canEditOperationDate}
                  value={canEditOperationDate ? recOpDate : getTodayDateInputValue()}
                  onChange={(e) => setRecOpDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                />
                {!canEditOperationDate && (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    وفق الصلاحيات الحالية: تُسجّل العملية بتاريخ اليوم تلقائياً.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">ملاحظات الفحص الأولي</label>
                <textarea
                  rows={2}
                  value={recNotes}
                  onChange={(e) => setRecNotes(e.target.value)}
                  placeholder="اختياري — حالة الشحنة أو رقم شهادة الجودة"
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="min-h-[46px] w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:opacity-60"
              >
                {submitting ? 'جاري الحفظ والتأكيد...' : 'حفظ وإضافة الباتش المستلم'}
              </button>
            </form>
          ) : stage === 'manufacturing' ? (
            <form onSubmit={handleMfgSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">اختر الباتش والصنف</label>
                <div className="flex items-center gap-1.5">
                  <select
                    required
                    value={effectiveMfgBatchId}
                    onChange={(e) => setMfgBatchId(e.target.value)}
                    className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {mfgEligible.length === 0 ? (
                      <option value="">لا توجد باتشات مستلمة بانتظار التصنيع</option>
                    ) : (
                      mfgEligible.map((b) => {
                        const it = state.items.find((i) => i.id === b.itemId);
                        return (
                          <option key={b.id} value={b.id} disabled={b.status === 'on_hold'}>
                            {b.batchCode} [{getBatchRouting(b)}] — {it?.name} {b.status === 'on_hold' ? '(موقوف للجودة)' : ''}
                          </option>
                        );
                      })
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => setScannerTarget('batch')}
                    title="مسح باركود الباتش"
                    aria-label="مسح باركود الباتش"
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
                  >
                    <ScanLine className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {selectedMfgBatch && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                  <div className="flex items-center justify-between border-b border-slate-200/70 pb-2 dark:border-slate-700/70">
                    <span className="text-slate-500">التوجيه الحالي</span>
                    <RoutingTag routing={selectedMfgBatch.routing} />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <div className="text-slate-500">المستلم</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatNumber(selectedMfgBatch.receivedQty)} {selectedMfgItem?.unit}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">المصنّع سابقاً</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                        {formatNumber(selectedMfgBatch.manufacturedQty)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">الفارق بعد الإضافة</div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {mfgTotalOutput > 0
                          ? formatNumber(
                              selectedMfgBatch.manufacturedQty +
                                mfgTotalOutput -
                                selectedMfgBatch.receivedQty
                            )
                          : '—'}
                      </div>
                    </div>
                  </div>
                  {(mfgNatureBalances.some((n) => n.itemNature) || mfgGradeBalances.length > 0) && (
                    <div className="flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
                      {mfgNatureBalances.some((n) => n.itemNature)
                        ? mfgNatureBalances.map((n) => {
                            const label = [n.itemNature || 'عام', n.grade].filter(Boolean).join(' · ');
                            return (
                              <span
                                key={n.key}
                                className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700"
                              >
                                {label}: {formatNumber(n.manufacturedQty)} {selectedMfgItem?.unit}
                              </span>
                            );
                          })
                        : mfgGradeBalances.map((g) => (
                            <span
                              key={g.grade}
                              className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700"
                            >
                              {g.grade}: {formatNumber(g.manufacturedQty || g.receivedQty)} {selectedMfgItem?.unit}
                            </span>
                          ))}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    مخرجات التصنيع (طبيعة الصنف · الدرجة · الكمية {selectedMfgItem?.unit ? `بال${selectedMfgItem.unit}` : ''})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setMfgOutputs((prev) => [
                        ...prev,
                        {
                          id: `out-${Date.now()}-${prev.length}`,
                          itemNature: '',
                          grade: prev.length === 1 ? 'درجة ثانية' : '',
                          quantity: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-[#0F766E]/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] hover:bg-teal-50 dark:bg-slate-900 dark:text-teal-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>إضافة مخرج آخر</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {mfgOutputs.map((row, idx) => (
                    <div
                      key={row.id}
                      className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-2 dark:border-slate-800 dark:bg-slate-800/30"
                    >
                      <div className="grid grid-cols-12 items-center gap-2">
                        <div className="col-span-6 sm:col-span-4">
                          <input
                            list="operation-natures-list"
                            value={row.itemNature}
                            onChange={(e) => {
                              const val = e.target.value;
                              setMfgOutputs((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, itemNature: val } : r))
                              );
                            }}
                            placeholder="الطبيعة (حب / شرائح...)"
                            aria-label="طبيعة الصنف"
                            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        </div>
                        <div className="col-span-6 sm:col-span-4">
                          <input
                            list="operation-grades-list"
                            value={row.grade}
                            onChange={(e) => {
                              const val = e.target.value;
                              setMfgOutputs((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, grade: val } : r))
                              );
                            }}
                            placeholder="الدرجة (أولى / ثانية...)"
                            aria-label="الدرجة"
                            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        </div>
                        <div className={mfgOutputs.length > 1 ? 'col-span-10 sm:col-span-3' : 'col-span-12 sm:col-span-4'}>
                          <input
                            ref={idx === 0 ? mfgQtyRef : undefined}
                            required={idx === 0}
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={row.quantity}
                            onChange={(e) => {
                              const val = e.target.value;
                              setMfgOutputs((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, quantity: val } : r))
                              );
                            }}
                            placeholder="الكمية 0.00"
                            aria-label="الكمية"
                            className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        </div>
                        {mfgOutputs.length > 1 && (
                          <div className="col-span-2 sm:col-span-1 flex justify-center">
                            <button
                              type="button"
                              onClick={() =>
                                setMfgOutputs((prev) => prev.filter((r) => r.id !== row.id))
                              }
                              aria-label="حذف سطر المخرج"
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {mfgOutputs.length > 1 && (
                  <div className="flex items-center justify-between rounded-md bg-teal-50/60 px-3 py-1.5 text-[11px] font-semibold text-[#0F766E] dark:bg-teal-950/30 dark:text-teal-300">
                    <span>إجمالي مخرجات هذه الدفعة</span>
                    <span className="font-mono tabular-nums">
                      {formatNumber(mfgTotalOutput)} {selectedMfgItem?.unit || ''}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">الموقع</label>
                  <input
                    list="operation-locations-list"
                    value={mfgLocation}
                    onChange={(e) => setMfgLocation(e.target.value)}
                    placeholder={selectedMfgBatch?.warehouseLocation || 'مثال: مصنع 1 · صالة الإنتاج'}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">خط التصنيع</label>
                  <input
                    required
                    value={mfgLine}
                    onChange={(e) => setMfgLine(e.target.value)}
                    placeholder="اسم أو رقم خط التصنيع"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">الوردية</label>
                  <select
                    value={mfgShift}
                    onChange={(e) => setMfgShift(e.target.value as 'صباحية' | 'مسائية' | 'ليلية')}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="صباحية">صباحية</option>
                    <option value="مسائية">مسائية</option>
                    <option value="ليلية">ليلية</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  تاريخ العملية (التصنيع)
                </label>
                <input
                  type="date"
                  required={canEditOperationDate}
                  disabled={!canEditOperationDate}
                  value={canEditOperationDate ? mfgOpDate : getTodayDateInputValue()}
                  onChange={(e) => setMfgOpDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                />
                {!canEditOperationDate && (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    وفق الصلاحيات الحالية: تُسجّل العملية بتاريخ اليوم تلقائياً.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">ملاحظات التصنيع والفاقد</label>
                <textarea
                  rows={2}
                  value={mfgNotes}
                  onChange={(e) => setMfgNotes(e.target.value)}
                  placeholder="اختياري — سبب أي فاقد أو ملاحظة تشغيلية"
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || mfgEligible.length === 0}
                className="min-h-[46px] w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:opacity-60"
              >
                {submitting ? 'جاري الحفظ والتأكيد...' : 'تسجيل الكمية المصنّعة'}
              </button>
            </form>
          ) : (
            <form onSubmit={handlePkgSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">اختر الباتش المتاح للتعبئة</label>
                <div className="flex items-center gap-1.5">
                  <select
                    required
                    value={effectivePkgBatchId}
                    onChange={(e) => setPkgBatchId(e.target.value)}
                    className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {pkgEligible.length === 0 ? (
                      <option value="">لا توجد باتشات جاهزة للتعبئة حالياً</option>
                    ) : (
                      pkgEligible.map((b) => {
                        const it = state.items.find((i) => i.id === b.itemId);
                        const avail = b.manufacturedQty - b.packagedQty;
                        return (
                          <option key={b.id} value={b.id}>
                            {b.batchCode} [{getBatchRouting(b)}] — {it?.name} (متاح {formatNumber(avail)} {it?.unit})
                          </option>
                        );
                      })
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => setScannerTarget('batch')}
                    title="مسح باركود الباتش"
                    aria-label="مسح باركود الباتش"
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
                  >
                    <ScanLine className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {selectedPkgBatch && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">التوجيه الحالي</span>
                    <RoutingTag routing={selectedPkgBatch.routing} />
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
                    <span className="text-slate-600 dark:text-slate-300">الحد الأقصى المتاح للصرف</span>
                    <span className="font-mono text-sm font-semibold text-[#0F766E] tabular-nums dark:text-teal-400">
                      {formatNumber(availablePkgQty)} {selectedPkgItem?.unit}
                    </span>
                  </div>
                  {(hasPkgNatureMfg || hasPkgGradedMfg) && (
                    <div className="space-y-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
                      <div className="text-[11px] font-medium text-slate-500">
                        {hasPkgNatureMfg
                          ? 'الأرصدة المتاحة حسب الطبيعة والدرجة (اضغط للاختيار):'
                          : 'أرصدة الدرجات المتاحة للتعبئة (اضغط للاختيار):'}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {hasPkgNatureMfg
                          ? pkgNatureBalances
                              .filter((n) => n.manufacturedQty > 0)
                              .map((n) => {
                                const active =
                                  pkgNature.trim().toLowerCase() === n.itemNature.toLowerCase() &&
                                  pkgGrade.trim().toLowerCase() === n.grade.toLowerCase();
                                const label = [n.itemNature || 'عام', n.grade].filter(Boolean).join(' · ');
                                return (
                                  <button
                                    key={n.key}
                                    type="button"
                                    onClick={() => {
                                      if (active) {
                                        setPkgNature('');
                                        setPkgGrade('');
                                      } else {
                                        setPkgNature(n.itemNature);
                                        setPkgGrade(n.grade);
                                        if (n.availableToPackageQty > 0) {
                                          setPkgQty(String(n.availableToPackageQty));
                                        }
                                      }
                                    }}
                                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                                      active
                                        ? 'border-[#0F766E] bg-[#0F766E] text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:border-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                                    }`}
                                  >
                                    {label}: {formatNumber(n.availableToPackageQty)} {selectedPkgItem?.unit}
                                  </button>
                                );
                              })
                          : pkgGradeBalances
                              .filter((g) => g.manufacturedQty > 0)
                              .map((g) => {
                                const active = pkgGrade.trim() === g.grade;
                                return (
                                  <button
                                    key={g.grade}
                                    type="button"
                                    onClick={() => {
                                      setPkgGrade(active ? '' : g.grade);
                                      if (!active && g.availableToPackageQty > 0) {
                                        setPkgQty(String(g.availableToPackageQty));
                                      }
                                    }}
                                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                                      active
                                        ? 'border-[#0F766E] bg-[#0F766E] text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:border-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                                    }`}
                                  >
                                    {g.grade}: {formatNumber(g.availableToPackageQty)} {selectedPkgItem?.unit}
                                  </button>
                                );
                              })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  ربط بأمر الشغل
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    required
                    dir="ltr"
                    list="open-work-orders"
                    value={pkgWoCode}
                    onChange={(e) => setPkgWoCode(e.target.value)}
                    placeholder="WO-001"
                    className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-left font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('work_order')}
                    title="مسح باركود أمر الشغل"
                    aria-label="مسح باركود أمر الشغل"
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
                  >
                    <ScanLine className="h-4 w-4" />
                  </button>
                </div>
                <datalist id="open-work-orders">
                  {state.workOrders
                    .filter((w) => w.status !== 'completed')
                    .map((w) => (
                      <option key={w.id} value={w.orderCode}>
                        {w.customerOrLine}
                      </option>
                    ))}
                </datalist>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    الكمية المنصرفة ({selectedPkgItem?.unit || 'وحدة'})
                  </label>
                  <input
                    ref={pkgQtyRef}
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={effectivePkgAvailable > 0 ? effectivePkgAvailable : undefined}
                    value={pkgQty}
                    onChange={(e) => setPkgQty(e.target.value)}
                    placeholder="0.00"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  {((hasPkgNatureMfg && pkgNature.trim()) || (hasPkgGradedMfg && pkgGrade.trim())) && (
                    <div className="mt-1 text-[11px] font-medium text-[#0F766E] dark:text-teal-400">
                      المتاح لـ ({[pkgNature.trim(), pkgGrade.trim()].filter(Boolean).join(' · ')}):{' '}
                      {formatNumber(effectivePkgAvailable)} {selectedPkgItem?.unit}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    طبيعة الصنف (اختياري)
                  </label>
                  <input
                    list="operation-natures-list"
                    value={pkgNature}
                    onChange={(e) => setPkgNature(e.target.value)}
                    placeholder="حب / شرائح / مكعبات"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    الدرجة (اختياري)
                  </label>
                  <input
                    list="operation-grades-list"
                    value={pkgGrade}
                    onChange={(e) => setPkgGrade(e.target.value)}
                    placeholder="درجة أولى / ثانية"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">الموقع</label>
                  <input
                    list="operation-locations-list"
                    value={pkgLocation}
                    onChange={(e) => setPkgLocation(e.target.value)}
                    placeholder={selectedPkgBatch?.warehouseLocation || 'مثال: صالة التعبئة الرئيسية'}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">خط التعبئة</label>
                  <input
                    required
                    value={pkgLine}
                    onChange={(e) => setPkgLine(e.target.value)}
                    placeholder="اسم أو رقم خط التعبئة"
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">الوردية</label>
                  <select
                    value={pkgShift}
                    onChange={(e) => setPkgShift(e.target.value as 'صباحية' | 'مسائية' | 'ليلية')}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="صباحية">صباحية</option>
                    <option value="مسائية">مسائية</option>
                    <option value="ليلية">ليلية</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  تاريخ العملية (التعبئة والصرف)
                </label>
                <input
                  type="date"
                  required={canEditOperationDate}
                  disabled={!canEditOperationDate}
                  value={canEditOperationDate ? pkgOpDate : getTodayDateInputValue()}
                  onChange={(e) => setPkgOpDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-800/70 dark:disabled:text-slate-400"
                />
                {!canEditOperationDate && (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    وفق الصلاحيات الحالية: تُسجّل العملية بتاريخ اليوم تلقائياً.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">ملاحظات التعبئة</label>
                <textarea
                  rows={2}
                  value={pkgNotes}
                  onChange={(e) => setPkgNotes(e.target.value)}
                  placeholder="اختياري — مقاس العبوة أو عدد الكراتين"
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || pkgEligible.length === 0}
                className="min-h-[46px] w-full rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#115E59] disabled:opacity-50"
              >
                {submitting ? 'جاري الحفظ والتأكيد...' : 'اعتماد الصرف وربطه بأمر الشغل'}
              </button>
            </form>
          )}
        </section>

        {/* Stage Ledger */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {meta.logTitle}
            </h2>
          </div>

          {recentStageMovements.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">لا توجد حركات مسجلة في هذه المرحلة بعد.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentStageMovements.map((mv) => {
                const item = state.items.find((i) => i.id === mv.itemId);
                const batch = state.batches.find((b) => b.id === mv.batchId);
                return (
                  <li key={mv.id} className="flex items-start justify-between gap-2 px-5 py-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <button
                      type="button"
                      onClick={() => onOpenBatch(mv.batchId)}
                      className="flex min-h-[52px] min-w-0 flex-1 items-start justify-between gap-4 text-right"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                          <span className="font-mono text-xs">{mv.batchCode}</span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <RoutingTag routing={batch?.routing} className="text-[11px]" />
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="truncate">{item?.name || '—'}</span>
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
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{mv.performedByName}</span>
                          {mv.workOrderCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-medium text-[#0F766E] dark:text-teal-400">
                                {mv.workOrderCode}
                              </span>
                            </>
                          )}
                          {(mv.location || batch?.warehouseLocation) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                                <MapPin className="h-3 w-3 text-[#0F766E] dark:text-teal-400" />
                                {mv.location || batch?.warehouseLocation}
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
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{mv.notes}</p>
                        )}
                      </div>

                      <div className="shrink-0 text-left">
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-white">
                          {formatNumber(mv.quantity)} {mv.unit}
                        </div>
                        {stage === 'receiving' && batch?.maxCapacityQty && (
                          <div className="text-[11px] font-medium text-[#0F766E] tabular-nums dark:text-teal-400">
                            {batch.receivedQty >= batch.maxCapacityQty
                              ? `مكتمل (${formatNumber(batch.maxCapacityQty)})`
                              : `يلزم للإتمام: ${formatNumber(Math.max(0, Number((batch.maxCapacityQty - batch.receivedQty).toFixed(2))))}`}
                          </div>
                        )}
                        {mv.shift && (
                          <div className="text-[11px] text-slate-400">وردية {mv.shift}</div>
                        )}
                      </div>
                    </button>
                    {canOpenEditModal && onEditMovement && (
                      <button
                        type="button"
                        onClick={() => setEditingMovement(mv)}
                        title={canEditOperations ? 'تعديل العملية' : 'تعديل تاريخ العملية'}
                        aria-label={canEditOperations ? 'تعديل العملية' : 'تعديل تاريخ العملية'}
                        className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{canEditOperations ? 'تعديل' : 'التاريخ'}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <datalist id="operation-locations-list">
        {uniqueLocations.map((loc) => (
          <option key={loc} value={loc} />
        ))}
      </datalist>

      <datalist id="operation-grades-list">
        {uniqueGrades.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>

      <datalist id="operation-natures-list">
        {uniqueNatures.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      {canOpenEditModal && onEditMovement && (
        <EditMovementModal
          movement={editingMovement}
          batches={state.batches}
          items={state.items}
          movements={state.movements}
          locations={uniqueLocations}
          grades={uniqueGrades}
          itemNatures={uniqueNatures}
          canEditFields={canEditOperations}
          canEditDate={canEditOperationDate}
          onClose={() => setEditingMovement(null)}
          onSave={async (movementId, input) => {
            const res = await onEditMovement(movementId, input);
            if (res.message && !res.error) {
              setFeedback({ type: 'ok', text: res.message });
            }
            return res;
          }}
        />
      )}

      <CameraScannerModal
        open={scannerTarget !== null}
        title={
          scannerTarget === 'work_order'
            ? 'مسح باركود أمر الشغل'
            : stage === 'receiving'
            ? 'مسح ملصق الاستلام بالكاميرا'
            : stage === 'manufacturing'
            ? 'مسح باتش التصنيع'
            : 'مسح باتش التعبئة'
        }
        subtitle={
          scannerTarget === 'work_order'
            ? 'وجّه الكاميرا نحو أمر الشغل لربطه تلقائياً بعملية الصرف.'
            : 'يدعم قراءة جميع ملصقات الأصناف والباتشات مع التعبئة التلقائية.'
        }
        onScan={handleCameraScan}
        onClose={() => setScannerTarget(null)}
      />
    </div>
  );
};
