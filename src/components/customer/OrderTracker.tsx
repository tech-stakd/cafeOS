import React from 'react';
import { Check, Clock, UtensilsCrossed } from 'lucide-react';
import type { Order, OrderStatus } from '../../shared/types.ts';
import { formatCents, formatDateTime, formatTime, ORDER_STATUS_META } from '../../lib/format.ts';

interface OrderTrackerProps {
  order: Order;
  currency: string;
  primaryColor: string;
}

const STEPS: Array<{ status: OrderStatus; title: string; subtitle: string }> = [
  { status: 'NEW', title: 'Placed', subtitle: 'Sent to cafe' },
  { status: 'ACCEPTED', title: 'Accepted', subtitle: 'Queued in kitchen' },
  { status: 'PREPARING', title: 'Preparing', subtitle: 'Barista & chef active' },
  { status: 'READY', title: 'Ready', subtitle: 'At kitchen pass' },
  { status: 'ASSIGNED', title: 'En Route', subtitle: 'Waiter delivering' },
  { status: 'DELIVERED', title: 'Delivered', subtitle: 'Enjoy your order' },
];

export function OrderTracker({ order, currency, primaryColor }: OrderTrackerProps) {
  const meta = ORDER_STATUS_META[order.status];
  const isCancelled = order.status === 'CANCELLED';

  return (
    <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-100 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs text-stone-500">
            <span className="font-mono-tabular font-semibold text-stone-900">{order.orderNumber}</span>
            <span aria-hidden="true">·</span>
            <span>Table {order.tableNumber}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDateTime(order.createdAt)}</span>
          </div>
          <h3 className="font-display text-2xl font-semibold text-stone-900 mt-1">
            {meta.label}
          </h3>
          {order.assignedWaiterName && (
            <p className="text-xs text-stone-600 mt-1">
              Assigned Server: <span className="font-medium text-stone-900">{order.assignedWaiterName}</span>
            </p>
          )}
        </div>

        <div className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${meta.bgColor} ${meta.textColor} ${meta.borderColor}`}>
          {meta.label}
        </div>
      </div>

      {!isCancelled ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
          {STEPS.map((st, idx) => {
            const done = meta.stepIndex >= idx;
            const current = meta.stepIndex === idx;
            return (
              <div
                key={st.status}
                className={`p-3 rounded-xl border transition-colors ${
                  current
                    ? 'border-stone-900 bg-stone-50'
                    : done
                    ? 'border-stone-200 bg-white'
                    : 'border-stone-100 bg-stone-50/50 opacity-60'
                }`}
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold ${
                      done ? 'text-white' : 'bg-stone-200 text-stone-600'
                    }`}
                    style={done ? { backgroundColor: primaryColor } : undefined}
                  >
                    {done ? <Check className="w-3 h-3" /> : idx + 1}
                  </span>
                  <span className="text-xs font-semibold text-stone-900">{st.title}</span>
                </div>
                <p className="text-[11px] text-stone-500">{st.subtitle}</p>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          This order was cancelled. Any paid amount has been marked as refunded.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <h4 className="text-xs font-semibold text-stone-500 mb-3 flex items-center gap-1.5">
            <UtensilsCrossed className="w-3.5 h-3.5" />
            <span>Items & Preparation Status</span>
          </h4>
          <div className="divide-y divide-stone-100 border border-stone-200 rounded-xl overflow-hidden">
            {order.items.map((item) => (
              <div key={item.id} className="p-3.5 bg-white flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    <span className="font-mono-tabular font-semibold mr-1.5">{item.quantity}x</span>
                    {item.itemNameSnapshot}
                  </div>
                  {item.customizations.length > 0 && (
                    <div className="text-xs text-stone-500 mt-0.5">
                      {item.customizations.map((c) => c.label).join(' · ')}
                    </div>
                  )}
                  <div className="text-[11px] text-stone-500 mt-1">
                    Kitchen status: <span className="font-semibold text-stone-800">{item.itemStatus}</span>
                  </div>
                </div>
                <div className="font-mono-tabular text-sm font-medium text-stone-900">
                  {formatCents(item.unitPriceCents * item.quantity, currency)}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1.5 text-xs">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="font-mono-tabular">{formatCents(order.subtotalCents, currency)}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Tax</span>
              <span className="font-mono-tabular">{formatCents(order.taxCents, currency)}</span>
            </div>
            {order.feeCents > 0 && (
              <div className="flex justify-between text-stone-600">
                <span>Service Fee</span>
                <span className="font-mono-tabular">{formatCents(order.feeCents, currency)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-semibold text-stone-900 pt-1.5 border-t border-stone-200">
              <span>Total ({order.paymentMethod.replace(/_/g, ' ')})</span>
              <span className="font-mono-tabular">{formatCents(order.totalCents, currency)}</span>
            </div>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-semibold text-stone-500 mb-3 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>Live Status History</span>
          </h4>
          <div className="border border-stone-200 rounded-xl divide-y divide-stone-100">
            {order.history.map((h) => (
              <div key={h.id} className="p-3 flex items-center justify-between text-xs">
                <div>
                  <span className="font-semibold text-stone-900">
                    {ORDER_STATUS_META[h.newStatus]?.label || h.newStatus}
                  </span>
                  <span className="text-stone-500 ml-2">by {h.changedByName}</span>
                </div>
                <span className="font-mono-tabular text-stone-500">{formatTime(h.changedAt)}</span>
              </div>
            ))}
          </div>
          {order.specialInstructions && (
            <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <span className="font-semibold">Kitchen note:</span> {order.specialInstructions}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
