import { useEffect, useRef } from 'react';
import type {
  AnalyticsResponse,
  CafeBootstrap,
  CafeTable,
  EmployeeActivityLog,
  EmployeeProfile,
  Expense,
  MenuCategory,
  MenuItem,
  NotificationItem,
  Order,
  OrderItemStatus,
  OrderStatus,
  PaymentMethod,
  RoleCode,
  StaffSession,
  TenantSummary,
} from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, options?: RequestInit, token?: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  listTenants: () => request<TenantSummary[]>('/api/tenants'),

  onboardTenant: (body: {
    cafeName: string;
    city: string;
    ownerName: string;
    ownerEmail: string;
    ownerPassword: string;
    primaryColor?: string;
    secondaryColor?: string;
    tagline?: string;
  }) => request<{ slug: string; name: string }>('/api/tenants/onboard', { method: 'POST', body: JSON.stringify(body) }),

  getCafeBootstrap: (slug: string) => request<CafeBootstrap>(`/api/cafes/${slug}/bootstrap`),

  validateTable: (slug: string, body: { tableNumber?: string; qrToken?: string }) =>
    request<CafeTable>(`/api/cafes/${slug}/tables/validate`, { method: 'POST', body: JSON.stringify(body) }),

  createOrder: (
    slug: string,
    body: {
      idempotencyKey: string;
      tableNumber?: string;
      qrToken?: string;
      guestName: string;
      guestPhone?: string;
      specialInstructions?: string;
      paymentMethod?: PaymentMethod;
      items: Array<{
        menuItemId: string;
        quantity: number;
        variantIds?: string[];
        addonIds?: string[];
        notes?: string;
      }>;
    }
  ) => request<Order>(`/api/cafes/${slug}/orders`, { method: 'POST', body: JSON.stringify(body) }),

  getOrderByNumber: (slug: string, orderNumber: string) =>
    request<Order>(`/api/cafes/${slug}/orders/${encodeURIComponent(orderNumber)}`),

  lookupOrders: (slug: string, params: { numbers?: string[]; phone?: string }) => {
    const qs = new URLSearchParams();
    if (params.numbers && params.numbers.length > 0) qs.set('numbers', params.numbers.join(','));
    if (params.phone) qs.set('phone', params.phone);
    return request<Order[]>(`/api/cafes/${slug}/orders/lookup?${qs.toString()}`);
  },

  loginStaff: (body: { tenantSlug: string; email: string; password: string }) =>
    request<StaffSession>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),

  getStaffOrders: (slug: string, token: string, filters?: { status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (filters?.status) qs.set('status', filters.status);
    if (filters?.search) qs.set('search', filters.search);
    return request<Order[]>(`/api/staff/${slug}/orders?${qs.toString()}`, undefined, token);
  },

  transitionOrderStatus: (slug: string, orderId: string, status: OrderStatus, token: string) =>
    request<Order>(
      `/api/staff/${slug}/orders/${orderId}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      token
    ),

  updateOrderItemStatus: (slug: string, orderId: string, itemId: string, itemStatus: OrderItemStatus, token: string) =>
    request<Order>(
      `/api/staff/${slug}/orders/${orderId}/items/${itemId}/status`,
      { method: 'PATCH', body: JSON.stringify({ itemStatus }) },
      token
    ),

  getStaffNotifications: (slug: string, token: string) =>
    request<NotificationItem[]>(`/api/staff/${slug}/notifications`, undefined, token),

  markNotificationsRead: (slug: string, token: string) =>
    request<{ ok: boolean }>(`/api/staff/${slug}/notifications/read`, { method: 'PATCH' }, token),

  getAdminAnalytics: (slug: string, token: string, range: string, customFrom?: string, customTo?: string) => {
    const qs = new URLSearchParams({ range });
    if (customFrom) qs.set('from', customFrom);
    if (customTo) qs.set('to', customTo);
    return request<AnalyticsResponse>(`/api/admin/${slug}/analytics?${qs.toString()}`, undefined, token);
  },

  getAdminMenu: (slug: string, token: string) =>
    request<{ categories: MenuCategory[]; items: MenuItem[] }>(`/api/admin/${slug}/menu`, undefined, token),

  createCategory: (slug: string, token: string, body: { name: string; description?: string }) =>
    request<{ id: string }>(`/api/admin/${slug}/categories`, { method: 'POST', body: JSON.stringify(body) }, token),

  updateCategory: (slug: string, token: string, id: string, body: Partial<MenuCategory>) =>
    request<{ ok: boolean }>(`/api/admin/${slug}/categories/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  createMenuItem: (
    slug: string,
    token: string,
    body: {
      categoryId: string;
      name: string;
      description: string;
      basePriceCents: number;
      unitCogsCents: number;
      imageUrl?: string;
    }
  ) => request<{ id: string }>(`/api/admin/${slug}/items`, { method: 'POST', body: JSON.stringify(body) }, token),

  updateMenuItem: (slug: string, token: string, id: string, body: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/admin/${slug}/items/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  getExpenses: (slug: string, token: string) =>
    request<Expense[]>(`/api/admin/${slug}/expenses`, undefined, token),

  createExpense: (
    slug: string,
    token: string,
    body: { category: string; description: string; amountCents: number; expenseDate: string }
  ) => request<{ id: string }>(`/api/admin/${slug}/expenses`, { method: 'POST', body: JSON.stringify(body) }, token),

  deleteExpense: (slug: string, token: string, id: string) =>
    request<{ ok: boolean }>(`/api/admin/${slug}/expenses/${id}`, { method: 'DELETE' }, token),

  updateCafeConfig: (slug: string, token: string, body: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/admin/${slug}/cafe`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  createTable: (slug: string, token: string, body: { tableNumber: string; seats: number; zone: string }) =>
    request<{ id: string; tableNumber: string; qrCodeToken: string }>(
      `/api/admin/${slug}/tables`,
      { method: 'POST', body: JSON.stringify(body) },
      token
    ),

  updateTable: (slug: string, token: string, id: string, body: { seats?: number; zone?: string; isActive?: boolean }) =>
    request<{ ok: boolean }>(`/api/admin/${slug}/tables/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),

  getEmployees: (slug: string, token: string) =>
    request<{ employees: EmployeeProfile[]; activityLogs: EmployeeActivityLog[] }>(
      `/api/admin/${slug}/employees`,
      undefined,
      token
    ),

  createEmployee: (
    slug: string,
    token: string,
    body: { fullName: string; email: string; password: string; role: RoleCode }
  ) => request<{ id: string }>(`/api/admin/${slug}/employees`, { method: 'POST', body: JSON.stringify(body) }, token),

  updateEmployee: (
    slug: string,
    token: string,
    id: string,
    body: { isActive?: boolean; role?: RoleCode; newPassword?: string }
  ) => request<{ ok: boolean }>(`/api/admin/${slug}/employees/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, token),
};

export interface WsEvent {
  type: string;
  payload?: unknown;
}

export function useTenantSocket(
  tenantSlug: string | undefined,
  role: string,
  onEvent: (ev: WsEvent) => void
) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!tenantSlug) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?tenantSlug=${encodeURIComponent(tenantSlug)}&role=${encodeURIComponent(role)}`;
      ws = new WebSocket(url);

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data) as WsEvent;
          onEventRef.current(parsed);
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!closed) {
          retryTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws && ws.readyState === WebSocket.OPEN) ws.close();
    };
  }, [tenantSlug, role]);
}
