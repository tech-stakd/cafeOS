export type RoleCode = 'OWNER' | 'CHEF' | 'WAITER';

export type OrderStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'ASSIGNED'
  | 'DELIVERED'
  | 'CANCELLED';

export type OrderItemStatus = 'PENDING' | 'PREPARING' | 'READY';

export type PaymentMethod = 'PAY_AT_COUNTER' | 'PAY_AT_TABLE' | 'CARD_DEMO';
export type PaymentStatus = 'PENDING' | 'PAID' | 'REFUNDED';

export interface TransitionRule {
  from: OrderStatus;
  to: OrderStatus;
  allowedRoles: RoleCode[];
  label: string;
}

export const ORDER_TRANSITIONS: TransitionRule[] = [
  { from: 'NEW', to: 'ACCEPTED', allowedRoles: ['CHEF', 'OWNER'], label: 'Accept Order' },
  { from: 'NEW', to: 'CANCELLED', allowedRoles: ['OWNER', 'CHEF'], label: 'Cancel Order' },
  { from: 'ACCEPTED', to: 'PREPARING', allowedRoles: ['CHEF', 'OWNER'], label: 'Start Preparing' },
  { from: 'ACCEPTED', to: 'CANCELLED', allowedRoles: ['OWNER'], label: 'Cancel Order' },
  { from: 'PREPARING', to: 'READY', allowedRoles: ['CHEF', 'OWNER'], label: 'Mark Ready' },
  { from: 'PREPARING', to: 'CANCELLED', allowedRoles: ['OWNER'], label: 'Cancel Order' },
  { from: 'READY', to: 'ASSIGNED', allowedRoles: ['WAITER', 'OWNER'], label: 'Claim Delivery' },
  { from: 'READY', to: 'CANCELLED', allowedRoles: ['OWNER'], label: 'Cancel Order' },
  { from: 'ASSIGNED', to: 'DELIVERED', allowedRoles: ['WAITER', 'OWNER'], label: 'Mark Delivered' },
  { from: 'ASSIGNED', to: 'READY', allowedRoles: ['WAITER', 'OWNER'], label: 'Release Claim' },
];

export function isValidOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
  role: RoleCode
): boolean {
  return ORDER_TRANSITIONS.some(
    (rule) => rule.from === from && rule.to === to && rule.allowedRoles.includes(role)
  );
}

export interface TenantSummary {
  id: string;
  slug: string;
  name: string;
  city: string;
  primaryColor: string;
  secondaryColor: string;
  tagline: string;
  logoUrl: string;
  coverUrl: string;
}

export interface CafeBranding {
  tenantId: string;
  appName: string;
  tagline: string;
  logoUrl: string;
  coverUrl: string;
  primaryColor: string;
  secondaryColor: string;
}

export interface CafeSettings {
  tenantId: string;
  currency: string;
  taxRateBps: number;
  serviceFeeBps: number;
  openingHours: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  mapsUrl: string;
  instagramUrl: string;
  facebookUrl: string;
}

export interface GalleryImage {
  id: string;
  tenantId: string;
  imageUrl: string;
  caption: string;
  sortOrder: number;
}

export interface CafeTable {
  id: string;
  tenantId: string;
  tableNumber: string;
  qrCodeToken: string;
  seats: number;
  zone: string;
  isActive: boolean;
}

export interface MenuCategory {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
}

export interface MenuItemVariant {
  id: string;
  tenantId: string;
  menuItemId: string;
  groupName: string;
  name: string;
  priceDeltaCents: number;
  isDefault: boolean;
}

export interface MenuItemAddon {
  id: string;
  tenantId: string;
  menuItemId: string;
  name: string;
  priceCents: number;
  isAvailable: boolean;
}

export interface MenuItem {
  id: string;
  tenantId: string;
  categoryId: string;
  name: string;
  description: string;
  basePriceCents: number;
  imageUrl: string;
  isAvailable: boolean;
  isSoldOut: boolean;
  isArchived: boolean;
  sortOrder: number;
  unitCogsCents?: number;
  variants: MenuItemVariant[];
  addons: MenuItemAddon[];
}

export interface CafeBootstrap {
  tenant: {
    id: string;
    slug: string;
    name: string;
    status: string;
  };
  branding: CafeBranding;
  settings: CafeSettings;
  gallery: GalleryImage[];
  tables: CafeTable[];
  categories: MenuCategory[];
  items: MenuItem[];
}

export interface OrderItemCustomization {
  id: string;
  type: 'VARIANT' | 'ADDON';
  label: string;
  priceDeltaCents: number;
}

export interface OrderItem {
  id: string;
  orderId: string;
  menuItemId: string;
  itemNameSnapshot: string;
  quantity: number;
  unitPriceCents: number;
  itemStatus: OrderItemStatus;
  notes: string;
  customizations: OrderItemCustomization[];
}

export interface OrderStatusHistory {
  id: string;
  orderId: string;
  previousStatus: OrderStatus | null;
  newStatus: OrderStatus;
  changedByEmployeeId: string | null;
  changedByName: string;
  changedAt: string;
}

export interface Order {
  id: string;
  tenantId: string;
  orderNumber: string;
  tableId: string;
  tableNumber: string;
  guestName: string;
  guestPhone: string;
  status: OrderStatus;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  feeCents: number;
  totalCents: number;
  specialInstructions: string;
  assignedWaiterId: string | null;
  assignedWaiterName: string | null;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  history: OrderStatusHistory[];
}

export interface NotificationItem {
  id: string;
  tenantId: string;
  targetRole: string;
  targetOrderId: string | null;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface EmployeeProfile {
  id: string;
  tenantId: string;
  userId: string;
  email: string;
  role: RoleCode;
  fullName: string;
  isActive: boolean;
  createdAt: string;
}

export interface EmployeeActivityLog {
  id: string;
  tenantId: string;
  employeeId: string;
  employeeName: string;
  action: string;
  entityType: string;
  entityId: string;
  metadataJson: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  tenantId: string;
  category: string;
  description: string;
  amountCents: number;
  expenseDate: string;
  createdAt: string;
}

export interface AnalyticsResponse {
  range: string;
  from: string;
  to: string;
  overview: {
    revenueTodayCents: number;
    revenueWeekCents: number;
    revenueMonthCents: number;
    ordersToday: number;
    completedOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    averageOrderValueCents: number;
    totalCustomers: number;
  };
  profit: {
    grossRevenueCents: number;
    discountsAndRefundsCents: number;
    netSalesCents: number;
    taxCollectedCents: number;
    cogsCents: number;
    estimatedGrossProfitCents: number;
    operatingExpensesCents: number;
    estimatedNetOperatingProfitCents: number;
  };
  revenueSeries: Array<{
    label: string;
    revenueCents: number;
    previousRevenueCents: number;
    orders: number;
  }>;
  ordersByHour: Array<{
    hour: string;
    orders: number;
    revenueCents: number;
  }>;
  categorySales: Array<{
    categoryName: string;
    revenueCents: number;
    quantitySold: number;
  }>;
  menuPerformance: Array<{
    menuItemId: string;
    name: string;
    categoryName: string;
    qtyToday: number;
    qtyWeek: number;
    qtyMonth: number;
    qtyRange: number;
    totalSalesCents: number;
    avgSellingPriceCents: number;
    unitCogsCents: number;
    grossProfitCents: number;
  }>;
}

export interface StaffSession {
  token: string;
  employeeId: string;
  tenantId: string;
  tenantSlug: string;
  email: string;
  fullName: string;
  role: RoleCode;
}
