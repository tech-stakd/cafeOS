import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bell, Check, ChefHat, Clock, Utensils } from 'lucide-react';
import type {
  CafeBootstrap,
  NotificationItem,
  Order,
  OrderItemStatus,
  OrderStatus,
  StaffSession,
} from '../../shared/types.ts';
import { api, ApiError, useTenantSocket } from '../../lib/api.ts';
import { formatElapsedMinutes, formatTime, ORDER_STATUS_META } from '../../lib/format.ts';

interface KitchenDashboardProps {
  cafe: CafeBootstrap;
  session: StaffSession;
}

export function KitchenDashboard({ cafe, session }: KitchenDashboardProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'active' | 'completed'>('active');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, setTick] = useState(0);

  // Refresh elapsed timers every 30s
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const loadKitchenData = useCallback(async () => {
    try {
      const [ordList, notifList] = await Promise.all([
        api.getStaffOrders(cafe.tenant.slug, session.token),
        api.getStaffNotifications(cafe.tenant.slug, session.token),
      ]);
      setOrders(ordList);
      setNotifications(notifList);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Unable to load kitchen queue');
    } finally {
      setLoading(false);
    }
  }, [cafe.tenant.slug, session.token]);

  useEffect(() => {
    loadKitchenData();
  }, [loadKitchenData]);

  useTenantSocket(cafe.tenant.slug, 'CHEF', (ev) => {
    if (ev.type === 'order:created' && ev.payload) {
      const created = ev.payload as Order;
      setOrders((prev) => (prev.some((o) => o.id === created.id) ? prev : [created, ...prev]));
      api.getStaffNotifications(cafe.tenant.slug, session.token).then(setNotifications).catch(() => {});
    } else if (ev.type === 'order:updated' && ev.payload) {
      const updated = ev.payload as Order;
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updated.id);
        return exists ? prev.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...prev];
      });
    }
  });

  const handleTransition = async (orderId: string, nextStatus: OrderStatus) => {
    setActionError(null);
    setBusyId(orderId);
    try {
      const updated = await api.transitionOrderStatus(cafe.tenant.slug, orderId, nextStatus, session.token);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Status update failed');
      await loadKitchenData();
    } finally {
      setBusyId(null);
    }
  };

  const handleItemStatus = async (orderId: string, itemId: string, itemStatus: OrderItemStatus) => {
    setActionError(null);
    setBusyId(itemId);
    try {
      const updated = await api.updateOrderItemStatus(cafe.tenant.slug, orderId, itemId, itemStatus, session.token);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Item update failed');
    } finally {
      setBusyId(null);
    }
  };

  const newOrders = orders.filter((o) => o.status === 'NEW' || o.status === 'ACCEPTED');
  const preparingOrders = orders.filter((o) => o.status === 'PREPARING');
  const readyOrders = orders.filter((o) => o.status === 'READY');
  const completedOrders = orders.filter(
    (o) => o.status === 'ASSIGNED' || o.status === 'DELIVERED' || o.status === 'CANCELLED'
  );
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const renderTicketCard = (order: Order) => {
    const elapsed = formatElapsedMinutes(order.createdAt);
    const meta = ORDER_STATUS_META[order.status];
    const isOverdueActive = elapsed.isOverdue && (order.status === 'NEW' || order.status === 'ACCEPTED' || order.status === 'PREPARING');

    return (
      <article
        key={order.id}
        className={`bg-white rounded-2xl border p-5 space-y-4 ${
          isOverdueActive ? 'border-red-400 ring-1 ring-red-200' : 'border-stone-200'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-base font-bold text-stone-900">
                {order.orderNumber}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-sm text-stone-900">Table {order.tableNumber}</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-stone-500 mt-1">
              <Clock className="w-3.5 h-3.5" />
              <span className="font-mono-tabular">{formatTime(order.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span className={isOverdueActive ? 'font-semibold text-red-700' : 'text-stone-600'}>
                {elapsed.label}
              </span>
              {isOverdueActive && (
                <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Overdue
                </span>
              )}
            </div>
          </div>

          <span className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${meta.bgColor} ${meta.textColor} ${meta.borderColor}`}>
            {meta.label}
          </span>
        </div>

        {order.specialInstructions && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
            Kitchen Note: {order.specialInstructions}
          </div>
        )}

        <div className="space-y-2.5">
          {order.items.map((item) => (
            <div
              key={item.id}
              className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div>
                <div className="text-sm font-semibold text-stone-900">
                  <span className="font-mono-tabular mr-1.5">{item.quantity}x</span>
                  {item.itemNameSnapshot}
                </div>
                {item.customizations.length > 0 && (
                  <div className="text-xs text-stone-600 mt-0.5">
                    {item.customizations.map((c) => c.label).join(' · ')}
                  </div>
                )}
                {item.notes && <div className="text-xs text-amber-800 mt-0.5">Item note: {item.notes}</div>}
              </div>

              {(order.status === 'ACCEPTED' || order.status === 'PREPARING') && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === item.id || item.itemStatus === 'PREPARING'}
                    onClick={() => handleItemStatus(order.id, item.id, 'PREPARING')}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                      item.itemStatus === 'PREPARING'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    Prep
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id || item.itemStatus === 'READY'}
                    onClick={() => handleItemStatus(order.id, item.id, 'READY')}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                      item.itemStatus === 'READY'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                    }`}
                  >
                    Ready
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="pt-2 flex flex-wrap gap-2">
          {order.status === 'NEW' && (
            <button
              type="button"
              disabled={busyId === order.id}
              onClick={() => handleTransition(order.id, 'ACCEPTED')}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 disabled:opacity-50"
            >
              Accept Order
            </button>
          )}
          {order.status === 'ACCEPTED' && (
            <button
              type="button"
              disabled={busyId === order.id}
              onClick={() => handleTransition(order.id, 'PREPARING')}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
            >
              Start Preparation
            </button>
          )}
          {order.status === 'PREPARING' && (
            <button
              type="button"
              disabled={busyId === order.id}
              onClick={() => handleTransition(order.id, 'READY')}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>Mark Complete Order Ready</span>
            </button>
          )}
          {order.status === 'READY' && (
            <div className="w-full py-2.5 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 text-center">
              Waiting for waiter pickup at pass
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Kitchen Header */}
      <div className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-stone-900 text-white flex items-center justify-center">
            <ChefHat className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold text-stone-900">
              Kitchen Display · {cafe.branding.appName}
            </h1>
            <p className="text-xs text-stone-500">
              Signed in as {session.fullName} ({session.role}) · Live WebSocket Queue
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              api.markNotificationsRead(cafe.tenant.slug, session.token).then(() => {
                setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
              });
            }}
            className="px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-50 flex items-center gap-2"
          >
            <Bell className="w-4 h-4" />
            <span>Alerts ({unreadCount})</span>
          </button>

          <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('active')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === 'active' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              Active Queue ({newOrders.length + preparingOrders.length + readyOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('completed')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === 'completed' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
              }`}
            >
              Completed ({completedOrders.length})
            </button>
          </div>
        </div>
      </div>

      {actionError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-64 bg-white border border-stone-200 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : viewMode === 'active' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Column 1: New & Accepted */}
          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold text-stone-900">New Orders</h2>
              <span className="font-mono-tabular text-xs font-semibold text-amber-800">
                {newOrders.length}
              </span>
            </div>
            {newOrders.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-xs text-stone-500">
                No incoming orders right now.
              </div>
            ) : (
              newOrders.map(renderTicketCard)
            )}
          </section>

          {/* Column 2: Preparing */}
          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold text-stone-900">Preparing</h2>
              <span className="font-mono-tabular text-xs font-semibold text-indigo-800">
                {preparingOrders.length}
              </span>
            </div>
            {preparingOrders.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-xs text-stone-500">
                No orders currently in preparation.
              </div>
            ) : (
              preparingOrders.map(renderTicketCard)
            )}
          </section>

          {/* Column 3: Ready for Pickup */}
          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-semibold text-stone-900">Ready for Pickup</h2>
              <span className="font-mono-tabular text-xs font-semibold text-emerald-800">
                {readyOrders.length}
              </span>
            </div>
            {readyOrders.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-xs text-stone-500">
                No completed orders waiting at the pass.
              </div>
            ) : (
              readyOrders.map(renderTicketCard)
            )}
          </section>
        </div>
      ) : (
        <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          {completedOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-stone-500">
              <Utensils className="w-8 h-8 mx-auto mb-2 text-stone-300" />
              No completed kitchen orders yet.
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {completedOrders.map((ord) => (
                <div key={ord.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-sm">
                  <div>
                    <span className="font-mono-tabular font-semibold text-stone-900">{ord.orderNumber}</span>
                    <span className="text-stone-400 mx-2">·</span>
                    <span className="text-stone-700">Table {ord.tableNumber}</span>
                    <span className="text-stone-400 mx-2">·</span>
                    <span className="text-xs text-stone-500">
                      {ord.items.map((i) => `${i.quantity}x ${i.itemNameSnapshot}`).join(', ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-mono-tabular text-stone-500">{formatTime(ord.updatedAt)}</span>
                    <span className="font-semibold text-stone-800">{ORDER_STATUS_META[ord.status]?.label}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
