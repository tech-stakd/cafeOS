import type { AnalyticsResponse } from '../src/shared/types.ts';
import { getDb } from './db.ts';

function startOfDayIso(d: Date): string {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy.toISOString();
}

function endOfDayIso(d: Date): string {
  const copy = new Date(d);
  copy.setHours(23, 59, 59, 999);
  return copy.toISOString();
}

export function resolveDateRange(
  range: string,
  customFrom?: string,
  customTo?: string
): { from: string; to: string; prevFrom: string; prevTo: string; bucketMode: 'hour' | 'day' | 'month' } {
  const now = new Date();
  let start = new Date(now);
  let end = new Date(now);
  let bucketMode: 'hour' | 'day' | 'month' = 'day';

  switch (range) {
    case 'today': {
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = 'hour';
      break;
    }
    case 'yesterday': {
      start.setDate(start.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      end = new Date(start);
      end.setHours(23, 59, 59, 999);
      bucketMode = 'hour';
      break;
    }
    case '7d': {
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = 'day';
      break;
    }
    case 'month': {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = 'day';
      break;
    }
    case 'year': {
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = 'month';
      break;
    }
    case 'custom': {
      if (customFrom && customTo) {
        start = new Date(customFrom);
        start.setHours(0, 0, 0, 0);
        end = new Date(customTo);
        end.setHours(23, 59, 59, 999);
        const diffDays = (end.getTime() - start.getTime()) / 86_400_000;
        bucketMode = diffDays <= 1.5 ? 'hour' : diffDays > 90 ? 'month' : 'day';
      } else {
        start.setDate(start.getDate() - 29);
        start.setHours(0, 0, 0, 0);
        end.setHours(23, 59, 59, 999);
      }
      break;
    }
    case '30d':
    default: {
      start.setDate(start.getDate() - 29);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = 'day';
      break;
    }
  }

  const spanMs = Math.max(86_400_000, end.getTime() - start.getTime() + 1);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - spanMs + 1);

  return {
    from: start.toISOString(),
    to: end.toISOString(),
    prevFrom: prevStart.toISOString(),
    prevTo: prevEnd.toISOString(),
    bucketMode,
  };
}

export function computeTenantAnalytics(
  tenantId: string,
  range: string,
  customFrom?: string,
  customTo?: string
): AnalyticsResponse {
  const db = getDb();
  const { from, to, prevFrom, prevTo, bucketMode } = resolveDateRange(range, customFrom, customTo);

  const now = new Date();
  const todayStart = startOfDayIso(now);
  const todayEnd = endOfDayIso(now);

  const weekStartDate = new Date(now);
  weekStartDate.setDate(weekStartDate.getDate() - 6);
  const weekStart = startOfDayIso(weekStartDate);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();

  // Overview KPIs
  const revTodayRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_cents), 0) as rev, COUNT(*) as cnt
       FROM orders WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
    )
    .get(tenantId, todayStart, todayEnd) as { rev: number; cnt: number };

  const revWeekRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_cents), 0) as rev
       FROM orders WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
    )
    .get(tenantId, weekStart, todayEnd) as { rev: number };

  const revMonthRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_cents), 0) as rev
       FROM orders WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
    )
    .get(tenantId, monthStart, todayEnd) as { rev: number };

  const statusCounts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) as completed,
         SUM(CASE WHEN status IN ('NEW','ACCEPTED','PREPARING','READY','ASSIGNED') THEN 1 ELSE 0 END) as pending,
         SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) as cancelled,
         COALESCE(AVG(CASE WHEN status != 'CANCELLED' THEN total_cents END), 0) as aov
       FROM orders WHERE tenant_id = ? AND created_at >= ? AND created_at <= ?`
    )
    .get(tenantId, from, to) as {
    completed: number | null;
    pending: number | null;
    cancelled: number | null;
    aov: number;
  };

  const custRow = db
    .prepare('SELECT COUNT(*) as cnt FROM customer_profiles WHERE tenant_id = ?')
    .get(tenantId) as { cnt: number };

  // Profit Analytics (distinct from gross revenue!)
  const profitOrders = db
    .prepare(
      `SELECT
         COALESCE(SUM(total_cents), 0) as gross_all,
         COALESCE(SUM(discount_cents), 0) as discounts,
         COALESCE(SUM(CASE WHEN status = 'CANCELLED' THEN total_cents ELSE 0 END), 0) as refunded,
         COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN tax_cents ELSE 0 END), 0) as taxes
       FROM orders WHERE tenant_id = ? AND created_at >= ? AND created_at <= ?`
    )
    .get(tenantId, from, to) as {
    gross_all: number;
    discounts: number;
    refunded: number;
    taxes: number;
  };

  const cogsRow = db
    .prepare(
      `SELECT COALESCE(SUM(oi.quantity * COALESCE(ic.unit_cogs_cents, 0)), 0) as total_cogs
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN inventory_costs ic ON ic.menu_item_id = oi.menu_item_id AND ic.tenant_id = oi.tenant_id
       WHERE o.tenant_id = ? AND o.status != 'CANCELLED' AND o.created_at >= ? AND o.created_at <= ?`
    )
    .get(tenantId, from, to) as { total_cogs: number };

  const fromDate = from.slice(0, 10);
  const toDate = to.slice(0, 10);
  const expRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) as total_exp
       FROM expenses WHERE tenant_id = ? AND expense_date >= ? AND expense_date <= ?`
    )
    .get(tenantId, fromDate, toDate) as { total_exp: number };

  const grossRevenueCents = profitOrders.gross_all;
  const discountsAndRefundsCents = profitOrders.discounts + profitOrders.refunded;
  const netSalesCents = grossRevenueCents - discountsAndRefundsCents;
  const taxCollectedCents = profitOrders.taxes;
  const cogsCents = cogsRow.total_cogs;
  const estimatedGrossProfitCents = netSalesCents - taxCollectedCents - cogsCents;
  const operatingExpensesCents = expRow.total_exp;
  const estimatedNetOperatingProfitCents = estimatedGrossProfitCents - operatingExpensesCents;

  // Revenue Series & Previous Period Comparison
  const currentOrders = db
    .prepare(
      `SELECT total_cents, created_at FROM orders
       WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
    )
    .all(tenantId, from, to) as Array<{ total_cents: number; created_at: string }>;

  const previousOrders = db
    .prepare(
      `SELECT total_cents, created_at FROM orders
       WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
    )
    .all(tenantId, prevFrom, prevTo) as Array<{ total_cents: number; created_at: string }>;

  const seriesMap = new Map<string, { label: string; revenueCents: number; previousRevenueCents: number; orders: number }>();

  const getBucketKey = (iso: string): string => {
    const d = new Date(iso);
    if (bucketMode === 'hour') {
      return `${String(d.getHours()).padStart(2, '0')}:00`;
    }
    if (bucketMode === 'month') {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    return iso.slice(5, 10); // MM-DD
  };

  if (bucketMode === 'hour') {
    for (let h = 7; h <= 18; h++) {
      const k = `${String(h).padStart(2, '0')}:00`;
      seriesMap.set(k, { label: k, revenueCents: 0, previousRevenueCents: 0, orders: 0 });
    }
  } else if (bucketMode === 'day') {
    const cursor = new Date(from);
    const endDt = new Date(to);
    while (cursor <= endDt) {
      const k = cursor.toISOString().slice(5, 10);
      seriesMap.set(k, { label: k, revenueCents: 0, previousRevenueCents: 0, orders: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  for (const o of currentOrders) {
    const k = getBucketKey(o.created_at);
    const cur = seriesMap.get(k) || { label: k, revenueCents: 0, previousRevenueCents: 0, orders: 0 };
    cur.revenueCents += o.total_cents;
    cur.orders += 1;
    seriesMap.set(k, cur);
  }

  const prevKeys = Array.from(seriesMap.keys());
  const prevSpanStart = new Date(prevFrom).getTime();
  const prevSpanTotal = Math.max(1, new Date(prevTo).getTime() - prevSpanStart);
  for (const po of previousOrders) {
    const ratio = (new Date(po.created_at).getTime() - prevSpanStart) / prevSpanTotal;
    const idx = Math.min(prevKeys.length - 1, Math.max(0, Math.floor(ratio * prevKeys.length)));
    const targetKey = prevKeys[idx];
    if (targetKey && seriesMap.has(targetKey)) {
      seriesMap.get(targetKey)!.previousRevenueCents += po.total_cents;
    }
  }

  // Orders by Time of Day (7 AM - 6 PM)
  const hourMap = new Map<string, { hour: string; orders: number; revenueCents: number }>();
  for (let h = 7; h <= 18; h++) {
    const label = h === 12 ? '12 PM' : h > 12 ? `${h - 12} PM` : `${h} AM`;
    hourMap.set(String(h), { hour: label, orders: 0, revenueCents: 0 });
  }
  for (const o of currentOrders) {
    const h = String(new Date(o.created_at).getHours());
    const entry = hourMap.get(h);
    if (entry) {
      entry.orders += 1;
      entry.revenueCents += o.total_cents;
    }
  }

  // Category-wise sales
  const categorySales = db
    .prepare(
      `SELECT mc.name as categoryName,
              COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0) as revenueCents,
              COALESCE(SUM(oi.quantity), 0) as quantitySold
       FROM menu_categories mc
       LEFT JOIN menu_items mi ON mi.category_id = mc.id AND mi.tenant_id = mc.tenant_id
       LEFT JOIN order_items oi ON oi.menu_item_id = mi.id AND oi.tenant_id = mc.tenant_id
       LEFT JOIN orders o ON o.id = oi.order_id AND o.status != 'CANCELLED' AND o.created_at >= ? AND o.created_at <= ?
       WHERE mc.tenant_id = ?
       GROUP BY mc.id, mc.name
       ORDER BY revenueCents DESC`
    )
    .all(from, to, tenantId) as Array<{ categoryName: string; revenueCents: number; quantitySold: number }>;

  // Menu Performance Analytics (every menu item: today, week, month, selected range)
  const menuItems = db
    .prepare(
      `SELECT mi.id, mi.name, mc.name as categoryName, mi.base_price_cents,
              COALESCE(ic.unit_cogs_cents, 0) as unitCogsCents
       FROM menu_items mi
       JOIN menu_categories mc ON mc.id = mi.category_id
       LEFT JOIN inventory_costs ic ON ic.menu_item_id = mi.id AND ic.tenant_id = mi.tenant_id
       WHERE mi.tenant_id = ? AND mi.is_archived = 0
       ORDER BY mi.sort_order ASC`
    )
    .all(tenantId) as Array<{
    id: string;
    name: string;
    categoryName: string;
    base_price_cents: number;
    unitCogsCents: number;
  }>;

  const itemPerfStmt = db.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at <= ? THEN oi.quantity ELSE 0 END), 0) as qtyToday,
       COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at <= ? THEN oi.quantity ELSE 0 END), 0) as qtyWeek,
       COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at <= ? THEN oi.quantity ELSE 0 END), 0) as qtyMonth,
       COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at <= ? THEN oi.quantity ELSE 0 END), 0) as qtyRange,
       COALESCE(SUM(CASE WHEN o.created_at >= ? AND o.created_at <= ? THEN oi.quantity * oi.unit_price_cents ELSE 0 END), 0) as totalSalesCents
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE oi.menu_item_id = ? AND o.tenant_id = ? AND o.status != 'CANCELLED'`
  );

  const menuPerformance = menuItems
    .map((mi) => {
      const stats = itemPerfStmt.get(
        todayStart,
        todayEnd,
        weekStart,
        todayEnd,
        monthStart,
        todayEnd,
        from,
        to,
        from,
        to,
        mi.id,
        tenantId
      ) as {
        qtyToday: number;
        qtyWeek: number;
        qtyMonth: number;
        qtyRange: number;
        totalSalesCents: number;
      };

      const avgSellingPriceCents =
        stats.qtyRange > 0 ? Math.round(stats.totalSalesCents / stats.qtyRange) : mi.base_price_cents;
      const grossProfitCents = stats.totalSalesCents - stats.qtyRange * mi.unitCogsCents;

      return {
        menuItemId: mi.id,
        name: mi.name,
        categoryName: mi.categoryName,
        qtyToday: stats.qtyToday,
        qtyWeek: stats.qtyWeek,
        qtyMonth: stats.qtyMonth,
        qtyRange: stats.qtyRange,
        totalSalesCents: stats.totalSalesCents,
        avgSellingPriceCents,
        unitCogsCents: mi.unitCogsCents,
        grossProfitCents,
      };
    })
    .sort((a, b) => b.totalSalesCents - a.totalSalesCents);

  return {
    range,
    from,
    to,
    overview: {
      revenueTodayCents: revTodayRow.rev,
      revenueWeekCents: revWeekRow.rev,
      revenueMonthCents: revMonthRow.rev,
      ordersToday: revTodayRow.cnt,
      completedOrders: statusCounts.completed || 0,
      pendingOrders: statusCounts.pending || 0,
      cancelledOrders: statusCounts.cancelled || 0,
      averageOrderValueCents: Math.round(statusCounts.aov || 0),
      totalCustomers: custRow.cnt,
    },
    profit: {
      grossRevenueCents,
      discountsAndRefundsCents,
      netSalesCents,
      taxCollectedCents,
      cogsCents,
      estimatedGrossProfitCents,
      operatingExpensesCents,
      estimatedNetOperatingProfitCents,
    },
    revenueSeries: Array.from(seriesMap.values()),
    ordersByHour: Array.from(hourMap.values()),
    categorySales,
    menuPerformance,
  };
}
