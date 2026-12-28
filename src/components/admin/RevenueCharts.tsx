import React, { useState } from 'react';
import { formatCents } from '../../lib/format.ts';

interface SeriesPoint {
  label: string;
  revenueCents: number;
  previousRevenueCents: number;
  orders: number;
}

interface HourlyPoint {
  hour: string;
  orders: number;
  revenueCents: number;
}

interface RevenueChartsProps {
  revenueSeries: SeriesPoint[];
  ordersByHour: HourlyPoint[];
  currency: string;
  primaryColor: string;
}

export function RevenueCharts({
  revenueSeries,
  ordersByHour,
  currency,
  primaryColor,
}: RevenueChartsProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredHourIdx, setHoveredHourIdx] = useState<number | null>(null);

  const visibleSeries = revenueSeries.slice(-16);
  const maxRev = Math.max(
    100,
    ...visibleSeries.map((d) => Math.max(d.revenueCents, d.previousRevenueCents))
  );

  const maxHourOrders = Math.max(1, ...ordersByHour.map((h) => h.orders));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Revenue & Period Comparison Chart */}
      <div className="lg:col-span-2 bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">Revenue & Period Comparison</h3>
            <p className="text-xs text-stone-500">Current selected period vs. prior equivalent period</p>
          </div>
          <div className="flex items-center gap-4 text-xs text-stone-600">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: primaryColor }} />
              Current
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-stone-300 inline-block" />
              Prior Period
            </span>
          </div>
        </div>

        {visibleSeries.length === 0 ? (
          <div className="h-52 flex items-center justify-center text-xs text-stone-400">
            No revenue records in this date range.
          </div>
        ) : (
          <div className="relative">
            {hoveredIdx !== null && visibleSeries[hoveredIdx] && (
              <div className="mb-2 px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs inline-flex items-center gap-3">
                <span className="font-mono-tabular font-semibold">{visibleSeries[hoveredIdx].label}</span>
                <span className="font-mono-tabular">
                  Current: {formatCents(visibleSeries[hoveredIdx].revenueCents, currency)}
                </span>
                <span className="font-mono-tabular text-stone-300">
                  Prior: {formatCents(visibleSeries[hoveredIdx].previousRevenueCents, currency)}
                </span>
                <span className="font-mono-tabular text-stone-300">
                  Orders: {visibleSeries[hoveredIdx].orders}
                </span>
              </div>
            )}

            <div className="h-52 flex items-end gap-2 pt-4 border-b border-stone-200">
              {visibleSeries.map((pt, idx) => {
                const curH = Math.max(2, Math.round((pt.revenueCents / maxRev) * 100));
                const prevH = Math.max(2, Math.round((pt.previousRevenueCents / maxRev) * 100));
                return (
                  <div
                    key={pt.label}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="flex-1 h-full flex flex-col justify-end items-center gap-1 cursor-pointer group"
                  >
                    <div className="w-full h-full flex items-end justify-center gap-0.5 px-0.5">
                      <div
                        className="w-1/2 rounded-t-sm transition-opacity"
                        style={{
                          height: `${curH}%`,
                          backgroundColor: primaryColor,
                          opacity: hoveredIdx === null || hoveredIdx === idx ? 1 : 0.45,
                        }}
                      />
                      <div
                        className="w-1/2 rounded-t-sm bg-stone-200"
                        style={{ height: `${prevH}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-2 mt-2">
              {visibleSeries.map((pt) => (
                <div
                  key={pt.label}
                  className="flex-1 text-center font-mono-tabular text-[10px] text-stone-500 truncate"
                >
                  {pt.label}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Orders by Time of Day */}
      <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">Orders by Time of Day</h3>
          <p className="text-xs text-stone-500">Hourly dining room & bar volume</p>
        </div>

        <div className="space-y-2">
          {ordersByHour.map((h, idx) => {
            const pct = Math.round((h.orders / maxHourOrders) * 100);
            return (
              <div
                key={h.hour}
                onMouseEnter={() => setHoveredHourIdx(idx)}
                onMouseLeave={() => setHoveredHourIdx(null)}
                className="flex items-center gap-2 text-xs"
              >
                <span className="w-12 font-mono-tabular text-stone-500 shrink-0">{h.hour}</span>
                <div className="flex-1 h-4 bg-stone-100 rounded-sm overflow-hidden">
                  <div
                    className="h-full rounded-sm transition-all"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: hoveredHourIdx === idx ? primaryColor : '#44403C',
                    }}
                  />
                </div>
                <span className="w-16 text-right font-mono-tabular text-stone-700 shrink-0">
                  {h.orders} ord
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
