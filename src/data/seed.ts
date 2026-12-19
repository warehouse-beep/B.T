import type {
  AppDatabaseState,
  PermissionKey,
  PermissionMeta,
  RoleMetadata,
  UserRole,
} from '../types/domain';

export const ROLE_META: Record<UserRole, RoleMetadata> = {
  receiving_engineer: {
    key: 'receiving_engineer',
    label: 'مهندس الاستلام',
    shortLabel: 'الاستلام',
    description: 'تسجيل كميات الباتشات المستلمة من الموردين وربطها بالأصناف والمواقع.',
    department: 'مخازن الخامات والاستلام',
  },
  manufacturing_engineer: {
    key: 'manufacturing_engineer',
    label: 'مهندس التصنيع',
    shortLabel: 'التصنيع',
    description: 'تسجيل الكميات المصنعة لكل باتش ومتابعة نسب الإنتاج والفاقد.',
    department: 'خطوط الإنتاج والتصنيع',
  },
  packaging_engineer: {
    key: 'packaging_engineer',
    label: 'مهندس التعبئة',
    shortLabel: 'التعبئة',
    description: 'صرف الكميات من الباتشات المصنعة وربطها مباشرة بأوامر الشغل.',
    department: 'خطوط التعبئة والتغليف',
  },
  general_supervisor: {
    key: 'general_supervisor',
    label: 'المشرف العام',
    shortLabel: 'المشرف العام',
    description: 'متابعة شاملة لسير العمل، إيقاف أو تحرير الباتشات، وحل المشاكل التشغيلية.',
    department: 'إدارة العمليات والجودة',
  },
  viewer: {
    key: 'viewer',
    label: 'المشاهد',
    shortLabel: 'مشاهد',
    description: 'صلاحية اطلاع فقط على اللوحة والأصناف والباتشات والتقارير دون إمكانية الإضافة أو التعديل.',
    department: 'المتابعة والاطلاع',
  },
  system_admin: {
    key: 'system_admin',
    label: 'مدير النظام',
    shortLabel: 'مدير النظام',
    description: 'صلاحيات كاملة لإدارة الحسابات ومصفوفة الصلاحيات والتقارير وسجل التدقيق.',
    department: 'الإدارة العليا وتقنية المعلومات',
  },
};

export const ROLE_ORDER: UserRole[] = [
  'receiving_engineer',
  'manufacturing_engineer',
  'packaging_engineer',
  'general_supervisor',
  'viewer',
  'system_admin',
];

export const PERMISSION_CATALOG: PermissionMeta[] = [
  {
    key: 'view_dashboard',
    label: 'عرض لوحة العمليات',
    category: 'العمليات',
    description: 'الاطلاع على مؤشرات الإنتاج وحالة الباتشات.',
  },
  {
    key: 'create_item',
    label: 'إضافة أصناف جديدة',
    category: 'العمليات',
    description: 'تعريف رموز الأصناف ووحدات القياس وحدود التنبيه.',
  },
  {
    key: 'create_receiving',
    label: 'تسجيل استلام باتش',
    category: 'العمليات',
    description: 'إدخال كميات الباتشات المستلمة من الموردين.',
  },
  {
    key: 'create_manufacturing',
    label: 'تسجيل كمية مصنعة',
    category: 'العمليات',
    description: 'إضافة الكميات المنتجة فعلياً لكل باتش وصنف.',
  },
  {
    key: 'create_packaging',
    label: 'تسجيل صرف وتعبئة',
    category: 'العمليات',
    description: 'صرف كمية من الباتش وربطها بأمر الشغل.',
  },
  {
    key: 'manage_batch_routing',
    label: 'توجيه الباتشات وتعديل وجهتها',
    category: 'العمليات',
    description: 'تعيين أو تعديل توجيه الباتشات (مثل التصدير أو أي توجيه مخصص).',
  },
  {
    key: 'manage_batch_genealogy',
    label: 'تقسيم ودمج الباتشات',
    category: 'العمليات',
    description: 'تقسيم باتش إلى أجزاء بتوجيهات مختلفة أو دمج باتشات متوافقة مع حفظ الأصل.',
  },
  {
    key: 'manage_allocations',
    label: 'حجز الأرصدة للطلبيات',
    category: 'العمليات',
    description: 'حجز كمية من الباتش لصالح أمر شغل محدد وفصل الرصيد الحر عن المحجوز.',
  },
  {
    key: 'manage_work_orders',
    label: 'إدارة أوامر الشغل',
    category: 'العمليات',
    description: 'إنشاء وتحديث حالة أوامر الشغل المستهدفة.',
  },
  {
    key: 'toggle_quality_hold',
    label: 'إيقاف / تحرير باتش للجودة',
    category: 'الرقابة والجودة',
    description: 'منع صرف أي باتش عند وجود ملاحظة جودة أو تحريره بعد الفحص.',
  },
  {
    key: 'trigger_stop_ship',
    label: 'إيقاف الشحن الفوري للطوارئ',
    category: 'الرقابة والجودة',
    description: 'تجميد الباتش الأصلي وكافة الأجزاء المقسّمة والمدمجة المرتبطة به فوراً.',
  },
  {
    key: 'resolve_issues',
    label: 'إدارة وحل البلاغات والمشاكل',
    category: 'الرقابة والجودة',
    description: 'معالجة فروق الكميات وتنبيهات الصلاحية وتوثيق الإجراء التصحيحي.',
  },
  {
    key: 'view_reports',
    label: 'عرض التقارير والتحليلات',
    category: 'الإدارة والتقارير',
    description: 'الوصول إلى تقارير الكفاءة والفاقد وأرصدة الباتشات.',
  },
  {
    key: 'view_financial_impact',
    label: 'عرض القيمة المالية والمخاطر',
    category: 'الإدارة والتقارير',
    description: 'إدخال تكلفة الوحدة والاطلاع على قيمة المخزون المعلّق أو المعرّض للخطر.',
  },
  {
    key: 'export_data',
    label: 'تصدير التقارير',
    category: 'الإدارة والتقارير',
    description: 'تنزيل جداول الباتشات وسجل الحركات والتدقيق.',
  },
  {
    key: 'manage_audit_rooms',
    label: 'إدارة غرف المراجعة للمفتشين',
    category: 'الإدارة والتقارير',
    description: 'إنشاء وإيقاف نطاقات عرض مؤقتة ومحددة للمفتشين الخارجيين.',
  },
  {
    key: 'manage_users',
    label: 'إدارة الحسابات والمستخدمين',
    category: 'الإدارة والتقارير',
    description: 'إضافة مستخدمين جدد أو تعديل أدوارهم أو تعطيل الحسابات.',
  },
  {
    key: 'manage_permissions',
    label: 'تعديل مصفوفة الصلاحيات',
    category: 'الإدارة والتقارير',
    description: 'التحكم الدقيق في الصلاحيات الممنوحة لكل دور وظيفي.',
  },
  {
    key: 'view_audit_log',
    label: 'عرض سجل التدقيق الأمني',
    category: 'الإدارة والتقارير',
    description: 'مراجعة سجل العمليات غير القابل للتعديل.',
  },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  receiving_engineer: ['view_dashboard', 'create_receiving', 'create_item'],
  manufacturing_engineer: ['view_dashboard', 'create_manufacturing'],
  packaging_engineer: ['view_dashboard', 'create_packaging'],
  general_supervisor: [
    'view_dashboard',
    'create_receiving',
    'create_manufacturing',
    'create_packaging',
    'manage_batch_routing',
    'manage_batch_genealogy',
    'manage_allocations',
    'manage_work_orders',
    'toggle_quality_hold',
    'trigger_stop_ship',
    'resolve_issues',
    'view_reports',
    'view_financial_impact',
    'export_data',
    'manage_audit_rooms',
    'view_audit_log',
  ],
  viewer: ['view_dashboard', 'view_reports'],
  system_admin: PERMISSION_CATALOG.map((p) => p.key),
};

export const INITIAL_SEED_DATA: AppDatabaseState = {
  version: 2,
  rolePermissions: DEFAULT_ROLE_PERMISSIONS,
  users: [],
  items: [],
  batches: [],
  workOrders: [],
  movements: [],
  issues: [],
  auditLogs: [],
  stopShipOrders: [],
  auditRooms: [],
};
