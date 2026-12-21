import React, { useMemo, useState } from 'react';
import { Download, Lock, MapPin, Pencil, Printer, ShieldAlert } from 'lucide-react';
import type { AppDatabaseState, AppUser, StageMovement } from '../types/domain';
import {
  DEFAULT_ROUTING,
  exportCsvWithBom,
  formatCurrency,
  formatDateAr,
  formatDateTimeAr,
  formatNumber,
  getBatchRouting,
  getBatchValue,
  getBatchWaitingDays,
  getItemNatureAnalytics,
  getLocationAnalytics,
  getMovementLocation,
  getUniqueGrades,
  getUniqueItemNatures,
  getUniqueLocations,
  getUniqueRoutings,
  hasPermission,
  normalizeArLabelKey,
  type UpdateMovementInput,
} from '../services/dataService';
import { ROLE_META } from '../data/seed';
import { EditMovementModal } from './EditMovementModal';
import { RoutingTag } from './RoutingTag';
import {
  SmartFilterBar,
  matchesDateRange,
  matchesSmartSearch,
  type DatePresetId,
} from './SmartFilterBar';

type ActionResult = { error?: string; message?: string };

interface ReportsViewProps {
  mode: 'reports' | 'audit';
  state: AppDatabaseState;
  currentUser: AppUser;
  onEditMovement?: (movementId: string, input: UpdateMovementInput) => ActionResult | Promise<ActionResult>;
}

type ReportTab = 'consolidated' | 'nature' | 'locations' | 'receiving' | 'manufacturing' | 'packaging' | 'routing';

const REPORT_TABS: { id: ReportTab; label: string }[] = [
  { id: 'consolidated', label: 'التقرير المجمّع لكل المراحل' },
  { id: 'nature', label: 'رصيد الصنف (الطبيعة + الدرجة)' },
  { id: 'locations', label: 'تحليلات المواقع' },
  { id: 'receiving', label: 'تقرير الاستلام' },
  { id: 'manufacturing', label: 'تقرير التصنيع' },
  { id: 'packaging', label: 'تقرير التعبئة' },
  { id: 'routing', label: 'تقرير التوجيه والمخاطر' },
];

export const ReportsAndAuditView: React.FC<ReportsViewProps> = ({
  mode,
  state,
  currentUser,
  onEditMovement,
}) => {
  const canExport = hasPermission(currentUser, state.rolePermissions, 'export_data');
  const canAudit = hasPermission(currentUser, state.rolePermissions, 'view_audit_log');
  const canViewFinance = hasPermission(currentUser, state.rolePermissions, 'view_financial_impact');
  const canEditOperations = hasPermission(currentUser, state.rolePermissions, 'edit_operations');
  const canEditOperationDate = hasPermission(currentUser, state.rolePermissions, 'edit_operation_date');
  const canOpenEditModal = canEditOperations || canEditOperationDate;

  const [activeTab, setActiveTab] = useState<ReportTab>('consolidated');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [reportQuery, setReportQuery] = useState<string>('');
  const [reportRoutingFilter, setReportRoutingFilter] = useState<string>('all');
  const [reportShiftFilter, setReportShiftFilter] = useState<string>('all');
  const [reportActorFilter, setReportActorFilter] = useState<string>('all');
  const [reportDatePreset, setReportDatePreset] = useState<DatePresetId>('all');
  const [reportDateFrom, setReportDateFrom] = useState<string>('');
  const [reportDateTo, setReportDateTo] = useState<string>('');
  const [natureItemFilter, setNatureItemFilter] = useState<string>('all');
  const [natureTypeFilter, setNatureTypeFilter] = useState<string>('all');
  const [natureGradeFilter, setNatureGradeFilter] = useState<string>('all');
  const [natureGroupByGrade, setNatureGroupByGrade] = useState<boolean>(true);
  const [editingMovement, setEditingMovement] = useState<StageMovement | null>(null);

  // Audit log smart filter state (unconditional hooks)
  const [auditQuery, setAuditQuery] = useState<string>('');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('all');
  const [auditActorFilter, setAuditActorFilter] = useState<string>('all');
  const [auditEntityFilter, setAuditEntityFilter] = useState<string>('all');
  const [auditDatePreset, setAuditDatePreset] = useState<DatePresetId>('all');
  const [auditDateFrom, setAuditDateFrom] = useState<string>('');
  const [auditDateTo, setAuditDateTo] = useState<string>('');

  const batchById = useMemo(() => new Map(state.batches.map((b) => [b.id, b])), [state.batches]);
  const itemById = useMemo(() => new Map(state.items.map((i) => [i.id, i])), [state.items]);

  const uniqueLocations = useMemo(
    () => getUniqueLocations(state.batches, state.movements),
    [state.batches, state.movements]
  );

  const uniqueRoutings = useMemo(
    () => getUniqueRoutings(state.batches),
    [state.batches]
  );

  const uniqueGrades = useMemo(
    () => getUniqueGrades(state.movements),
    [state.movements]
  );

  const uniqueNatures = useMemo(
    () => getUniqueItemNatures(state.movements),
    [state.movements]
  );

  const uniqueShifts = useMemo(() => {
    const set = new Set<string>();
    for (const m of state.movements) {
      if (m.shift?.trim()) set.add(m.shift.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.movements]);

  const uniqueActors = useMemo(() => {
    const set = new Set<string>();
    for (const m of state.movements) {
      if (m.performedByName?.trim()) set.add(m.performedByName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.movements]);

  const usedNatureOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of state.movements) {
      if (m.stage !== 'manufacturing' && m.stage !== 'packaging') continue;
      const label = m.itemNature?.trim() || 'غير محدد';
      const key = normalizeArLabelKey(label);
      if (!map.has(key)) map.set(key, label);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.movements]);

  const usedGradeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of state.movements) {
      if (m.stage !== 'manufacturing' && m.stage !== 'packaging') continue;
      const label = m.grade?.trim() || 'بدون درجة';
      const key = normalizeArLabelKey(label);
      if (!map.has(key)) map.set(key, label);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.movements]);

  const auditActions = useMemo(() => {
    const set = new Set<string>();
    for (const a of state.auditLogs) {
      if (a.action?.trim()) set.add(a.action.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.auditLogs]);

  const auditActors = useMemo(() => {
    const set = new Set<string>();
    for (const a of state.auditLogs) {
      if (a.actorName?.trim()) set.add(a.actorName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [state.auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    return state.auditLogs.filter((a) => {
      if (auditActionFilter !== 'all' && a.action !== auditActionFilter) return false;
      if (auditActorFilter !== 'all' && a.actorName !== auditActorFilter) return false;
      if (auditEntityFilter !== 'all' && a.entityType !== auditEntityFilter) return false;
      if (!matchesDateRange(a.createdAt, auditDateFrom, auditDateTo)) return false;
      return matchesSmartSearch(auditQuery, [
        a.actorName,
        ROLE_META[a.actorRole]?.label,
        a.action,
        a.entityRef,
        a.entityType,
        a.details,
      ]);
    });
  }, [
    state.auditLogs,
    auditActionFilter,
    auditActorFilter,
    auditEntityFilter,
    auditDateFrom,
    auditDateTo,
    auditQuery,
  ]);

  const hasAdvancedReportFilters =
    natureTypeFilter !== 'all' ||
    natureGradeFilter !== 'all' ||
    reportShiftFilter !== 'all' ||
    reportActorFilter !== 'all';

  const hasAnyReportFilter =
    locationFilter !== 'all' ||
    reportRoutingFilter !== 'all' ||
    natureItemFilter !== 'all' ||
    hasAdvancedReportFilters ||
    Boolean(reportQuery.trim()) ||
    Boolean(reportDateFrom || reportDateTo);

  const reportAdvancedActiveCount =
    (natureTypeFilter !== 'all' ? 1 : 0) +
    (natureGradeFilter !== 'all' ? 1 : 0) +
    (reportShiftFilter !== 'all' ? 1 : 0) +
    (reportActorFilter !== 'all' ? 1 : 0);

  const reportActiveCount =
    reportAdvancedActiveCount +
    (locationFilter !== 'all' ? 1 : 0) +
    (reportRoutingFilter !== 'all' ? 1 : 0) +
    (natureItemFilter !== 'all' ? 1 : 0) +
    (reportQuery.trim() ? 1 : 0) +
    (reportDateFrom || reportDateTo ? 1 : 0);

  const resetReportFilters = () => {
    setLocationFilter('all');
    setReportQuery('');
    setReportRoutingFilter('all');
    setReportShiftFilter('all');
    setReportActorFilter('all');
    setReportDatePreset('all');
    setReportDateFrom('');
    setReportDateTo('');
    setNatureItemFilter('all');
    setNatureTypeFilter('all');
    setNatureGradeFilter('all');
  };

  // Filtered movements obeying ALL active report filters
  const scopedMovements = useMemo(() => {
    const natFilterKey = natureTypeFilter !== 'all' ? normalizeArLabelKey(natureTypeFilter) : null;
    const grdFilterKey = natureGradeFilter !== 'all' ? normalizeArLabelKey(natureGradeFilter) : null;
    return state.movements.filter((m) => {
      if (locationFilter !== 'all' && getMovementLocation(m, batchById) !== locationFilter) return false;
      if (natureItemFilter !== 'all' && m.itemId !== natureItemFilter) return false;
      const b = batchById.get(m.batchId);
      const routing = b ? getBatchRouting(b) : '';
      if (reportRoutingFilter !== 'all' && routing !== reportRoutingFilter) return false;
      if (reportShiftFilter !== 'all' && (m.shift?.trim() || '') !== reportShiftFilter) return false;
      if (reportActorFilter !== 'all' && (m.performedByName?.trim() || '') !== reportActorFilter) return false;
      if (!matchesDateRange(m.createdAt, reportDateFrom, reportDateTo)) return false;
      if (natFilterKey && normalizeArLabelKey(m.itemNature?.trim() || 'غير محدد') !== natFilterKey) return false;
      if (grdFilterKey && normalizeArLabelKey(m.grade?.trim() || 'بدون درجة') !== grdFilterKey) return false;
      if (reportQuery.trim()) {
        const it = itemById.get(m.itemId);
        return matchesSmartSearch(reportQuery, [
          m.batchCode,
          routing,
          it?.name,
          it?.sku,
          b?.supplier,
          getMovementLocation(m, batchById),
          m.itemNature,
          m.grade,
          m.workOrderCode,
          m.lineName,
          m.shift,
          m.referenceNo,
          m.performedByName,
        ]);
      }
      return true;
    });
  }, [
    state.movements,
    batchById,
    itemById,
    locationFilter,
    natureItemFilter,
    reportRoutingFilter,
    reportShiftFilter,
    reportActorFilter,
    reportDateFrom,
    reportDateTo,
    natureTypeFilter,
    natureGradeFilter,
    reportQuery,
  ]);

  // Filtered batches obeying location, item, routing, date, query, and movement-level filters
  const locationBatches = useMemo(() => {
    const matchedMoveBatchIds = new Set(scopedMovements.map((m) => m.batchId));
    const hasMoveOnlyFilters =
      natureTypeFilter !== 'all' ||
      natureGradeFilter !== 'all' ||
      reportShiftFilter !== 'all' ||
      reportActorFilter !== 'all';

    return state.batches.filter((b) => {
      if (natureItemFilter !== 'all' && b.itemId !== natureItemFilter) return false;
      const routing = getBatchRouting(b);
      if (reportRoutingFilter !== 'all' && routing !== reportRoutingFilter) return false;

      if (locationFilter !== 'all') {
        const batchMatchesLoc = (b.warehouseLocation?.trim() || 'غير محدد') === locationFilter;
        const moveMatchesLoc = state.movements.some(
          (mv) => mv.batchId === b.id && getMovementLocation(mv, batchById) === locationFilter
        );
        if (!batchMatchesLoc && !moveMatchesLoc) return false;
      }

      if (hasMoveOnlyFilters) {
        if (!matchedMoveBatchIds.has(b.id)) return false;
      } else {
        if ((reportDateFrom || reportDateTo) && !matchesDateRange(b.createdAt, reportDateFrom, reportDateTo) && !matchedMoveBatchIds.has(b.id)) {
          return false;
        }
        if (reportQuery.trim()) {
          const it = itemById.get(b.itemId);
          const batchMatchesQuery = matchesSmartSearch(reportQuery, [
            b.batchCode,
            routing,
            b.supplier,
            b.warehouseLocation,
            it?.name,
            it?.sku,
          ]);
          if (!batchMatchesQuery && !matchedMoveBatchIds.has(b.id)) return false;
        }
      }
      return true;
    });
  }, [
    state.batches,
    state.movements,
    batchById,
    itemById,
    scopedMovements,
    locationFilter,
    natureItemFilter,
    reportRoutingFilter,
    natureTypeFilter,
    natureGradeFilter,
    reportShiftFilter,
    reportActorFilter,
    reportDateFrom,
    reportDateTo,
    reportQuery,
  ]);

  const scopedState = useMemo<AppDatabaseState>(
    () => ({
      ...state,
      batches: locationBatches,
      movements: scopedMovements,
    }),
    [state, locationBatches, scopedMovements]
  );

  const locationSummary = useMemo(() => {
    const all = getLocationAnalytics(scopedState);
    if (locationFilter === 'all') return all;
    return all.filter((l) => l.location === locationFilter);
  }, [scopedState, locationFilter]);

  const itemSummary = useMemo(() => {
    return state.items
      .map((item) => {
        const batches = locationBatches.filter((b) => b.itemId === item.id);
        const rec = batches.reduce((s, b) => s + b.receivedQty, 0);
        const mfg = batches.reduce((s, b) => s + b.manufacturedQty, 0);
        const pkg = batches.reduce((s, b) => s + b.packagedQty, 0);
        const rem = batches.reduce((s, b) => s + b.remainingQty, 0);
        const recWithMfg = batches.filter((b) => b.manufacturedQty > 0).reduce((s, b) => s + b.receivedQty, 0);
        const loss = recWithMfg > 0 ? Math.max(0, Number((recWithMfg - mfg).toFixed(2))) : 0;
        const yieldPct = recWithMfg > 0 ? ((mfg / recWithMfg) * 100).toFixed(1) : '—';
        const totalValue = Number(batches.reduce((s, b) => s + getBatchValue(state, b, 'remaining'), 0).toFixed(2));
        const routingCounts = new Map<string, number>();
        for (const b of batches) {
          const r = getBatchRouting(b);
          routingCounts.set(r, (routingCounts.get(r) || 0) + 1);
        }
        const routingBreakdown = Array.from(routingCounts.entries())
          .map(([k, v]) => `${k}: ${v}`)
          .join(' | ');
        return { item, count: batches.length, rec, mfg, pkg, rem, loss, yieldPct, totalValue, routingBreakdown };
      })
      .filter((r) => !hasAnyReportFilter || r.count > 0);
  }, [state, locationBatches, hasAnyReportFilter]);

  const totals = useMemo(() => {
    const count = itemSummary.reduce((s, r) => s + r.count, 0);
    const rec = Number(itemSummary.reduce((s, r) => s + r.rec, 0).toFixed(2));
    const mfg = Number(itemSummary.reduce((s, r) => s + r.mfg, 0).toFixed(2));
    const loss = Number(itemSummary.reduce((s, r) => s + r.loss, 0).toFixed(2));
    const pkg = Number(itemSummary.reduce((s, r) => s + r.pkg, 0).toFixed(2));
    const rem = Number(itemSummary.reduce((s, r) => s + r.rem, 0).toFixed(2));
    const totalValue = Number(itemSummary.reduce((s, r) => s + r.totalValue, 0).toFixed(2));
    return { count, rec, mfg, loss, pkg, rem, totalValue };
  }, [itemSummary]);

  const routingSummary = useMemo(() => {
    return getUniqueRoutings(locationBatches).map((routing) => {
      const batches = locationBatches.filter((b) => getBatchRouting(b) === routing);
      return {
        routing,
        count: batches.length,
        rec: Number(batches.reduce((s, b) => s + b.receivedQty, 0).toFixed(2)),
        mfg: Number(batches.reduce((s, b) => s + b.manufacturedQty, 0).toFixed(2)),
        pkg: Number(batches.reduce((s, b) => s + b.packagedQty, 0).toFixed(2)),
        rem: Number(batches.reduce((s, b) => s + b.remainingQty, 0).toFixed(2)),
        value: Number(batches.reduce((s, b) => s + getBatchValue(state, b, 'remaining'), 0).toFixed(2)),
      };
    });
  }, [state, locationBatches]);

  const receivingMovements = useMemo(
    () =>
      scopedMovements
        .filter((m) => m.stage === 'receiving')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [scopedMovements]
  );

  const manufacturingMovements = useMemo(
    () =>
      scopedMovements
        .filter((m) => m.stage === 'manufacturing')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [scopedMovements]
  );

  const packagingMovements = useMemo(
    () =>
      scopedMovements
        .filter((m) => m.stage === 'packaging')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [scopedMovements]
  );

  const mfgGradeBreakdown = useMemo(() => {
    const map = new Map<string, { grade: string; count: number; totalQty: number }>();
    for (const m of manufacturingMovements) {
      const key = m.grade?.trim() || 'بدون درجة محددة';
      const cur = map.get(key) || { grade: key, count: 0, totalQty: 0 };
      cur.count += 1;
      cur.totalQty = Number((cur.totalQty + m.quantity).toFixed(2));
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
  }, [manufacturingMovements]);

  const mfgNatureBreakdown = useMemo(() => {
    const map = new Map<string, { nature: string; count: number; totalQty: number }>();
    for (const m of manufacturingMovements) {
      const key = m.itemNature?.trim() || 'بدون طبيعة محددة';
      const cur = map.get(key) || { nature: key, count: 0, totalQty: 0 };
      cur.count += 1;
      cur.totalQty = Number((cur.totalQty + m.quantity).toFixed(2));
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
  }, [manufacturingMovements]);

  const itemNatureSummary = useMemo(
    () =>
      getItemNatureAnalytics(scopedState, {
        itemId: natureItemFilter,
        itemNature: natureTypeFilter,
        grade: natureGradeFilter,
        locationFilter,
        splitByGrade: natureGroupByGrade,
      }),
    [scopedState, natureItemFilter, natureTypeFilter, natureGradeFilter, locationFilter, natureGroupByGrade]
  );

  const itemNatureTotals = useMemo(() => {
    const manufactured = Number(itemNatureSummary.reduce((s, r) => s + r.manufacturedQty, 0).toFixed(2));
    const packaged = Number(itemNatureSummary.reduce((s, r) => s + r.packagedQty, 0).toFixed(2));
    const remaining = Number(itemNatureSummary.reduce((s, r) => s + r.remainingQty, 0).toFixed(2));
    return { manufactured, packaged, remaining, combos: itemNatureSummary.length };
  }, [itemNatureSummary]);

  const natureFilteredMovements = useMemo(
    () =>
      scopedMovements
        .filter((m) => m.stage === 'manufacturing' || m.stage === 'packaging')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [scopedMovements]
  );

  const riskBatches = useMemo(() => {
    return locationBatches
      .filter((b) => {
        const r = getBatchRouting(b);
        return r === DEFAULT_ROUTING || r === 'DROP' || b.stopShipActive || b.status === 'on_hold';
      })
      .sort((a, b) => {
        if (a.stopShipActive && !b.stopShipActive) return -1;
        if (!a.stopShipActive && b.stopShipActive) return 1;
        return getBatchWaitingDays(b) - getBatchWaitingDays(a);
      });
  }, [locationBatches]);

  if (mode === 'audit') {
    if (!canAudit) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <Lock className="mx-auto h-8 w-8 text-amber-600" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
            سجل التدقيق محصور للمشرف العام ومدير النظام
          </h2>
        </div>
      );
    }

    const auditActiveCount =
      (auditQuery.trim() ? 1 : 0) +
      (auditActionFilter !== 'all' ? 1 : 0) +
      (auditActorFilter !== 'all' ? 1 : 0) +
      (auditEntityFilter !== 'all' ? 1 : 0) +
      (auditDateFrom || auditDateTo ? 1 : 0);

    const resetAuditFilters = () => {
      setAuditQuery('');
      setAuditActionFilter('all');
      setAuditActorFilter('all');
      setAuditEntityFilter('all');
      setAuditDatePreset('all');
      setAuditDateFrom('');
      setAuditDateTo('');
    };

    const exportAudit = () => {
      exportCsvWithBom(
        'tracking-audit-log.csv',
        ['الوقت', 'المستخدم', 'الدور', 'العملية', 'المرجع', 'التفاصيل'],
        filteredAuditLogs.map((a) => [
          a.createdAt,
          a.actorName,
          ROLE_META[a.actorRole].label,
          a.action,
          a.entityRef,
          a.details,
        ])
      );
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              سجل التدقيق الأمني والعمليات
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              سجل زمني غير قابل للتعديل يوثق كل عملية إدخال أو تعديل أو إيقاف باتش أو تغيير صلاحية.
            </p>
          </div>
          {canExport && (
            <button
              type="button"
              onClick={exportAudit}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              <span>تصدير السجل</span>
            </button>
          )}
        </div>

        <SmartFilterBar
          query={auditQuery}
          onQueryChange={setAuditQuery}
          searchPlaceholder="بحث ذكي بالعملية أو المستخدم أو المرجع أو التفاصيل..."
          primaryControls={
            <>
              <select
                aria-label="تصفية حسب نوع العملية"
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="min-h-[40px] max-w-[220px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="all">كل العمليات ({auditActions.length})</option>
                {auditActions.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
              <select
                aria-label="تصفية حسب المستخدم"
                value={auditActorFilter}
                onChange={(e) => setAuditActorFilter(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="all">كل المستخدمين ({auditActors.length})</option>
                {auditActors.map((actor) => (
                  <option key={actor} value={actor}>
                    {actor}
                  </option>
                ))}
              </select>
              <select
                aria-label="تصفية حسب نوع السجل"
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="all">كل الأنواع</option>
                <option value="batch">باتشات</option>
                <option value="movement">حركات مراحل</option>
                <option value="item">أصناف</option>
                <option value="work_order">أوامر شغل</option>
                <option value="issue">بلاغات</option>
                <option value="user">مستخدمون</option>
                <option value="permission">صلاحيات</option>
              </select>
            </>
          }
          showDateRange
          dateLabel="تاريخ العملية"
          datePreset={auditDatePreset}
          onDatePresetChange={setAuditDatePreset}
          dateFrom={auditDateFrom}
          dateTo={auditDateTo}
          onDateFromChange={setAuditDateFrom}
          onDateToChange={setAuditDateTo}
          activeCount={auditActiveCount}
          onReset={resetAuditFilters}
          totalCount={state.auditLogs.length}
          filteredCount={filteredAuditLogs.length}
          countLabel="حدث"
        />

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {filteredAuditLogs.length === 0 ? (
            <p className="p-12 text-center text-sm text-slate-500">
              {state.auditLogs.length === 0
                ? 'لا توجد عمليات مسجلة في سجل التدقيق حتى الآن.'
                : 'لا توجد سجلات مطابقة للفلاتر الحالية.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAuditLogs.map((log) => (
                <li key={log.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-white">{log.action}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="font-mono text-[#0F766E] dark:text-teal-400">{log.entityRef}</span>
                    </div>
                    <span className="text-xs text-slate-400 tabular-nums">{formatDateTimeAr(log.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{log.details}</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {log.actorName} · {ROLE_META[log.actorRole].label}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  const handleExportActive = () => {
    if (activeTab === 'consolidated') {
      const headers = ['رمز الصنف', 'اسم الصنف', 'عدد الباتشات', 'توزيع التوجيهات', 'المستلم', 'المصنّع', 'الفاقد', 'المنصرف', 'المتبقي', 'نسبة الكفاءة %'];
      if (canViewFinance) headers.push('القيمة المتبقية');
      exportCsvWithBom(
        'tracking-consolidated-report.csv',
        headers,
        itemSummary.map((r) => {
          const row: (string | number)[] = [
            r.item.sku,
            r.item.name,
            r.count,
            r.routingBreakdown || '—',
            r.rec,
            r.mfg,
            r.loss,
            r.pkg,
            r.rem,
            r.yieldPct,
          ];
          if (canViewFinance) row.push(r.totalValue);
          return row;
        })
      );
      return;
    }

    if (activeTab === 'nature') {
      if (natureGroupByGrade) {
        exportCsvWithBom(
          'tracking-item-nature-grade-report.csv',
          [
            'رمز الصنف',
            'اسم الصنف',
            'طبيعة الصنف',
            'الدرجة',
            'الوحدة',
            'عدد الباتشات',
            'المصنّع',
            'المعبأ',
            'المتبقي للتعبئة',
            'نسبة التعبئة %',
            'أرقام الباتشات',
          ],
          itemNatureSummary.map((r) => [
            r.itemSku,
            r.itemName,
            r.itemNature,
            r.grade || 'بدون درجة',
            r.unit,
            r.batchCount,
            r.manufacturedQty,
            r.packagedQty,
            r.remainingQty,
            `${r.fulfillmentPct}%`,
            r.batchCodes.join(' | '),
          ])
        );
      } else {
        exportCsvWithBom(
          'tracking-item-by-nature-report.csv',
          [
            'رمز الصنف',
            'اسم الصنف',
            'طبيعة الصنف',
            'الوحدة',
            'عدد الباتشات',
            'المصنّع',
            'المعبأ',
            'المتبقي للتعبئة',
            'تفاصيل الدرجات',
            'أرقام الباتشات',
          ],
          itemNatureSummary.map((r) => [
            r.itemSku,
            r.itemName,
            r.itemNature,
            r.unit,
            r.batchCount,
            r.manufacturedQty,
            r.packagedQty,
            r.remainingQty,
            r.gradesBreakdown || '—',
            r.batchCodes.join(' | '),
          ])
        );
      }
      return;
    }

    if (activeTab === 'locations') {
      const headers = [
        'الموقع',
        'إجمالي العمليات',
        'عمليات الاستلام',
        'عمليات التصنيع',
        'عمليات التعبئة',
        'عدد الباتشات',
        'المستلم',
        'المصنّع',
        'المنصرف',
        'الرصيد المتبقي',
        'متوسط الكفاءة %',
        'البلاغات النشطة',
      ];
      if (canViewFinance) headers.push('القيمة المخزنية بالموقع');
      exportCsvWithBom(
        'tracking-locations-analytics.csv',
        headers,
        locationSummary.map((l) => {
          const row: (string | number)[] = [
            l.location,
            l.operationCount,
            l.receivingCount,
            l.manufacturingCount,
            l.packagingCount,
            l.batchCount,
            l.receivedQty,
            l.manufacturedQty,
            l.packagedQty,
            l.remainingQty,
            l.avgYieldPct === null ? '—' : l.avgYieldPct,
            l.openIssuesCount,
          ];
          if (canViewFinance) row.push(l.valueAtLocation);
          return row;
        })
      );
      return;
    }

    if (activeTab === 'receiving') {
      exportCsvWithBom(
        'tracking-receiving-stage-report.csv',
        ['الوقت', 'الباتش', 'التوجيه', 'الصنف', 'الدرجة', 'المورد', 'الموقع', 'رقم المرجع', 'الصلاحية', 'الكمية', 'الوحدة', 'المسؤول'],
        receivingMovements.map((m) => {
          const b = batchById.get(m.batchId);
          const it = itemById.get(m.itemId);
          return [
            m.createdAt,
            m.batchCode,
            b ? getBatchRouting(b) : '—',
            it?.name || '—',
            m.grade || '—',
            b?.supplier || '—',
            getMovementLocation(m, batchById),
            m.referenceNo || '—',
            b?.expiryDate || '—',
            m.quantity,
            m.unit,
            m.performedByName,
          ];
        })
      );
      return;
    }

    if (activeTab === 'manufacturing') {
      exportCsvWithBom(
        'tracking-manufacturing-stage-report.csv',
        ['الوقت', 'الباتش', 'التوجيه', 'الصنف', 'طبيعة الصنف', 'الدرجة', 'الموقع', 'خط الإنتاج', 'الوردية', 'الكمية المصنّعة', 'الوحدة', 'الكفاءة %', 'المسؤول'],
        manufacturingMovements.map((m) => {
          const b = batchById.get(m.batchId);
          const it = itemById.get(m.itemId);
          const yieldPct = b && b.receivedQty > 0 ? ((b.manufacturedQty / b.receivedQty) * 100).toFixed(1) : '—';
          return [
            m.createdAt,
            m.batchCode,
            b ? getBatchRouting(b) : '—',
            it?.name || '—',
            m.itemNature || '—',
            m.grade || '—',
            getMovementLocation(m, batchById),
            m.lineName || '—',
            m.shift || '—',
            m.quantity,
            m.unit,
            yieldPct,
            m.performedByName,
          ];
        })
      );
      return;
    }

    if (activeTab === 'packaging') {
      exportCsvWithBom(
        'tracking-packaging-stage-report.csv',
        ['الوقت', 'الباتش', 'التوجيه', 'الصنف', 'طبيعة الصنف', 'الدرجة', 'الموقع', 'أمر الشغل', 'الخط', 'الوردية', 'الكمية المنصرفة', 'الوحدة', 'المسؤول'],
        packagingMovements.map((m) => {
          const b = batchById.get(m.batchId);
          const it = itemById.get(m.itemId);
          return [
            m.createdAt,
            m.batchCode,
            b ? getBatchRouting(b) : '—',
            it?.name || '—',
            m.itemNature || '—',
            m.grade || '—',
            getMovementLocation(m, batchById),
            m.workOrderCode || '—',
            m.lineName || '—',
            m.shift || '—',
            m.quantity,
            m.unit,
            m.performedByName,
          ];
        })
      );
      return;
    }

    const headers = ['الباتش', 'التوجيه', 'الصنف', 'الموقع', 'الحالة', 'إيقاف شحن', 'أيام الانتظار', 'المتبقي', 'الوحدة', 'تاريخ الانتهاء'];
    if (canViewFinance) headers.push('القيمة المعرّضة للخطر');
    exportCsvWithBom(
      'tracking-routing-risk-report.csv',
      headers,
      riskBatches.map((b) => {
        const it = itemById.get(b.itemId);
        const row: (string | number)[] = [
          b.batchCode,
          getBatchRouting(b),
          it?.name || '—',
          b.warehouseLocation || '—',
          b.status,
          b.stopShipActive ? 'نعم' : 'لا',
          getBatchWaitingDays(b),
          b.remainingQty,
          it?.unit || '',
          b.expiryDate,
        ];
        if (canViewFinance) row.push(getBatchValue(state, b, 'remaining'));
        return row;
      })
    );
  };

  const activeTabLabel = REPORT_TABS.find((t) => t.id === activeTab)?.label || '';

  return (
    <div className="space-y-6">
      {/* Official Print-Only Header */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xl font-bold text-slate-900">Tracking System — {activeTabLabel}</div>
            <div className="mt-1 text-xs text-slate-600">تقرير تشغيلي رسمي معتمد</div>
          </div>
          <div className="text-left text-xs text-slate-600">
            <div>تاريخ الإصدار: {formatDateTimeAr(new Date().toISOString())}</div>
            <div>أصدره: {currentUser.name} ({ROLE_META[currentUser.role].label})</div>
          </div>
        </div>
      </div>

      {/* Screen Header */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            التقارير المجمّعة والمفصّلة حسب المرحلة
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            اعرض التقرير المجمّع لكل المراحل أو انتقل لتقرير مفصّل لكل مرحلة مع الطباعة الرسمية والتصدير المباشر.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {uniqueLocations.length > 0 && (
            <div className="relative flex items-center">
              <MapPin className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
              <select
                aria-label="تصفية التقارير حسب الموقع"
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white pr-8 pl-3 text-xs font-semibold text-slate-800 hover:border-[#0F766E] focus:border-[#0F766E] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="all">كل المواقع ({uniqueLocations.length})</option>
                {uniqueLocations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة رسمية</span>
          </button>
          {canExport && (
            <button
              type="button"
              onClick={handleExportActive}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>تصدير CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Report Tabs */}
      <div className="no-print flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900">
        {REPORT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white text-[#0F766E] shadow-sm dark:bg-slate-800 dark:text-teal-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Unified Smart Filter Bar across all report tabs */}
      <SmartFilterBar
        query={reportQuery}
        onQueryChange={setReportQuery}
        searchPlaceholder="بحث ذكي بباتش أو صنف أو طبيعة أو درجة أو أمر شغل أو مورد أو خط..."
        primaryControls={
          <>
            <select
              aria-label="تصفية التقارير حسب الصنف"
              value={natureItemFilter}
              onChange={(e) => setNatureItemFilter(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل الأصناف ({state.items.length})</option>
              {state.items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} ({it.sku})
                </option>
              ))}
            </select>
            <select
              aria-label="تصفية التقارير حسب التوجيه"
              value={reportRoutingFilter}
              onChange={(e) => setReportRoutingFilter(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="all">كل التوجيهات</option>
              {uniqueRoutings.map((rt) => (
                <option key={rt} value={rt}>
                  {rt}
                </option>
              ))}
            </select>
          </>
        }
        advancedControls={
          <>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">طبيعة الصنف</label>
              <select
                value={natureTypeFilter}
                onChange={(e) => setNatureTypeFilter(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الطبائع ({usedNatureOptions.length})</option>
                {usedNatureOptions.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">الدرجة</label>
              <select
                value={natureGradeFilter}
                onChange={(e) => setNatureGradeFilter(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الدرجات ({usedGradeOptions.length})</option>
                {usedGradeOptions.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">الوردية</label>
              <select
                value={reportShiftFilter}
                onChange={(e) => setReportShiftFilter(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل الورديات</option>
                {uniqueShifts.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">المسؤول</label>
              <select
                value={reportActorFilter}
                onChange={(e) => setReportActorFilter(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="all">كل المسؤولين</option>
                {uniqueActors.map((ac) => (
                  <option key={ac} value={ac}>
                    {ac}
                  </option>
                ))}
              </select>
            </div>
          </>
        }
        showDateRange
        dateLabel="فترة التقرير"
        datePreset={reportDatePreset}
        onDatePresetChange={setReportDatePreset}
        dateFrom={reportDateFrom}
        dateTo={reportDateTo}
        onDateFromChange={setReportDateFrom}
        onDateToChange={setReportDateTo}
        activeCount={reportActiveCount}
        advancedActiveCount={reportAdvancedActiveCount}
        onReset={resetReportFilters}
        totalCount={
          activeTab === 'consolidated'
            ? state.items.length
            : activeTab === 'locations'
            ? uniqueLocations.length
            : activeTab === 'receiving'
            ? state.movements.filter((m) => m.stage === 'receiving').length
            : activeTab === 'manufacturing'
            ? state.movements.filter((m) => m.stage === 'manufacturing').length
            : activeTab === 'packaging'
            ? state.movements.filter((m) => m.stage === 'packaging').length
            : activeTab === 'nature'
            ? state.movements.filter((m) => m.stage === 'manufacturing' || m.stage === 'packaging').length
            : state.batches.length
        }
        filteredCount={
          activeTab === 'consolidated'
            ? itemSummary.length
            : activeTab === 'locations'
            ? locationSummary.length
            : activeTab === 'receiving'
            ? receivingMovements.length
            : activeTab === 'manufacturing'
            ? manufacturingMovements.length
            : activeTab === 'packaging'
            ? packagingMovements.length
            : activeTab === 'nature'
            ? natureFilteredMovements.length
            : riskBatches.length
        }
        countLabel={
          activeTab === 'consolidated'
            ? 'صنف'
            : activeTab === 'locations'
            ? 'موقع'
            : activeTab === 'routing'
            ? 'باتش مراقَب'
            : 'حركة'
        }
      />

      {/* TAB 1: CONSOLIDATED REPORT */}
      {activeTab === 'consolidated' && (
        <div className="space-y-6">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                التقرير المجمّع حسب الصنف (الاستلام · التصنيع · التعبئة · الفاقد)
              </h2>
            </div>
            {itemSummary.length === 0 ? (
              <p className="p-12 text-center text-sm text-slate-500">
                لا توجد أصناف أو باتشات مسجلة بعد لعرض التقرير المجمّع.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3">الصنف</th>
                      <th className="px-4 py-3 text-left">الباتشات</th>
                      <th className="px-4 py-3">التوجيهات</th>
                      <th className="px-4 py-3 text-left">المستلم</th>
                      <th className="px-4 py-3 text-left">المصنّع</th>
                      <th className="px-4 py-3 text-left">الفاقد</th>
                      <th className="px-4 py-3 text-left">المنصرف</th>
                      <th className="px-4 py-3 text-left">المتبقي</th>
                      <th className="px-4 py-3 text-left">الكفاءة</th>
                      {canViewFinance && <th className="px-4 py-3 text-left">القيمة المتبقية</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {itemSummary.map((r) => (
                      <tr key={r.item.id}>
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-900 dark:text-white">{r.item.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">{r.item.sku} · {r.item.unit}</div>
                        </td>
                        <td className="px-4 py-3.5 text-left font-mono text-xs tabular-nums">{r.count}</td>
                        <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {r.routingBreakdown || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-left font-mono text-xs tabular-nums">{formatNumber(r.rec)}</td>
                        <td className="px-4 py-3.5 text-left font-mono text-xs font-medium tabular-nums text-[#0F766E] dark:text-teal-400">
                          {formatNumber(r.mfg)}
                        </td>
                        <td className="px-4 py-3.5 text-left font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                          {formatNumber(r.loss)}
                        </td>
                        <td className="px-4 py-3.5 text-left font-mono text-xs tabular-nums">{formatNumber(r.pkg)}</td>
                        <td className="px-4 py-3.5 text-left font-mono text-xs font-semibold tabular-nums">{formatNumber(r.rem)}</td>
                        <td className="px-4 py-3.5 text-left font-mono text-xs font-semibold tabular-nums">
                          {r.yieldPct === '—' ? '—' : `${r.yieldPct}%`}
                        </td>
                        {canViewFinance && (
                          <td className="px-4 py-3.5 text-left font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatCurrency(r.totalValue)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-200 bg-slate-50/80 text-xs font-bold dark:border-slate-700 dark:bg-slate-800/60">
                    <tr>
                      <td className="px-5 py-3 text-slate-900 dark:text-white">الإجمالي العام</td>
                      <td className="px-4 py-3 text-left font-mono tabular-nums">{totals.count}</td>
                      <td className="px-4 py-3 text-slate-500">—</td>
                      <td className="px-4 py-3 text-left font-mono tabular-nums">{formatNumber(totals.rec)}</td>
                      <td className="px-4 py-3 text-left font-mono tabular-nums text-[#0F766E] dark:text-teal-400">{formatNumber(totals.mfg)}</td>
                      <td className="px-4 py-3 text-left font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatNumber(totals.loss)}</td>
                      <td className="px-4 py-3 text-left font-mono tabular-nums">{formatNumber(totals.pkg)}</td>
                      <td className="px-4 py-3 text-left font-mono tabular-nums">{formatNumber(totals.rem)}</td>
                      <td className="px-4 py-3 text-left font-mono tabular-nums">—</td>
                      {canViewFinance && (
                        <td className="px-4 py-3 text-left font-mono tabular-nums">{formatCurrency(totals.totalValue)}</td>
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          {state.batches.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  ملخص الكميات حسب التوجيه
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3">التوجيه</th>
                      <th className="px-5 py-3 text-left">الباتشات</th>
                      <th className="px-5 py-3 text-left">المستلم</th>
                      <th className="px-5 py-3 text-left">المصنّع</th>
                      <th className="px-5 py-3 text-left">المنصرف</th>
                      <th className="px-5 py-3 text-left">المتبقي</th>
                      {canViewFinance && <th className="px-5 py-3 text-left">القيمة المتبقية</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {routingSummary.map((r) => (
                      <tr key={r.routing}>
                        <td className="px-5 py-3.5"><RoutingTag routing={r.routing} /></td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums">{r.count}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums">{formatNumber(r.rec)}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs font-medium tabular-nums text-[#0F766E] dark:text-teal-400">{formatNumber(r.mfg)}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums">{formatNumber(r.pkg)}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs font-semibold tabular-nums">{formatNumber(r.rem)}</td>
                        {canViewFinance && (
                          <td className="px-5 py-3.5 text-left font-mono text-xs font-semibold tabular-nums">{formatCurrency(r.value)}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 1A: ITEM BY NATURE REPORT */}
      {activeTab === 'nature' && (
        <div className="space-y-5">
          {/* Grouping Mode Toggle */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              طريقة تجميع الأرصدة في هذا التقرير (الفلاتر أعلاه مطبّقة بالكامل):
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setNatureGroupByGrade(true)}
                className={`min-h-[34px] rounded-md px-3 text-[11px] font-semibold transition-colors ${
                  natureGroupByGrade
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                دمج الطبيعة + الدرجة
              </button>
              <button
                type="button"
                onClick={() => setNatureGroupByGrade(false)}
                className={`min-h-[34px] rounded-md px-3 text-[11px] font-semibold transition-colors ${
                  !natureGroupByGrade
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                حسب الطبيعة فقط
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500">
                {natureGroupByGrade
                  ? 'عدد التفريعات (صنف × طبيعة × درجة)'
                  : 'عدد المجموعات (صنف × طبيعة)'}
              </div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {itemNatureTotals.combos}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500">إجمالي المُصنّع</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0F766E] dark:text-teal-400">
                {formatNumber(itemNatureTotals.manufactured)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500">إجمالي المُعبّأ</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatNumber(itemNatureTotals.packaged)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-500">المتبقي للتعبئة</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                {formatNumber(itemNatureTotals.remaining)}
              </div>
            </div>
          </div>

          {/* Summary Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {natureGroupByGrade
                  ? `تفريع رصيد الصنف بدمج (الطبيعة + الدرجة) (${itemNatureSummary.length})`
                  : `ملخص الأصناف حسب طبيعة التصنيع (${itemNatureSummary.length})`}
              </h2>
            </div>
            {itemNatureSummary.length === 0 ? (
              <p className="p-12 text-center text-sm text-slate-500">
                لا توجد عمليات تصنيع أو تعبئة مطابقة للتصفية الحالية.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">الصنف</th>
                      <th className="px-4 py-3">طبيعة الصنف</th>
                      {natureGroupByGrade && <th className="px-4 py-3">الدرجة</th>}
                      <th className="px-3 py-3 text-left">الباتشات</th>
                      <th className="px-3 py-3 text-left">المُصنّع</th>
                      <th className="px-3 py-3 text-left">المُعبّأ</th>
                      <th className="px-3 py-3 text-left">المتبقي للتعبئة</th>
                      {natureGroupByGrade ? (
                        <th className="px-3 py-3 text-left">نسبة التعبئة</th>
                      ) : (
                        <th className="px-4 py-3">توزيع الدرجات</th>
                      )}
                      <th className="px-4 py-3">أرقام الباتشات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {itemNatureSummary.map((r) => (
                      <tr key={r.key}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{r.itemName}</div>
                          <div className="font-mono text-[11px] text-slate-500">{r.itemSku} · {r.unit}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-block rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            {r.itemNature}
                          </span>
                        </td>
                        {natureGroupByGrade && (
                          <td className="px-4 py-3">
                            <span className="inline-block rounded bg-teal-50 px-2 py-0.5 text-xs font-semibold text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300">
                              {r.grade || 'بدون درجة'}
                            </span>
                          </td>
                        )}
                        <td className="px-3 py-3 text-left font-mono tabular-nums">{r.batchCount}</td>
                        <td className="px-3 py-3 text-left font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                          {formatNumber(r.manufacturedQty)} {r.unit}
                        </td>
                        <td className="px-3 py-3 text-left font-mono tabular-nums text-slate-700 dark:text-slate-200">
                          {formatNumber(r.packagedQty)} {r.unit}
                        </td>
                        <td className="px-3 py-3 text-left font-mono font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                          {formatNumber(r.remainingQty)} {r.unit}
                        </td>
                        {natureGroupByGrade ? (
                          <td className="px-3 py-3 text-left">
                            <div className="inline-flex items-center gap-2">
                              <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                                <div
                                  className="h-full rounded-full bg-[#0F766E]"
                                  style={{ width: `${r.fulfillmentPct}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                {r.fulfillmentPct}%
                              </span>
                            </div>
                          </td>
                        ) : (
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {r.gradesBreakdown || '—'}
                          </td>
                        )}
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {r.batchCodes.join('، ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Detailed Movements Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                سجل التتبع التفصيلي للصنف والطبيعة ({natureFilteredMovements.length})
              </h2>
            </div>
            {natureFilteredMovements.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">لا توجد حركات مطابقة للتصفية.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">الوقت</th>
                      <th className="px-3 py-3">المرحلة</th>
                      <th className="px-3 py-3">الباتش</th>
                      <th className="px-3 py-3">الصنف</th>
                      <th className="px-3 py-3">طبيعة الصنف</th>
                      <th className="px-3 py-3">الدرجة</th>
                      <th className="px-3 py-3">الموقع</th>
                      <th className="px-3 py-3">الخط / أمر الشغل</th>
                      <th className="px-3 py-3 text-left">الكمية</th>
                      <th className="px-3 py-3">المسؤول</th>
                      {canOpenEditModal && onEditMovement && <th className="no-print px-3 py-3 text-center">{canEditOperations ? 'تعديل' : 'التاريخ'}</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {natureFilteredMovements.map((m) => {
                      const it = itemById.get(m.itemId);
                      return (
                        <tr key={m.id}>
                          <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateTimeAr(m.createdAt)}</td>
                          <td className="px-3 py-3 font-semibold text-slate-700 dark:text-slate-200">
                            {m.stage === 'manufacturing' ? 'تصنيع' : 'تعبئة'}
                          </td>
                          <td className="px-3 py-3 font-mono font-semibold text-slate-900 dark:text-white">{m.batchCode}</td>
                          <td className="px-3 py-3 font-medium text-slate-900 dark:text-white">{it?.name || '—'}</td>
                          <td className="px-3 py-3 font-semibold text-indigo-700 dark:text-indigo-300">
                            {m.itemNature || 'غير محدد'}
                          </td>
                          <td className="px-3 py-3 text-[#0F766E] dark:text-teal-300">{m.grade || '—'}</td>
                          <td className="px-3 py-3 text-slate-600 dark:text-slate-300">{getMovementLocation(m, batchById)}</td>
                          <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                            {m.workOrderCode ? (
                              <span className="font-mono font-semibold text-[#0F766E] dark:text-teal-400">{m.workOrderCode}</span>
                            ) : (
                              m.lineName || '—'
                            )}
                          </td>
                          <td className="px-3 py-3 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatNumber(m.quantity)} {m.unit}
                          </td>
                          <td className="px-3 py-3 text-slate-600 dark:text-slate-300">{m.performedByName}</td>
                          {canOpenEditModal && onEditMovement && (
                            <td className="no-print px-3 py-3 text-center">
                              <button
                                type="button"
                                onClick={() => setEditingMovement(m)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:text-slate-300"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>{canEditOperations ? 'تعديل' : 'التاريخ'}</span>
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 1B: LOCATIONS ANALYTICS REPORT */}
      {activeTab === 'locations' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              تقرير وتحليلات المواقع عبر جميع العمليات ({locationSummary.length})
            </h2>
          </div>
          {locationSummary.length === 0 ? (
            <p className="p-12 text-center text-sm text-slate-500">لا توجد بيانات مواقع مسجلة حتى الآن.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">الموقع</th>
                    <th className="px-3 py-3 text-left">إجمالي العمليات</th>
                    <th className="px-3 py-3 text-left">استلام / تصنيع / تعبئة</th>
                    <th className="px-3 py-3 text-left">الباتشات</th>
                    <th className="px-3 py-3 text-left">المستلم</th>
                    <th className="px-3 py-3 text-left">المصنّع</th>
                    <th className="px-3 py-3 text-left">المنصرف</th>
                    <th className="px-3 py-3 text-left">المتبقي بالموقع</th>
                    <th className="px-3 py-3 text-left">متوسط الكفاءة</th>
                    <th className="px-3 py-3 text-left">بلاغات نشطة</th>
                    {canViewFinance && <th className="px-4 py-3 text-left">القيمة بالموقع</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {locationSummary.map((l) => (
                    <tr key={l.location}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                          <span>{l.location}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-left font-mono font-semibold tabular-nums">{formatNumber(l.operationCount)}</td>
                      <td className="px-3 py-3 text-left font-mono tabular-nums text-slate-500">
                        {l.receivingCount} / {l.manufacturingCount} / {l.packagingCount}
                      </td>
                      <td className="px-3 py-3 text-left font-mono tabular-nums">{formatNumber(l.batchCount)}</td>
                      <td className="px-3 py-3 text-left font-mono tabular-nums">{formatNumber(l.receivedQty)}</td>
                      <td className="px-3 py-3 text-left font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                        {formatNumber(l.manufacturedQty)}
                      </td>
                      <td className="px-3 py-3 text-left font-mono tabular-nums">{formatNumber(l.packagedQty)}</td>
                      <td className="px-3 py-3 text-left font-mono font-semibold tabular-nums">{formatNumber(l.remainingQty)}</td>
                      <td className="px-3 py-3 text-left font-mono tabular-nums">
                        {l.avgYieldPct === null ? '—' : `${l.avgYieldPct}%`}
                      </td>
                      <td className="px-3 py-3 text-left font-mono tabular-nums">{l.openIssuesCount}</td>
                      {canViewFinance && (
                        <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums">
                          {formatCurrency(l.valueAtLocation)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: RECEIVING STAGE REPORT */}
      {activeTab === 'receiving' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              تقرير مرحلة الاستلام المفصّل ({receivingMovements.length})
            </h2>
          </div>
          {receivingMovements.length === 0 ? (
            <p className="p-12 text-center text-sm text-slate-500">لا توجد حركات استلام مسجلة حتى الآن.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">الوقت</th>
                    <th className="px-4 py-3">الباتش</th>
                    <th className="px-4 py-3">التوجيه</th>
                    <th className="px-4 py-3">الصنف</th>
                    <th className="px-4 py-3">الدرجة</th>
                    <th className="px-4 py-3">المورد</th>
                    <th className="px-4 py-3">الموقع</th>
                    <th className="px-4 py-3">رقم المرجع</th>
                    <th className="px-4 py-3">الصلاحية</th>
                    <th className="px-4 py-3 text-left">الكمية</th>
                    <th className="px-4 py-3">المسؤول</th>
                    {canOpenEditModal && onEditMovement && <th className="no-print px-3 py-3 text-center">{canEditOperations ? 'تعديل' : 'التاريخ'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {receivingMovements.map((m) => {
                    const b = batchById.get(m.batchId);
                    const it = itemById.get(m.itemId);
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateTimeAr(m.createdAt)}</td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">{m.batchCode}</td>
                        <td className="px-4 py-3">{b ? <RoutingTag routing={b.routing} /> : '—'}</td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{it?.name || '—'}</td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{m.grade || '—'}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{b?.supplier || '—'}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{getMovementLocation(m, batchById)}</td>
                        <td className="px-4 py-3 font-mono text-slate-500">{m.referenceNo || '—'}</td>
                        <td className="px-4 py-3 tabular-nums text-slate-500">{b ? formatDateAr(b.expiryDate) : '—'}</td>
                        <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(m.quantity)} {m.unit}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{m.performedByName}</td>
                        {canOpenEditModal && onEditMovement && (
                          <td className="no-print px-3 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => setEditingMovement(m)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:text-slate-300"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>{canEditOperations ? 'تعديل' : 'التاريخ'}</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: MANUFACTURING STAGE REPORT */}
      {activeTab === 'manufacturing' && (
        <div className="space-y-5">
          {mfgNatureBreakdown.some((n) => n.nature !== 'بدون طبيعة محددة') && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                ملخص مخرجات التصنيع حسب طبيعة الصنف
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {mfgNatureBreakdown.map((n) => (
                  <div
                    key={n.nature}
                    className="rounded-lg border border-indigo-200/70 bg-indigo-50/50 px-3 py-2.5 dark:border-indigo-900/50 dark:bg-indigo-950/20"
                  >
                    <div className="text-xs font-semibold text-indigo-800 dark:text-indigo-200">{n.nature}</div>
                    <div className="mt-1 font-mono text-base font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                      {formatNumber(n.totalQty)}
                    </div>
                    <div className="text-[11px] text-slate-500">{n.count} عملية</div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {mfgGradeBreakdown.some((g) => g.grade !== 'بدون درجة محددة') && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                ملخص مخرجات التصنيع حسب الدرجة
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {mfgGradeBreakdown.map((g) => (
                  <div
                    key={g.grade}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{g.grade}</div>
                    <div className="mt-1 font-mono text-base font-bold tabular-nums text-[#0F766E] dark:text-teal-400">
                      {formatNumber(g.totalQty)}
                    </div>
                    <div className="text-[11px] text-slate-500">{g.count} عملية</div>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                تقرير مرحلة التصنيع المفصّل ({manufacturingMovements.length})
              </h2>
            </div>
            {manufacturingMovements.length === 0 ? (
              <p className="p-12 text-center text-sm text-slate-500">لا توجد حركات تصنيع مسجلة حتى الآن.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">الوقت</th>
                      <th className="px-4 py-3">الباتش</th>
                      <th className="px-4 py-3">التوجيه</th>
                      <th className="px-4 py-3">الصنف</th>
                      <th className="px-4 py-3">طبيعة الصنف</th>
                      <th className="px-4 py-3">الدرجة</th>
                      <th className="px-4 py-3">الموقع</th>
                      <th className="px-4 py-3">خط الإنتاج</th>
                      <th className="px-4 py-3">الوردية</th>
                      <th className="px-4 py-3 text-left">الكمية المصنّعة</th>
                      <th className="px-4 py-3 text-left">نسبة الكفاءة</th>
                      <th className="px-4 py-3">المسؤول</th>
                      {canOpenEditModal && onEditMovement && <th className="no-print px-3 py-3 text-center">{canEditOperations ? 'تعديل' : 'التاريخ'}</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {manufacturingMovements.map((m) => {
                      const b = batchById.get(m.batchId);
                      const it = itemById.get(m.itemId);
                      const yieldPct = b && b.receivedQty > 0 ? ((b.manufacturedQty / b.receivedQty) * 100).toFixed(1) : null;
                      return (
                        <tr key={m.id}>
                          <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateTimeAr(m.createdAt)}</td>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">{m.batchCode}</td>
                          <td className="px-4 py-3">{b ? <RoutingTag routing={b.routing} /> : '—'}</td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{it?.name || '—'}</td>
                          <td className="px-4 py-3 font-semibold text-indigo-700 dark:text-indigo-300">{m.itemNature || '—'}</td>
                          <td className="px-4 py-3 font-semibold text-[#0F766E] dark:text-teal-300">{m.grade || '—'}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{getMovementLocation(m, batchById)}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{m.lineName || '—'}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{m.shift || '—'}</td>
                          <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums text-[#0F766E] dark:text-teal-400">
                            {formatNumber(m.quantity)} {m.unit}
                          </td>
                          <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums">
                            {yieldPct ? `${yieldPct}%` : '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{m.performedByName}</td>
                          {canOpenEditModal && onEditMovement && (
                            <td className="no-print px-3 py-3 text-center">
                              <button
                                type="button"
                                onClick={() => setEditingMovement(m)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:text-slate-300"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>{canEditOperations ? 'تعديل' : 'التاريخ'}</span>
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: PACKAGING STAGE REPORT */}
      {activeTab === 'packaging' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              تقرير مرحلة التعبئة والصرف المفصّل ({packagingMovements.length})
            </h2>
          </div>
          {packagingMovements.length === 0 ? (
            <p className="p-12 text-center text-sm text-slate-500">لا توجد حركات تعبئة مسجلة حتى الآن.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">الوقت</th>
                    <th className="px-4 py-3">الباتش</th>
                    <th className="px-4 py-3">التوجيه</th>
                    <th className="px-4 py-3">الصنف</th>
                    <th className="px-4 py-3">طبيعة الصنف</th>
                    <th className="px-4 py-3">الدرجة</th>
                    <th className="px-4 py-3">الموقع</th>
                    <th className="px-4 py-3">أمر الشغل</th>
                    <th className="px-4 py-3">الخط</th>
                    <th className="px-4 py-3">الوردية</th>
                    <th className="px-4 py-3 text-left">الكمية المنصرفة</th>
                    <th className="px-4 py-3">المسؤول</th>
                    {canOpenEditModal && onEditMovement && <th className="no-print px-3 py-3 text-center">{canEditOperations ? 'تعديل' : 'التاريخ'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {packagingMovements.map((m) => {
                    const b = batchById.get(m.batchId);
                    const it = itemById.get(m.itemId);
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateTimeAr(m.createdAt)}</td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">{m.batchCode}</td>
                        <td className="px-4 py-3">{b ? <RoutingTag routing={b.routing} /> : '—'}</td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{it?.name || '—'}</td>
                        <td className="px-4 py-3 font-semibold text-indigo-700 dark:text-indigo-300">{m.itemNature || '—'}</td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{m.grade || '—'}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{getMovementLocation(m, batchById)}</td>
                        <td className="px-4 py-3 font-mono font-semibold text-[#0F766E] dark:text-teal-400">
                          {m.workOrderCode || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{m.lineName || '—'}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{m.shift || '—'}</td>
                        <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatNumber(m.quantity)} {m.unit}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{m.performedByName}</td>
                        {canOpenEditModal && onEditMovement && (
                          <td className="no-print px-3 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => setEditingMovement(m)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0F766E] hover:text-[#0F766E] dark:border-slate-700 dark:text-slate-300"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>{canEditOperations ? 'تعديل' : 'التاريخ'}</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 5: ROUTING & RISK REPORT */}
      {activeTab === 'routing' && (
        <div className="space-y-6">
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                توزيع الأرصدة حسب التوجيه
              </h2>
            </div>
            {routingSummary.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">لا توجد باتشات مسجلة.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3">التوجيه</th>
                      <th className="px-5 py-3 text-left">الباتشات</th>
                      <th className="px-5 py-3 text-left">المستلم</th>
                      <th className="px-5 py-3 text-left">المصنّع</th>
                      <th className="px-5 py-3 text-left">المنصرف</th>
                      <th className="px-5 py-3 text-left">المتبقي</th>
                      {canViewFinance && <th className="px-5 py-3 text-left">القيمة</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {routingSummary.map((r) => (
                      <tr key={r.routing}>
                        <td className="px-5 py-3.5"><RoutingTag routing={r.routing} /></td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums">{r.count}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums">{formatNumber(r.rec)}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums text-[#0F766E] dark:text-teal-400">{formatNumber(r.mfg)}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs tabular-nums">{formatNumber(r.pkg)}</td>
                        <td className="px-5 py-3.5 text-left font-mono text-xs font-semibold tabular-nums">{formatNumber(r.rem)}</td>
                        {canViewFinance && (
                          <td className="px-5 py-3.5 text-left font-mono text-xs font-semibold tabular-nums">{formatCurrency(r.value)}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                الباتشات تحت المراقبة والخطر (WAITING / DROP / الموقوفة) — {riskBatches.length}
              </h2>
            </div>
            {riskBatches.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">لا توجد باتشات في حالات الانتظار أو الإيقاف أو DROP حالياً.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">الباتش</th>
                      <th className="px-4 py-3">التوجيه</th>
                      <th className="px-4 py-3">الصنف</th>
                      <th className="px-4 py-3">الموقع</th>
                      <th className="px-4 py-3">الحالة</th>
                      <th className="px-4 py-3 text-left">أيام الانتظار</th>
                      <th className="px-4 py-3 text-left">المتبقي</th>
                      <th className="px-4 py-3">تاريخ الانتهاء</th>
                      {canViewFinance && <th className="px-4 py-3 text-left">القيمة المعرّضة للخطر</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {riskBatches.map((b) => {
                      const it = itemById.get(b.itemId);
                      return (
                        <tr key={b.id}>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">
                            <span className="inline-flex items-center gap-1.5">
                              {b.stopShipActive && <ShieldAlert className="h-3.5 w-3.5 text-red-600" />}
                              {b.batchCode}
                            </span>
                          </td>
                          <td className="px-4 py-3"><RoutingTag routing={b.routing} /></td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{it?.name || '—'}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{b.warehouseLocation || '—'}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {b.stopShipActive ? 'إيقاف شحن طارئ' : b.status === 'on_hold' ? 'موقوف للجودة' : 'نشط'}
                          </td>
                          <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums">
                            {getBatchWaitingDays(b)} يوم
                          </td>
                          <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums">
                            {formatNumber(b.remainingQty)} {it?.unit}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-slate-500">{formatDateAr(b.expiryDate)}</td>
                          {canViewFinance && (
                            <td className="px-4 py-3 text-left font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                              {formatCurrency(getBatchValue(state, b, 'remaining'))}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Print-Only Signature Footer */}
      <div className="hidden print:grid grid-cols-3 gap-8 pt-10 text-center text-xs text-slate-700">
        <div className="border-t border-slate-400 pt-2">توقيع مسؤول المرحلة</div>
        <div className="border-t border-slate-400 pt-2">توقيع الجودة</div>
        <div className="border-t border-slate-400 pt-2">اعتماد المشرف العام</div>
      </div>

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
          onSave={onEditMovement}
        />
      )}
    </div>
  );
};
