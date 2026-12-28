import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Clock, HandHelping, MapPin } from 'lucide-react';
import type { CafeBootstrap, NotificationItem, Order, OrderStatus, StaffSession } from '../../shared/types.ts';
import { api, ApiError, useTenantSocket } from '../../lib/api.ts';
import { formatElapsedMinutes, formatTime, ORDER_STATUS_META } from '../../lib/format.ts';

interface WaiterDashboardProps {
  cafe: CafeBootstrap;
  session: StaffSession;
}

export function WaiterDashboard({ cafe, session }: WaiterDashboardProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [tab, setTab] = useState<'ready' | 'assigned' | 'delivered' | 'tables'>('ready');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const [ordList, notifList] = await Promise.all([
        api.getStaffOrders(cafe.tenant.slug, session.token),
        api.getStaffNotifications(cafe.tenant.slug, session.token),
      ]);
      setOrders(ordList);
      setNotifications(notifList);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load waiter dashboard');
    } finally {
      setLoading(false);
    }
  }, [cafe.tenant.slug, session.token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useTenantSocket(cafe.tenant.slug, 'WAITER', (ev) => {
    if (ev.type === 'order:created' && ev.payload) {
      const created = ev.payload as Order;
      setOrders((prev) => (prev.some((o) => o.id === created.id) ? prev : [created, ...prev]));
    } else if (ev.type === 'order:updated' && ev.payload) {
      const updated = ev.payload as Order;
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === updated.id);
        return exists ? prev.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...prev];
      });
      if (updated.status === 'READY') {
        api.getStaffNotifications(cafe.tenant.slug, session.token).then(setNotifications).catch(() => {});
      }
    }
  });

  const handleAction = async (orderId: string, status: OrderStatus) => {
    setError(null);
    setBusyId(orderId);
    try {
      const updated = await api.transitionOrderStatus(cafe.tenant.slug, orderId, status, session.token);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed');
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const readyOrders = orders.filter((o) => o.status === 'READY');
  const assignedOrders = orders.filter(
    (o) => o.status === 'ASSIGNED' && (session.role === 'OWNER' || o.assignedWaiterId === session.employeeId)
  );
  const deliveredOrders = orders.filter((o) => o.status === 'DELIVERED');
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const renderOrderCard = (order: Order) => {
    const elapsed = formatElapsedMinutes(order.updatedAt);
    const meta = ORDER_STATUS_META[order.status];
    return (
      <article key={order.id} className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-base font-bold text-stone-900">
                Table {order.tableNumber}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-sm text-stone-600">{order.orderNumber}</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-stone-500 mt-1">
              <Clock className="w-3.5 h-3.5" />
              <span>Ready at {formatTime(order.updatedAt)}</span>
              <span aria-hidden="true">·</span>
              <span>{elapsed.label}</span>
              <span aria-hidden="true">·</span>
              <span>Guest: {order.guestName}</span>
            </div>
          </div>

          <span className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${meta.bgColor} ${meta.textColor} ${meta.borderColor}`}>
            {meta.label}
          </span>
        </div>

        {order.specialInstructions && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Note: {order.specialInstructions}
          </div>
        )}

        <div className="space-y-1.5">
          {order.items.map((item) => (
            <div key={item.id} className="flex items-baseline justify-between text-sm text-stone-800">
              <span>
                <span className="font-mono-tabular font-semibold mr-1.5">{item.quantity}x</span>
                {item.itemNameSnapshot}
              </span>
              {item.customizations.length > 0 && (
                <span className="text-xs text-stone-500">
                  {item.customizations.map((c) => c.label).join(', ')}
                </span>
              )}
            </div>
          ))}
        </div>

        <div className="pt-2 flex flex-wrap gap-2">
          {order.status === 'READY' && (
            <button
              type="button"
              disabled={busyId === order.id}
              onClick={() => handleAction(order.id, 'ASSIGNED')}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 disabled:opacity-50"
            >
              Claim Delivery
            </button>
          )}
          {order.status === 'ASSIGNED' && (
            <>
              <button
                type="button"
                disabled={busyId === order.id}
                onClick={() => handleAction(order.id, 'DELIVERED')}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Mark Delivered</span>
              </button>
              <button
                type="button"
                disabled={busyId === order.id}
                onClick={() => handleAction(order.id, 'READY')}
                className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                Release
              </button>
            </>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-stone-900 text-white flex items-center justify-center">
            <HandHelping className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold text-stone-900">
              Waiter Delivery · {cafe.branding.appName}
            </h1>
            <p className="text-xs text-stone-500">
              Signed in as {session.fullName} ({session.role}) · Concurrent Claim Lock Active
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            api.markNotificationsRead(cafe.tenant.slug, session.token).then(() => {
              setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
            });
          }}
          className="px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-50 flex items-center gap-2 self-start sm:self-auto"
        >
          <Bell className="w-4 h-4" />
          <span>Ready Alerts ({unreadCount})</span>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'ready', label: `Ready for Delivery (${readyOrders.length})` },
            { id: 'assigned', label: `My Assigned (${assignedOrders.length})` },
            { id: 'delivered', label: `Delivered History (${deliveredOrders.length})` },
            { id: 'tables', label: `Floor Tables (${cafe.tables.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
              tab === item.id
                ? 'bg-stone-900 text-white border-stone-900'
                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-44 bg-white border border-stone-200 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : tab === 'ready' ? (
        readyOrders.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            No orders waiting for pickup at the pass right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{readyOrders.map(renderOrderCard)}</div>
        )
      ) : tab === 'assigned' ? (
        assignedOrders.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
            You have no claimed deliveries in progress. Claim an order from Ready for Delivery.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">{assignedOrders.map(renderOrderCard)}</div>
        )
      ) : tab === 'delivered' ? (
        <div className="bg-white border border-stone-200 rounded-2xl divide-y divide-stone-100">
          {deliveredOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-stone-500">No delivered orders recorded yet.</div>
          ) : (
            deliveredOrders.map((ord) => (
              <div key={ord.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <span className="font-mono-tabular font-semibold text-stone-900">{ord.orderNumber}</span>
                  <span className="text-stone-400 mx-2">·</span>
                  <span>Table {ord.tableNumber}</span>
                  <span className="text-stone-400 mx-2">·</span>
                  <span className="text-xs text-stone-600">{ord.guestName}</span>
                </div>
                <div className="text-xs text-stone-500 flex items-center gap-3">
                  <span>{ord.assignedWaiterName ? `Delivered by ${ord.assignedWaiterName}` : 'Delivered'}</span>
                  <span className="font-mono-tabular">{formatTime(ord.updatedAt)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cafe.tables.map((tb) => {
            const activeForTable = orders.filter(
              (o) => o.tableId === tb.id && o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
            );
            return (
              <div key={tb.id} className="bg-white border border-stone-200 rounded-2xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-display text-lg font-semibold text-stone-900">
                    Table {tb.tableNumber}
                  </span>
                  <span className="text-xs text-stone-500">{tb.seats} seats</span>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-stone-500">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{tb.zone}</span>
                </div>
                <div className="pt-2 border-t border-stone-100 text-xs">
                  {activeForTable.length === 0 ? (
                    <span className="text-stone-400">No active orders</span>
                  ) : (
                    activeForTable.map((ao) => (
                      <div key={ao.id} className="flex justify-between text-stone-800 font-medium py-0.5">
                        <span className="font-mono-tabular">{ao.orderNumber}</span>
                        <span>{ORDER_STATUS_META[ao.status]?.label}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
