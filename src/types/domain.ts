export type UserRole =
  | 'receiving_engineer'
  | 'manufacturing_engineer'
  | 'packaging_engineer'
  | 'general_supervisor'
  | 'viewer'
  | 'system_admin';

export type PermissionKey =
  | 'view_dashboard'
  | 'create_item'
  | 'create_receiving'
  | 'create_manufacturing'
  | 'create_packaging'
  | 'manage_batch_routing'
  | 'manage_batch_max_limit'
  | 'manage_batch_genealogy'
  | 'manage_allocations'
  | 'manage_work_orders'
  | 'toggle_quality_hold'
  | 'trigger_stop_ship'
  | 'resolve_issues'
  | 'view_reports'
  | 'view_financial_impact'
  | 'export_data'
  | 'manage_audit_rooms'
  | 'manage_users'
  | 'manage_permissions'
  | 'view_audit_log'
  | 'edit_item_name'
  | 'edit_operations'
  | 'edit_operation_date';

export interface RoleMetadata {
  key: UserRole;
  label: string;
  shortLabel: string;
  description: string;
  department: string;
}

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  category: 'العمليات' | 'الرقابة والجودة' | 'الإدارة والتقارير';
  description: string;
}

export interface AppUser {
  id: string;
  name: string;
  email: string;
  employeeCode: string;
  role: UserRole;
  active: boolean;
  department: string;
  passwordHash: string; // Stored only in local demo mode; Supabase handles real auth
  lastLoginAt: string;
  createdAt: string;
}

export interface ItemCatalog {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: 'كجم' | 'لتر' | 'وحدة' | 'كرتونة';
  shelfLifeDays: number;
  minAlertQty: number;
  unitCost?: number;
  createdAt: string;
}

export type BatchStatus =
  | 'received'       // تم الاستلام بانتظار التصنيع
  | 'manufacturing'  // قيد التصنيع أو مصنع متاح للتعبئة
  | 'packaging'      // قيد التعبئة الجزئية
  | 'completed'      // مكتمل الصرف
  | 'on_hold';       // موقوف للجودة من قبل المشرف أو المدير

export interface PesticideEntry {
  name: string;
  concentration: number; // mg/kg (ppm)
}

export interface BatchRecord {
  id: string;
  batchCode: string;
  itemId: string;
  supplier: string;
  warehouseLocation: string;
  receivedQty: number;
  manufacturedQty: number;
  packagedQty: number;
  remainingQty: number; // Calculated from manufacturedQty - packagedQty (or receivedQty before mfg)
  maxCapacityQty?: number;
  brix?: number;
  pesticidesTested?: boolean;
  pesticides?: PesticideEntry[];
  status: BatchStatus;
  holdReason?: string;
  routing?: string;
  routingNote?: string;
  routingUpdatedAt?: string;
  routingUpdatedByName?: string;
  parentBatchIds?: string[];
  sourceType?: 'received' | 'split' | 'merged';
  allocatedQty?: number;
  allocationOrderCode?: string;
  stopShipActive?: boolean;
  stopShipReason?: string;
  stopShipAt?: string;
  stopShipByName?: string;
  docVersion?: number;
  expiryDate: string;
  productionDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface StopShipOrder {
  id: string;
  rootBatchId: string;
  rootBatchCode: string;
  affectedBatchIds: string[];
  affectedBatchCodes: string[];
  reason: string;
  valueAtRisk: number;
  triggeredByName: string;
  triggeredAt: string;
  status: 'active' | 'resolved';
  resolvedAt?: string;
  resolvedByName?: string;
  resolutionNote?: string;
}

export interface AuditRoomRecord {
  id: string;
  title: string;
  inspectorName: string;
  accessCode: string;
  routingFilter?: string;
  batchCodes: string[];
  expiresAt: string;
  active: boolean;
  createdByName: string;
  createdAt: string;
}

export interface PublicAuditBatch {
  id: string;
  batchCode: string;
  itemId: string;
  warehouseLocation: string;
  receivedQty: number;
  manufacturedQty: number;
  packagedQty: number;
  remainingQty: number;
  maxCapacityQty?: number;
  brix?: number;
  pesticidesTested?: boolean;
  pesticides?: PesticideEntry[];
  status: BatchStatus;
  routing: string;
  docVersion?: number;
  productionDate: string;
  expiryDate: string;
  itemName: string;
  itemSku?: string;
  itemUnit: string;
}

export interface PublicAuditMovement {
  id: string;
  batchId: string;
  batchCode: string;
  itemId: string;
  stage: MovementType;
  quantity: number;
  unit: string;
  itemNature?: string;
  grade?: string;
  location?: string;
  workOrderCode?: string;
  lineName?: string;
  shift?: 'صباحية' | 'مسائية' | 'ليلية';
  performedByName: string;
  createdAt: string;
}

export interface PublicAuditReportData {
  valid: boolean;
  reason?: string;
  room?: AuditRoomRecord;
  batches: PublicAuditBatch[];
  movements: PublicAuditMovement[];
}

export type MovementType = 'receiving' | 'manufacturing' | 'packaging';

export interface StageMovement {
  id: string;
  batchId: string;
  batchCode: string;
  itemId: string;
  stage: MovementType;
  quantity: number;
  unit: string;
  itemNature?: string;
  grade?: string;
  location?: string;
  workOrderCode?: string;
  lineName?: string;
  shift?: 'صباحية' | 'مسائية' | 'ليلية';
  referenceNo?: string;
  varianceQty?: number;
  notes?: string;
  performedById: string;
  performedByName: string;
  performedByRole: UserRole;
  createdAt: string;
}

export type WorkOrderStatus = 'open' | 'in_progress' | 'completed' | 'paused';

export interface WorkOrder {
  id: string;
  orderCode: string;
  itemId: string;
  targetQty: number;
  fulfilledQty: number;
  customerOrLine: string;
  dueDate: string;
  status: WorkOrderStatus;
  createdAt: string;
}

export type IssueSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IssueStatus = 'open' | 'in_review' | 'resolved';

export interface WorkflowIssue {
  id: string;
  batchId?: string;
  batchCode?: string;
  workOrderCode?: string;
  title: string;
  description: string;
  severity: IssueSeverity;
  status: IssueStatus;
  reportedByName: string;
  reportedByRole: UserRole;
  resolvedByName?: string;
  resolutionNote?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: 'batch' | 'movement' | 'work_order' | 'user' | 'permission' | 'issue' | 'item';
  entityRef: string;
  details: string;
  createdAt: string;
}

export interface AppDatabaseState {
  version: number;
  items: ItemCatalog[];
  batches: BatchRecord[];
  movements: StageMovement[];
  workOrders: WorkOrder[];
  issues: WorkflowIssue[];
  auditLogs: AuditLogEntry[];
  users: AppUser[];
  rolePermissions: Record<UserRole, PermissionKey[]>;
  stopShipOrders?: StopShipOrder[];
  auditRooms?: AuditRoomRecord[];
}

export type NavSection =
  | 'dashboard'
  | 'morning_brief'
  | 'items'
  | 'receiving'
  | 'manufacturing'
  | 'packaging'
  | 'batch_routing'
  | 'batches'
  | 'traceability'
  | 'suppliers'
  | 'work_orders'
  | 'issues'
  | 'reports'
  | 'audit_rooms'
  | 'admin'
  | 'audit';
