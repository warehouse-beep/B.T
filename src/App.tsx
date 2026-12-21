/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownLeft,
  Award,
  BarChart3,
  Boxes,
  ClipboardList,
  Factory,
  FileText,
  GitBranch,
  History,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Route,
  ScanLine,
  Search,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { INITIAL_SEED_DATA, ROLE_META } from './data/seed';
import type {
  AppDatabaseState,
  AppUser,
  ItemCatalog,
  NavSection,
  PermissionKey,
  PublicAuditReportData,
  UserRole,
  WorkflowIssue,
  WorkOrder,
} from './types/domain';
import {
  allocateBatchToOrder,
  appendAudit,
  buildAuditShareUrl,
  createAuditRoomRecord,
  createCatalogItem,
  createId,
  deleteAuditRoomRecord,
  generateNextItemSku,
  getBatchRouting,
  getBlastRadius,
  getLocalPublicAuditRoomReport,
  hasPermission,
  isAuditRoomExpired,
  loadSessionUserId,
  loadState,
  mergeBatchRecords,
  purgeExpiredAuditRooms,
  recordManufacturing,
  recordPackaging,
  recordReceiving,
  releaseEmergencyStopShip,
  sanitizeAuditCode,
  saveSessionUserId,
  saveState,
  splitBatchRecord,
  toggleAuditRoomActive,
  triggerEmergencyStopShip,
  type BatchQualitySpecsUpdate,
  updateBatchesRouting,
  updateItemName,
  updateItemUnitCost,
  updateStageMovement,
  type AddManufacturingInput,
  type AddPackagingInput,
  type AddReceivingInput,
  type UpdateMovementInput,
} from './services/dataService';
import { useAutoUpdate } from './hooks/useAutoUpdate';
import { LoginScreen } from './components/LoginScreen';
import { DashboardView } from './components/DashboardView';
import { StageFormsView } from './components/StageFormsView';
import { BatchesView } from './components/BatchesView';
import { BatchDetailDrawer } from './components/BatchDetailDrawer';
import { WorkOrdersView } from './components/WorkOrdersView';
import { IssuesView } from './components/IssuesView';
import { AdminView } from './components/AdminView';
import { ReportsAndAuditView } from './components/ReportsAndAuditView';
import { ItemsView } from './components/ItemsView';
import { BatchRoutingView } from './components/BatchRoutingView';
import { MorningBriefView } from './components/MorningBriefView';
import { TraceabilityAndRecallView } from './components/TraceabilityAndRecallView';
import { SuppliersAndRecoveryView } from './components/SuppliersAndRecoveryView';
import { AuditRoomsView } from './components/AuditRoomsView';
import { PublicAuditReportView } from './components/PublicAuditReportView';
import { RoutingTag } from './components/RoutingTag';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SystemNotices } from './components/SystemNotices';
import { CameraScannerModal } from './components/CameraScannerModal';
import { parseScanCode } from './utils/scanParser';
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabaseClient';
import {
  bootstrapAdminSupabase,
  checkNeedsAdminSetupSupabase,
  dbAllocateBatch,
  dbChangeUserRole,
  dbCreateAuditRoom,
  dbCreateIssue,
  dbCreateItem,
  dbCreateUser,
  dbCreateWorkOrder,
  dbDeleteAuditRoom,
  dbFetchPublicAuditRoomReport,
  dbMergeBatches,
  dbPurgeExpiredAuditRooms,
  dbRecordManufacturing,
  dbRecordPackaging,
  dbRecordReceiving,
  dbReleaseStopShip,
  dbResolveIssue,
  dbSplitBatch,
  dbToggleAuditRoom,
  dbToggleBatchHold,
  dbTogglePermission,
  dbToggleUserActive,
  dbTriggerStopShip,
  dbUpdateBatchesRouting,
  dbUpdateItemName,
  dbUpdateItemUnitCost,
  dbUpdateStageMovement,
  fetchSupabaseDatabaseState,
  signInSupabase,
  signOutSupabase,
  subscribeToSupabaseChanges,
} from './services/supabaseSync';

const THEME_KEY = 'tracking_system_theme';
const CLOUD_ADMIN_READY_KEY = 'tracking_system_cloud_admin_ready';

function readAuditCodeFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('audit');
  if (!raw || !raw.trim()) return null;
  return sanitizeAuditCode(raw) || raw.trim().toUpperCase();
}

interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  requiredPerm?: PermissionKey;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'لوحة العمليات', shortLabel: 'الرئيسية', icon: LayoutDashboard },
  { id: 'morning_brief', label: 'ملخص الصباح', shortLabel: 'الملخص', icon: FileText },
  { id: 'items', label: 'الأصناف', shortLabel: 'الأصناف', icon: Layers },
  { id: 'receiving', label: 'الاستلام', shortLabel: 'استلام', icon: ArrowDownLeft },
  { id: 'manufacturing', label: 'التصنيع', shortLabel: 'تصنيع', icon: Factory },
  { id: 'packaging', label: 'التعبئة وأوامر الشغل', shortLabel: 'تعبئة', icon: Package },
  { id: 'batch_routing', label: 'توجيه الباتشات', shortLabel: 'التوجيه', icon: Route },
  { id: 'batches', label: 'سجل الباتشات', shortLabel: 'الباتشات', icon: Boxes },
  { id: 'traceability', label: 'التتبع والاستدعاء', shortLabel: 'التتبع', icon: GitBranch },
  { id: 'suppliers', label: 'المورّدون وإنقاذ القيمة', shortLabel: 'المورّدون', icon: Award },
  { id: 'work_orders', label: 'أوامر الشغل', shortLabel: 'الأوامر', icon: ClipboardList },
  { id: 'issues', label: 'المشاكل والجودة', shortLabel: 'البلاغات', icon: AlertTriangle },
  { id: 'reports', label: 'التقارير والكفاءة', shortLabel: 'التقارير', icon: BarChart3, requiredPerm: 'view_reports' },
  { id: 'audit_rooms', label: 'غرف المراجعة', shortLabel: 'المراجعة', icon: ShieldCheck, requiredPerm: 'manage_audit_rooms' },
  { id: 'admin', label: 'الحسابات والصلاحيات', shortLabel: 'الصلاحيات', icon: Users, requiredPerm: 'manage_users' },
  { id: 'audit', label: 'سجل التدقيق', shortLabel: 'التدقيق', icon: History, requiredPerm: 'view_audit_log' },
];

export default function App() {
  const { updateNotice, dismissNotice } = useAutoUpdate();
  const [state, setState] = useState<AppDatabaseState>(() =>
    isSupabaseConfigured ? structuredClone(INITIAL_SEED_DATA) : loadState()
  );
  const latestStateRef = React.useRef(state);
  latestStateRef.current = state;
  const [sessionUserId, setSessionUserId] = useState<string | null>(() =>
    isSupabaseConfigured ? null : loadSessionUserId()
  );
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [traceabilityBatchId, setTraceabilityBatchId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [globalScannerOpen, setGlobalScannerOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [publicAuditCode, setPublicAuditCode] = useState<string | null>(() => readAuditCodeFromLocation());
  const [publicAuditLoading, setPublicAuditLoading] = useState<boolean>(() => Boolean(readAuditCodeFromLocation() && isSupabaseConfigured));
  const [publicAuditError, setPublicAuditError] = useState<string>('');
  const [publicAuditReport, setPublicAuditReport] = useState<PublicAuditReportData | null>(null);

  const [syncError, setSyncError] = useState<string>('');
  const [cloudBooting, setCloudBooting] = useState<boolean>(isSupabaseConfigured);
  const [cloudAuthError, setCloudAuthError] = useState<string>('');
  const activeCloudMutationsRef = React.useRef(0);
  const [cloudSetupAllowed, setCloudSetupAllowed] = useState<boolean>(() => {
    if (!isSupabaseConfigured) return false;
    try {
      if (localStorage.getItem(CLOUD_ADMIN_READY_KEY) === '1') return false;
      if (localStorage.getItem('tracking_system_remember_email')) return false;
    } catch {
      // ignore
    }
    return true;
  });

  const markCloudAdminReady = React.useCallback(() => {
    setCloudSetupAllowed(false);
    try {
      localStorage.setItem(CLOUD_ADMIN_READY_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  const refreshFromSupabase = React.useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const res = await fetchSupabaseDatabaseState();
    if (res.error) {
      setSyncError(res.error);
      return;
    }
    if (res.state) {
      setState(res.state);
      setSyncError('');
    }
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured) return;
    saveState(state);
  }, [state]);

  const loadPublicAuditReport = React.useCallback(async (code: string) => {
    setPublicAuditError('');
    if (isSupabaseConfigured) {
      setPublicAuditLoading(true);
      const res = await dbFetchPublicAuditRoomReport(code);
      setPublicAuditLoading(false);
      if (res.error) {
        setPublicAuditError(res.error);
        setPublicAuditReport(null);
      } else {
        setPublicAuditReport(
          res.report || { valid: false, reason: 'not_found_or_expired', batches: [], movements: [] }
        );
      }
      return;
    }
    const localRes = getLocalPublicAuditRoomReport(latestStateRef.current, code);
    if (localRes.nextState) {
      setState(localRes.nextState);
    }
    setPublicAuditReport(localRes.report);
    setPublicAuditLoading(false);
  }, []);

  useEffect(() => {
    if (!publicAuditCode) return;
    void loadPublicAuditReport(publicAuditCode);
  }, [publicAuditCode, loadPublicAuditReport]);

  useEffect(() => {
    const onPopState = () => {
      setPublicAuditCode(readAuditCodeFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Periodic automatic cleanup of expired audit links/rooms from database / localStorage
  useEffect(() => {
    const timer = window.setInterval(() => {
      const rooms = latestStateRef.current.auditRooms || [];
      const hasExpired = rooms.some((r) => isAuditRoomExpired(r));
      if (!hasExpired) return;
      if (isSupabaseConfigured) {
        void dbPurgeExpiredAuditRooms().then((deleted) => {
          if (deleted > 0) void refreshFromSupabase();
        });
      } else {
        setState((prev) => {
          const { activeRooms, removedCount } = purgeExpiredAuditRooms(prev.auditRooms);
          return removedCount > 0 ? { ...prev, auditRooms: activeRooms } : prev;
        });
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [refreshFromSupabase]);

  const openAuditShareCode = React.useCallback((rawCode: string) => {
    const cleaned = sanitizeAuditCode(rawCode) || rawCode.trim().toUpperCase();
    if (!cleaned) return;
    try {
      window.history.pushState(null, '', buildAuditShareUrl(cleaned));
    } catch {
      // ignore history errors
    }
    setPublicAuditCode(cleaned);
  }, []);

  const exitPublicAuditView = React.useCallback(() => {
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    } catch {
      // ignore
    }
    setPublicAuditCode(null);
    setPublicAuditReport(null);
    setPublicAuditError('');
  }, []);

  const handlePublicAuditExpired = React.useCallback(() => {
    if (isSupabaseConfigured) {
      void dbPurgeExpiredAuditRooms().then((deleted) => {
        if (deleted > 0) void refreshFromSupabase();
      });
    } else {
      setState((prev) => {
        const { activeRooms, removedCount } = purgeExpiredAuditRooms(prev.auditRooms);
        return removedCount > 0 ? { ...prev, auditRooms: activeRooms } : prev;
      });
    }
  }, [refreshFromSupabase]);

  // Real Supabase session + live multi-device sync
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const client = getSupabaseClient();
    if (!client) {
      setCloudBooting(false);
      return;
    }

    let cancelled = false;
    let unsubscribeRealtime: (() => void) | null = null;

    const loadAuthedSession = async (userId: string | null) => {
      if (cancelled) return;
      if (unsubscribeRealtime) {
        unsubscribeRealtime();
        unsubscribeRealtime = null;
      }
      if (!userId) {
        setSessionUserId(null);
        setCloudBooting(false);
        return;
      }

      setSessionUserId(userId);
      const res = await fetchSupabaseDatabaseState();
      if (cancelled) return;
      if (res.error) {
        setCloudAuthError(res.error);
        setCloudBooting(false);
        return;
      }
      if (res.state) {
        if (res.state.users.length > 0) {
          markCloudAdminReady();
        }
        const matched = res.state.users.find((u) => u.id === userId);
        if (!matched) {
          setCloudAuthError('تم تسجيل الدخول ولكن لا يوجد ملف صلاحيات مرتبط بهذا الحساب.');
        } else if (!matched.active) {
          setCloudAuthError('تم تعطيل هذا الحساب من قبل مدير النظام.');
          await signOutSupabase();
          setSessionUserId(null);
        } else {
          setCloudAuthError('');
        }
        setState(res.state);
      }
      setCloudBooting(false);

      unsubscribeRealtime = subscribeToSupabaseChanges(() => {
        if (activeCloudMutationsRef.current > 0) return;
        void fetchSupabaseDatabaseState().then((latest) => {
          if (!cancelled && latest.state && activeCloudMutationsRef.current === 0) {
            setState(latest.state);
          }
        });
      });
    };

    void checkNeedsAdminSetupSupabase().then((needsSetup) => {
      if (cancelled || needsSetup === null) return;
      if (!needsSetup) {
        markCloudAdminReady();
      } else {
        setCloudSetupAllowed(true);
        try {
          localStorage.removeItem(CLOUD_ADMIN_READY_KEY);
        } catch {
          // ignore
        }
      }
    });

    void client.auth.getSession().then(({ data }) => {
      void loadAuthedSession(data.session?.user?.id || null);
    });

    const { data: authSub } = client.auth.onAuthStateChange((_event, session) => {
      void loadAuthedSession(session?.user?.id || null);
    });

    return () => {
      cancelled = true;
      authSub.subscription.unsubscribe();
      if (unsubscribeRealtime) unsubscribeRealtime();
    };
  }, [markCloudAdminReady]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Global Cmd/Ctrl+K shortcut for instant batch barcode lookup
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setSelectedBatchId(null);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentUser = useMemo<AppUser | null>(() => {
    if (!sessionUserId) return null;
    const found = state.users.find((u) => u.id === sessionUserId && u.active);
    return found || null;
  }, [sessionUserId, state.users]);

  const openIssuesCount = useMemo(
    () => state.issues.filter((i) => i.status !== 'resolved').length,
    [state.issues]
  );

  const activeStopShips = useMemo(
    () => (state.stopShipOrders || []).filter((s) => s.status === 'active'),
    [state.stopShipOrders]
  );

  const visibleNavItems = useMemo(() => {
    if (!currentUser) return [];
    return NAV_ITEMS.filter((item) => {
      if (!item.requiredPerm) return true;
      return hasPermission(currentUser, state.rolePermissions, item.requiredPerm);
    });
  }, [currentUser, state.rolePermissions]);

  const mobileTabItems = useMemo<NavItem[]>(() => {
    if (!currentUser) return [];
    const pickedIds: NavSection[] =
      currentUser.role === 'viewer'
        ? ['dashboard', 'items', 'batches', 'batch_routing']
        : currentUser.role === 'receiving_engineer'
        ? ['dashboard', 'receiving', 'items', 'batches']
        : currentUser.role === 'manufacturing_engineer'
        ? ['dashboard', 'manufacturing', 'batches', 'batch_routing']
        : currentUser.role === 'packaging_engineer'
        ? ['dashboard', 'packaging', 'batches', 'work_orders']
        : ['dashboard', 'batch_routing', 'items', 'batches'];
    return pickedIds
      .map((id) => NAV_ITEMS.find((n) => n.id === id))
      .filter((x): x is NavItem => Boolean(x));
  }, [currentUser]);

  const handleLogin = (user: AppUser) => {
    setSessionUserId(user.id);
    saveSessionUserId(user.id);
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === user.id ? { ...u, lastLoginAt: new Date().toISOString() } : u
      ),
    }));
    // Direct engineers to their natural home or dashboard
    setActiveNav('dashboard');
  };

  const handleCloudLogin = async (email: string, password: string) => {
    setCloudAuthError('');
    const res = await signInSupabase(email, password);
    if (res.error) return { error: res.error };
    markCloudAdminReady();
    setActiveNav('dashboard');
    return {};
  };

  const handleCloudSetupAdmin = async (input: {
    name: string;
    email: string;
    employeeCode: string;
    password: string;
  }) => {
    setCloudAuthError('');
    const res = await bootstrapAdminSupabase(input);
    if (res.alreadyInitialized) {
      markCloudAdminReady();
    }
    if (res.error) return { error: res.error };
    markCloudAdminReady();
    await refreshFromSupabase();
    setActiveNav('dashboard');
    return {};
  };

  const handleLogout = () => {
    if (isSupabaseConfigured) {
      void signOutSupabase();
    }
    setSessionUserId(null);
    saveSessionUserId(null);
    setSelectedBatchId(null);
    setMobileMenuOpen(false);
    setCloudAuthError('');
  };

  const handleSetupAdmin = (input: { name: string; email: string; employeeCode: string; password: string }) => {
    const now = new Date().toISOString();
    const adminUser: AppUser = {
      id: createId('usr'),
      name: input.name,
      email: input.email,
      employeeCode: input.employeeCode,
      role: 'system_admin',
      active: true,
      department: ROLE_META.system_admin.department,
      passwordHash: input.password,
      lastLoginAt: now,
      createdAt: now,
    };
    setState((prev) => ({
      ...prev,
      users: [adminUser],
      auditLogs: appendAudit(prev, adminUser, 'إعداد حساب مدير النظام', 'user', adminUser.employeeCode, adminUser.name),
    }));
    setSessionUserId(adminUser.id);
    saveSessionUserId(adminUser.id);
    setActiveNav('dashboard');
  };

  const runCloudMutation = (task: Promise<{ error?: string }>) => {
    activeCloudMutationsRef.current += 1;
    void task
      .then(async (res) => {
        if (res.error) {
          setSyncError(res.error);
        } else {
          setSyncError('');
        }
        await refreshFromSupabase();
      })
      .finally(() => {
        activeCloudMutationsRef.current = Math.max(0, activeCloudMutationsRef.current - 1);
      });
  };

  const runAwaitedCloudMutation = async (
    task: Promise<{ error?: string; message?: string }>
  ): Promise<{ error?: string; message?: string }> => {
    activeCloudMutationsRef.current += 1;
    try {
      const res = await task;
      if (res.error) {
        setSyncError(res.error);
        await refreshFromSupabase();
        return { error: res.error };
      }
      setSyncError('');
      await refreshFromSupabase();
      return { message: res.message };
    } finally {
      activeCloudMutationsRef.current = Math.max(0, activeCloudMutationsRef.current - 1);
    }
  };

  const handleReceivingSubmit = async (input: AddReceivingInput): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const result = recordReceiving(state, currentUser, input);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured) {
      return runAwaitedCloudMutation(dbRecordReceiving(currentUser, input));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleManufacturingSubmit = async (input: AddManufacturingInput): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const batch = state.batches.find((b) => b.id === input.batchId);
    const result = recordManufacturing(state, currentUser, input);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured) {
      if (!batch) return { error: 'الباتش المحدد غير موجود.' };
      return runAwaitedCloudMutation(dbRecordManufacturing(currentUser, batch, input));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handlePackagingSubmit = async (input: AddPackagingInput): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const batch = state.batches.find((b) => b.id === input.batchId);
    const wo = state.workOrders.find(
      (w) => w.orderCode.toUpperCase() === input.workOrderCode.trim().toUpperCase()
    );
    const result = recordPackaging(state, currentUser, input);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured) {
      if (!batch) return { error: 'الباتش المحدد غير موجود.' };
      return runAwaitedCloudMutation(dbRecordPackaging(currentUser, batch, wo, input));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleCreateItem = async (item: Omit<ItemCatalog, 'id' | 'createdAt'>): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const resolvedItem: Omit<ItemCatalog, 'id' | 'createdAt'> = {
      ...item,
      sku: item.sku.trim().toUpperCase() || generateNextItemSku(state.items),
    };
    const result = createCatalogItem(state, currentUser, resolvedItem);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured) {
      return runAwaitedCloudMutation(dbCreateItem(currentUser, resolvedItem));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleUpdateRouting = async (
    batchIds: string[],
    routing: string,
    note?: string,
    specs?: BatchQualitySpecsUpdate
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const batchCodes = state.batches.filter((b) => batchIds.includes(b.id)).map((b) => b.batchCode);
    const result = updateBatchesRouting(state, currentUser, batchIds, routing, note, specs);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured) {
      return runAwaitedCloudMutation(dbUpdateBatchesRouting(currentUser, batchIds, batchCodes, routing, note, specs));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleOpenItem = (itemId: string) => {
    setSelectedBatchId(null);
    setSelectedItemId(itemId);
    setActiveNav('items');
  };

  const handleOpenTraceability = (batchId: string) => {
    setSelectedBatchId(null);
    setTraceabilityBatchId(batchId);
    setActiveNav('traceability');
  };

  const handleSplitBatch = async (
    batchId: string,
    splitQty: number,
    suffix: string,
    routing: string,
    reason: string
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const source = state.batches.find((b) => b.id === batchId);
    const result = splitBatchRecord(state, currentUser, batchId, splitQty, suffix, routing, reason);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && source) {
      return runAwaitedCloudMutation(dbSplitBatch(currentUser, source, splitQty, suffix, routing, reason));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleMergeBatches = async (
    batchIds: string[],
    newCode: string,
    routing: string,
    reason: string
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const uniqueIds = Array.from(new Set(batchIds));
    const sources = state.batches.filter((b) => uniqueIds.includes(b.id));
    const result = mergeBatchRecords(state, currentUser, batchIds, newCode, routing, reason);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured) {
      return runAwaitedCloudMutation(dbMergeBatches(currentUser, sources, newCode, routing, reason));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleAllocateBatch = async (
    batchId: string,
    qty: number,
    workOrderCode: string
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const batch = state.batches.find((b) => b.id === batchId);
    const result = allocateBatchToOrder(state, currentUser, batchId, qty, workOrderCode);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && batch) {
      return runAwaitedCloudMutation(dbAllocateBatch(currentUser, batch, qty, workOrderCode));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleUpdateUnitCost = async (
    itemId: string,
    unitCost: number
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const item = state.items.find((i) => i.id === itemId);
    const result = updateItemUnitCost(state, currentUser, itemId, unitCost);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && item) {
      return runAwaitedCloudMutation(dbUpdateItemUnitCost(currentUser, item, unitCost));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleUpdateItemName = async (
    itemId: string,
    newName: string
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const item = state.items.find((i) => i.id === itemId);
    const result = updateItemName(state, currentUser, itemId, newName);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && item) {
      return runAwaitedCloudMutation(dbUpdateItemName(currentUser, item, newName));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleEditMovement = async (
    movementId: string,
    input: UpdateMovementInput
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const mv = state.movements.find((m) => m.id === movementId);
    const batch = mv ? state.batches.find((b) => b.id === mv.batchId) : undefined;
    const targetBatch = input.targetBatchId
      ? state.batches.find((b) => b.id === input.targetBatchId)
      : batch;
    const result = updateStageMovement(state, currentUser, movementId, input);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && mv && batch) {
      return runAwaitedCloudMutation(
        dbUpdateStageMovement(currentUser, mv, batch, state.workOrders, input, targetBatch)
      );
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleTriggerStopShip = async (
    batchId: string,
    reason: string
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const blast = getBlastRadius(state, batchId);
    const result = triggerEmergencyStopShip(state, currentUser, batchId, reason);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && blast) {
      return runAwaitedCloudMutation(
        dbTriggerStopShip(currentUser, blast.rootBatch, blast.affectedBatches, reason, blast.totalValueAtRisk)
      );
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleReleaseStopShip = async (
    stopOrderId: string,
    note: string
  ): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const order = (state.stopShipOrders || []).find((s) => s.id === stopOrderId);
    const result = releaseEmergencyStopShip(state, currentUser, stopOrderId, note);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && order) {
      const affectedIdSet = new Set(order.affectedBatchIds);
      const affectedBatches = state.batches.filter((b) => affectedIdSet.has(b.id));
      return runAwaitedCloudMutation(dbReleaseStopShip(currentUser, order, affectedBatches, note));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleCreateAuditRoom = async (input: {
    title: string;
    inspectorName: string;
    routingFilter?: string;
    batchCodes: string[];
    expiresAt: string;
  }): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const result = createAuditRoomRecord(state, currentUser, input);
    if (result.error) return { error: result.error };
    const createdRoom = result.nextState.auditRooms?.[0];
    if (isSupabaseConfigured && createdRoom) {
      return runAwaitedCloudMutation(dbCreateAuditRoom(currentUser, createdRoom));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleToggleAuditRoom = async (roomId: string): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const room = (state.auditRooms || []).find((r) => r.id === roomId);
    const result = toggleAuditRoomActive(state, currentUser, roomId);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && room) {
      return runAwaitedCloudMutation(dbToggleAuditRoom(currentUser, room));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleDeleteAuditRoom = async (roomId: string): Promise<{ error?: string; message?: string }> => {
    if (!currentUser) return { error: 'يرجى تسجيل الدخول.' };
    const room = (state.auditRooms || []).find((r) => r.id === roomId);
    const result = deleteAuditRoomRecord(state, currentUser, roomId);
    if (result.error) return { error: result.error };
    if (isSupabaseConfigured && room) {
      return runAwaitedCloudMutation(dbDeleteAuditRoom(currentUser, room));
    }
    setState(result.nextState);
    return { message: result.message };
  };

  const handleToggleHold = (batchId: string, hold: boolean, reason: string) => {
    if (!currentUser || !hasPermission(currentUser, state.rolePermissions, 'toggle_quality_hold')) return;
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch) return;
    const nextStatus = hold
      ? 'on_hold'
      : batch.packagedQty >= batch.manufacturedQty && batch.manufacturedQty > 0
      ? 'completed'
      : batch.packagedQty > 0
      ? 'packaging'
      : batch.manufacturedQty > 0
      ? 'manufacturing'
      : 'received';

    setState((prev) => ({
      ...prev,
      batches: prev.batches.map((b) =>
        b.id === batchId
          ? {
              ...b,
              status: nextStatus,
              holdReason: hold ? reason : undefined,
              updatedAt: new Date().toISOString(),
            }
          : b
      ),
      auditLogs: appendAudit(
        prev,
        currentUser,
        hold ? 'إيقاف باتش للجودة' : 'تحرير باتش من الإيقاف',
        'batch',
        batch.batchCode,
        reason
      ),
    }));
    if (isSupabaseConfigured) {
      runCloudMutation(dbToggleBatchHold(currentUser, batch, hold, reason));
    }
  };

  const handleCreateWorkOrder = (wo: Omit<WorkOrder, 'id' | 'fulfilledQty' | 'status' | 'createdAt'>) => {
    if (!currentUser) return;
    const newWo: WorkOrder = {
      ...wo,
      id: createId('wo'),
      fulfilledQty: 0,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      workOrders: [newWo, ...prev.workOrders],
      auditLogs: appendAudit(prev, currentUser, 'إنشاء أمر شغل', 'work_order', newWo.orderCode, newWo.customerOrLine),
    }));
    if (isSupabaseConfigured) {
      runCloudMutation(dbCreateWorkOrder(currentUser, wo));
    }
  };

  const handleCreateIssue = (
    issue: Pick<WorkflowIssue, 'batchId' | 'batchCode' | 'title' | 'description' | 'severity'>
  ) => {
    if (!currentUser) return;
    const newIssue: WorkflowIssue = {
      ...issue,
      id: createId('iss'),
      status: 'open',
      reportedByName: currentUser.name,
      reportedByRole: currentUser.role,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      issues: [newIssue, ...prev.issues],
      auditLogs: appendAudit(prev, currentUser, 'تسجيل بلاغ تشغيلي', 'issue', issue.batchCode || 'عام', issue.title),
    }));
    if (isSupabaseConfigured) {
      runCloudMutation(dbCreateIssue(currentUser, issue));
    }
  };

  const handleResolveIssue = (issueId: string, note: string) => {
    if (!currentUser) return;
    const issue = state.issues.find((i) => i.id === issueId);
    if (!issue) return;
    setState((prev) => ({
      ...prev,
      issues: prev.issues.map((i) =>
        i.id === issueId
          ? {
              ...i,
              status: 'resolved',
              resolvedByName: currentUser.name,
              resolutionNote: note,
              resolvedAt: new Date().toISOString(),
            }
          : i
      ),
      auditLogs: appendAudit(prev, currentUser, 'إغلاق ومعالجة بلاغ', 'issue', issue.batchCode || issue.title, note),
    }));
    if (isSupabaseConfigured) {
      runCloudMutation(dbResolveIssue(currentUser, issue, note));
    }
  };

  const handleAddUser = (input: { name: string; email: string; employeeCode: string; role: UserRole; department: string; password: string }) => {
    if (!currentUser) return;
    if (state.users.some((u) => u.email.toLowerCase() === input.email.toLowerCase())) return;
    const newUser: AppUser = {
      id: createId('usr'),
      name: input.name,
      email: input.email,
      employeeCode: input.employeeCode,
      role: input.role,
      department: input.department,
      active: true,
      passwordHash: isSupabaseConfigured ? '' : input.password,
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      users: [...prev.users, newUser],
      auditLogs: appendAudit(prev, currentUser, 'إضافة مستخدم جديد', 'user', newUser.employeeCode, `${newUser.name} (${ROLE_META[newUser.role].label})`),
    }));
    if (isSupabaseConfigured) {
      runCloudMutation(dbCreateUser(currentUser, input));
    }
  };

  const handleToggleUserActive = (userId: string) => {
    if (!currentUser || userId === currentUser.id) return;
    const target = state.users.find((u) => u.id === userId);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === userId ? { ...u, active: !u.active } : u)),
      auditLogs: appendAudit(
        prev,
        currentUser,
        target.active ? 'تعطيل حساب مستخدم' : 'تفعيل حساب مستخدم',
        'user',
        target.employeeCode,
        target.name
      ),
    }));
    if (isSupabaseConfigured) {
      runCloudMutation(dbToggleUserActive(currentUser, target));
    }
  };

  const handleChangeUserRole = (userId: string, role: UserRole) => {
    if (!currentUser || userId === currentUser.id) return;
    const target = state.users.find((u) => u.id === userId);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === userId ? { ...u, role, department: ROLE_META[role].department } : u
      ),
      auditLogs: appendAudit(
        prev,
        currentUser,
        'تغيير الدور الوظيفي',
        'user',
        target.employeeCode,
        `${target.name}: من ${ROLE_META[target.role].label} إلى ${ROLE_META[role].label}`
      ),
    }));
    if (isSupabaseConfigured) {
      runCloudMutation(dbChangeUserRole(currentUser, target, role));
    }
  };

  const handleTogglePermission = (role: UserRole, permission: PermissionKey) => {
    if (!currentUser || role === 'system_admin') return;
    const currentListBefore = state.rolePermissions[role] || [];
    const existsBefore = currentListBefore.includes(permission);
    setState((prev) => {
      const currentList = prev.rolePermissions[role] || [];
      const exists = currentList.includes(permission);
      const updatedList = exists
        ? currentList.filter((p) => p !== permission)
        : [...currentList, permission];
      return {
        ...prev,
        rolePermissions: {
          ...prev.rolePermissions,
          [role]: updatedList,
        },
        auditLogs: appendAudit(
          prev,
          currentUser,
          exists ? 'سحب صلاحية' : 'منح صلاحية',
          'permission',
          ROLE_META[role].label,
          `تعديل الصلاحية: ${permission}`
        ),
      };
    });
    if (isSupabaseConfigured) {
      runCloudMutation(dbTogglePermission(currentUser, role, permission, existsBefore));
    }
  };

  const handleGlobalScan = (decodedText: string) => {
    const parsed = parseScanCode(decodedText);
    const batchCode = (parsed.batchCode || parsed.raw).trim().toUpperCase();
    const matchedBatch = state.batches.find((b) => b.batchCode.toUpperCase() === batchCode);
    if (matchedBatch) {
      setSelectedBatchId(matchedBatch.id);
      return;
    }
    if (parsed.workOrderCode) {
      setActiveNav('work_orders');
      return;
    }
    setQuickQuery(parsed.sku || batchCode);
    setSearchOpen(true);
  };

  const selectedBatch = useMemo(
    () => state.batches.find((b) => b.id === selectedBatchId) || null,
    [state.batches, selectedBatchId]
  );

  const searchResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    const batches = state.batches
      .filter((b) => {
        if (!q) return true;
        const item = state.items.find((i) => i.id === b.itemId);
        return (
          b.batchCode.toLowerCase().includes(q) ||
          getBatchRouting(b).toLowerCase().includes(q) ||
          (item?.name.toLowerCase().includes(q) ?? false) ||
          (item?.sku.toLowerCase().includes(q) ?? false)
        );
      })
      .slice(0, 6);
    const orders = state.workOrders
      .filter((w) => !q || w.orderCode.toLowerCase().includes(q) || w.customerOrLine.toLowerCase().includes(q))
      .slice(0, 4);
    return { batches, orders };
  }, [quickQuery, state.batches, state.items, state.workOrders]);

  if (publicAuditCode) {
    return (
      <>
        <PublicAuditReportView
          accessCode={publicAuditCode}
          loading={publicAuditLoading}
          error={publicAuditError}
          report={publicAuditReport}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onRetry={() => void loadPublicAuditReport(publicAuditCode)}
          onExpired={handlePublicAuditExpired}
          onExitToApp={exitPublicAuditView}
        />
        <SystemNotices updateNotice={updateNotice} dismissNotice={dismissNotice} />
      </>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginScreen
          users={state.users}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onLogin={handleLogin}
          onSetupAdmin={handleSetupAdmin}
          cloudMode={isSupabaseConfigured}
          allowAdminSetup={cloudSetupAllowed}
          authLoading={cloudBooting}
          initialError={cloudAuthError}
          onCloudLogin={handleCloudLogin}
          onCloudSetupAdmin={handleCloudSetupAdmin}
          onOpenAuditCode={openAuditShareCode}
        />
        <SystemNotices updateNotice={updateNotice} dismissNotice={dismissNotice} />
      </>
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeNav);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F1F5F9]">
      {/* Desktop Right Sidebar (RTL) */}
      <aside className="no-print fixed inset-y-0 right-0 z-30 hidden w-64 flex-col border-l border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-16 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-0.5 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
            <img
              src="/assets/aistudio/favicon_79d004f4.png"
              alt="Tracking System Logo"
              className="h-full w-full object-contain"
            />
          </div>
          <span className="text-base font-bold tracking-tight whitespace-nowrap" dir="ltr">Tracking System</span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`flex min-h-[40px] w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-500/15 dark:text-teal-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'issues' && openIssuesCount > 0 && (
                  <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
                    {openIssuesCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active User Footer */}
        <div className="border-t border-slate-200 p-4 space-y-3 dark:border-slate-800">
          <div>
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {currentUser.name}
            </div>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              {ROLE_META[currentUser.role].label} · <span className="font-mono">{currentUser.employeeCode}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-red-950/30 dark:hover:text-red-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-h-screen flex-col lg:pr-64">
        {/* Top Bar (≤ 56px on mobile for 15% sticky cap compliance) */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 lg:h-16 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="فتح القائمة"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-white">
              <span className="hidden text-slate-400 font-normal sm:inline" dir="ltr">Tracking System / </span>
              <span>{activeNavMeta?.label || 'لوحة العمليات'}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setGlobalScannerOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F766E] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#115E59] whitespace-nowrap shrink-0"
              aria-label="مسح الملصق بالكاميرا"
              title="مسح الملصق بالكاميرا"
            >
              <ScanLine className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">مسح الكاميرا</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              aria-label="بحث سريع عن باتش أو أمر شغل"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="hidden md:inline whitespace-nowrap">بحث سريع</span>
            </button>

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label={darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Active View Content */}
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:pb-10">
          {activeStopShips.length > 0 && (
            <div
              role="alert"
              className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400 bg-red-600/10 px-4 py-3 text-xs font-semibold text-red-800 dark:border-red-700 dark:bg-red-950/60 dark:text-red-200"
            >
              <div className="flex items-center gap-2">
                <AlertOctagon className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>
                  يوجد {activeStopShips.length} قرار إيقاف شحن طارئ فعّال ({activeStopShips.map((s) => s.rootBatchCode).join('، ')})
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleOpenTraceability(activeStopShips[0].rootBatchId)}
                className="min-h-[34px] rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
              >
                عرض ومراجعة الإيقاف
              </button>
            </div>
          )}
          {syncError && (
            <div
              role="alert"
              className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
            >
              <span>{syncError}</span>
              <button
                type="button"
                onClick={() => setSyncError('')}
                className="rounded p-1 hover:bg-red-100 dark:hover:bg-red-900/40"
                aria-label="إغلاق التنبيه"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {activeNav === 'dashboard' && (
            <DashboardView
              state={state}
              currentUser={currentUser}
              onNavigate={setActiveNav}
              onOpenBatch={setSelectedBatchId}
            />
          )}
          {activeNav === 'morning_brief' && (
            <MorningBriefView
              state={state}
              currentUser={currentUser}
              onNavigate={setActiveNav}
              onOpenBatch={setSelectedBatchId}
              onOpenTraceability={handleOpenTraceability}
            />
          )}
          {activeNav === 'items' && (
            <ItemsView
              state={state}
              currentUser={currentUser}
              selectedItemId={selectedItemId}
              canViewFinance={hasPermission(currentUser, state.rolePermissions, 'view_financial_impact')}
              canEditItemName={hasPermission(currentUser, state.rolePermissions, 'edit_item_name')}
              onSelectItem={setSelectedItemId}
              onCreateItem={handleCreateItem}
              onOpenBatch={setSelectedBatchId}
              onUpdateUnitCost={handleUpdateUnitCost}
              onUpdateItemName={handleUpdateItemName}
            />
          )}
          {activeNav === 'batch_routing' && (
            <BatchRoutingView
              state={state}
              currentUser={currentUser}
              onUpdateRouting={handleUpdateRouting}
              onOpenBatch={setSelectedBatchId}
              onOpenItem={handleOpenItem}
            />
          )}
          {(activeNav === 'receiving' || activeNav === 'manufacturing' || activeNav === 'packaging') && (
            <StageFormsView
              stage={activeNav}
              state={state}
              currentUser={currentUser}
              onReceivingSubmit={handleReceivingSubmit}
              onManufacturingSubmit={handleManufacturingSubmit}
              onPackagingSubmit={handlePackagingSubmit}
              onCreateItem={handleCreateItem}
              onOpenBatch={setSelectedBatchId}
              onEditMovement={handleEditMovement}
            />
          )}
          {activeNav === 'batches' && (
            <BatchesView
              state={state}
              currentUser={currentUser}
              canGenealogy={hasPermission(currentUser, state.rolePermissions, 'manage_batch_genealogy')}
              onOpenBatch={setSelectedBatchId}
              onOpenItem={handleOpenItem}
              onMergeBatches={handleMergeBatches}
            />
          )}
          {activeNav === 'traceability' && (
            <TraceabilityAndRecallView
              state={state}
              currentUser={currentUser}
              initialBatchId={traceabilityBatchId}
              onOpenBatch={setSelectedBatchId}
              onTriggerStopShip={handleTriggerStopShip}
              onReleaseStopShip={handleReleaseStopShip}
            />
          )}
          {activeNav === 'suppliers' && (
            <SuppliersAndRecoveryView
              state={state}
              currentUser={currentUser}
              onOpenBatch={setSelectedBatchId}
            />
          )}
          {activeNav === 'audit_rooms' && (
            <AuditRoomsView
              state={state}
              currentUser={currentUser}
              onCreateAuditRoom={handleCreateAuditRoom}
              onToggleAuditRoom={handleToggleAuditRoom}
              onDeleteAuditRoom={handleDeleteAuditRoom}
              onOpenShareLink={openAuditShareCode}
            />
          )}
          {activeNav === 'work_orders' && (
            <WorkOrdersView
              state={state}
              currentUser={currentUser}
              onCreateWorkOrder={handleCreateWorkOrder}
              onOpenBatch={setSelectedBatchId}
            />
          )}
          {activeNav === 'issues' && (
            <IssuesView
              state={state}
              currentUser={currentUser}
              onCreateIssue={handleCreateIssue}
              onResolveIssue={handleResolveIssue}
              onOpenBatch={setSelectedBatchId}
            />
          )}
          {activeNav === 'admin' && (
            <AdminView
              state={state}
              currentUser={currentUser}
              onAddUser={handleAddUser}
              onToggleUserActive={handleToggleUserActive}
              onChangeUserRole={handleChangeUserRole}
              onTogglePermission={handleTogglePermission}
            />
          )}
          {(activeNav === 'reports' || activeNav === 'audit') && (
            <ReportsAndAuditView
              mode={activeNav}
              state={state}
              currentUser={currentUser}
              onEditMovement={handleEditMovement}
            />
          )}
        </main>
      </div>

      {/* Mobile Thumb Bottom Navigation Bar */}
      <nav
        aria-label="التنقل الرئيسي"
        className="no-print fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        {mobileTabItems.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveNav(item.id)}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-1 transition-colors ${
                active ? 'text-[#0F766E] dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-[11px] font-medium whitespace-nowrap">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Slide-Over Drawer Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl dark:bg-slate-900">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-0.5 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
                  <img
                    src="/assets/aistudio/favicon_79d004f4.png"
                    alt="Tracking System Logo"
                    className="h-full w-full object-contain"
                  />
                </div>
                <span className="text-base font-bold text-slate-900 dark:text-white" dir="ltr">Tracking System</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500"
                aria-label="إغلاق القائمة"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium ${
                      active
                        ? 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-500/15 dark:text-teal-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'issues' && openIssuesCount > 0 && (
                      <span className="font-mono text-xs font-semibold text-amber-600">{openIssuesCount}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="border-t border-slate-200 p-4 space-y-3 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                <span>{currentUser.name} · {ROLE_META[currentUser.role].shortLabel}</span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-medium text-red-700 dark:border-slate-700 dark:text-red-400"
              >
                <LogOut className="h-4 w-4" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Barcode / Batch Lookup Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-20 backdrop-blur-sm">
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                type="search"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="امسح الباركود أو ابحث برقم الباتش / أمر الشغل..."
                className="w-full bg-transparent text-sm text-slate-900 focus:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  setGlobalScannerOpen(true);
                }}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#0F766E] px-2.5 text-xs font-medium text-white hover:bg-[#115E59]"
                title="فتح الكاميرا"
                aria-label="فتح الكاميرا"
              >
                <ScanLine className="h-3.5 w-3.5" />
                <span>مسح</span>
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="إغلاق البحث"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {searchResults.batches.map((b) => {
                const it = state.items.find((i) => i.id === b.itemId);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setSelectedBatchId(b.id);
                      setSearchOpen(false);
                      setQuickQuery('');
                    }}
                    className="flex min-h-[48px] w-full items-center justify-between px-4 py-2.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <div>
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {b.batchCode}
                      </span>
                      <span className="mx-2 text-slate-300">·</span>
                      <RoutingTag routing={b.routing} className="text-[11px]" />
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="text-sm text-slate-700 dark:text-slate-300">{it?.name}</span>
                    </div>
                    <span className="text-xs text-slate-400">تتبع الباتش</span>
                  </button>
                );
              })}
              {searchResults.orders.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    setActiveNav('work_orders');
                    setSearchOpen(false);
                    setQuickQuery('');
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between px-4 py-2.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <div>
                    <span className="font-mono text-xs font-semibold text-[#0F766E] dark:text-teal-400">
                      {w.orderCode}
                    </span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-xs text-slate-600 dark:text-slate-300">{w.customerOrLine}</span>
                  </div>
                  <span className="text-xs text-slate-400">أمر شغل</span>
                </button>
              ))}
              {searchResults.batches.length === 0 && searchResults.orders.length === 0 && (
                <p className="p-6 text-center text-xs text-slate-500">لا توجد نتائج مطابقة.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Batch Detail & Traceability Drawer */}
      <BatchDetailDrawer
        batch={selectedBatch}
        item={state.items.find((i) => i.id === selectedBatch?.itemId)}
        movements={state.movements}
        allBatches={state.batches}
        allItems={state.items}
        canHold={hasPermission(currentUser, state.rolePermissions, 'toggle_quality_hold')}
        canRoute={hasPermission(currentUser, state.rolePermissions, 'manage_batch_routing')}
        canEditMaxLimit={hasPermission(currentUser, state.rolePermissions, 'manage_batch_max_limit')}
        canEditOperations={hasPermission(currentUser, state.rolePermissions, 'edit_operations')}
        canEditOperationDate={hasPermission(currentUser, state.rolePermissions, 'edit_operation_date')}
        canGenealogy={hasPermission(currentUser, state.rolePermissions, 'manage_batch_genealogy')}
        canAllocate={hasPermission(currentUser, state.rolePermissions, 'manage_allocations')}
        canViewFinance={hasPermission(currentUser, state.rolePermissions, 'view_financial_impact')}
        currentUser={currentUser}
        onClose={() => setSelectedBatchId(null)}
        onToggleHold={handleToggleHold}
        onUpdateRouting={handleUpdateRouting}
        onOpenItem={handleOpenItem}
        onSplitBatch={handleSplitBatch}
        onAllocateBatch={handleAllocateBatch}
        onEditMovement={handleEditMovement}
        onOpenTraceability={handleOpenTraceability}
        onSelectBatch={setSelectedBatchId}
      />

      <CameraScannerModal
        open={globalScannerOpen}
        title="مسح الباتش أو أمر الشغل بالكاميرا"
        subtitle="وجّه الكاميرا نحو ملصق الباتش لفتح سجل التتبع الكامل أو التحقق من حالته."
        onScan={handleGlobalScan}
        onClose={() => setGlobalScannerOpen(false)}
      />

      <SystemNotices updateNotice={updateNotice} dismissNotice={dismissNotice} />
    </div>
  );
}
