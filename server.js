// server.ts
import "dotenv/config";
import express from "express";
import http from "node:http";
import path2 from "node:path";

// server/db.ts
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
var dbInstance = null;
function getDb() {
  if (dbInstance) return dbInstance;
  const dbPath = process.env.CAFEOS_DB_PATH?.trim() || path.resolve(process.cwd(), "data/cafeos.db");
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  initSchema(db);
  dbInstance = db;
  return db;
}
function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cafe_branding (
      tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      app_name TEXT NOT NULL,
      tagline TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      cover_url TEXT NOT NULL DEFAULT '',
      primary_color TEXT NOT NULL DEFAULT '#292524',
      secondary_color TEXT NOT NULL DEFAULT '#B45309'
    );

    CREATE TABLE IF NOT EXISTS cafe_settings (
      tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      currency TEXT NOT NULL DEFAULT 'USD',
      tax_rate_bps INTEGER NOT NULL DEFAULT 825,
      service_fee_bps INTEGER NOT NULL DEFAULT 0,
      opening_hours TEXT NOT NULL DEFAULT 'Mon-Sun 7:00 AM - 6:00 PM',
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      maps_url TEXT NOT NULL DEFAULT '',
      instagram_url TEXT NOT NULL DEFAULT '',
      facebook_url TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employee_profiles (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id TEXT NOT NULL REFERENCES roles(id),
      full_name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS employee_activity_logs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      employee_id TEXT NOT NULL REFERENCES employee_profiles(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_profiles (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS menu_categories (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      category_id TEXT NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      base_price_cents INTEGER NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      is_available INTEGER NOT NULL DEFAULT 1,
      is_sold_out INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS menu_item_variants (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
      group_name TEXT NOT NULL,
      name TEXT NOT NULL,
      price_delta_cents INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS menu_item_addons (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      price_cents INTEGER NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS inventory_costs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
      unit_cogs_cents INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, menu_item_id)
    );

    CREATE TABLE IF NOT EXISTS gallery_images (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS cafe_tables (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      table_number TEXT NOT NULL,
      qr_code_token TEXT NOT NULL UNIQUE,
      seats INTEGER NOT NULL DEFAULT 2,
      zone TEXT NOT NULL DEFAULT 'Main Dining',
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(tenant_id, table_number)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      order_number TEXT NOT NULL,
      table_id TEXT NOT NULL REFERENCES cafe_tables(id),
      customer_id TEXT REFERENCES customer_profiles(id),
      guest_name TEXT NOT NULL,
      guest_phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'NEW',
      subtotal_cents INTEGER NOT NULL,
      discount_cents INTEGER NOT NULL DEFAULT 0,
      tax_cents INTEGER NOT NULL DEFAULT 0,
      fee_cents INTEGER NOT NULL DEFAULT 0,
      total_cents INTEGER NOT NULL,
      special_instructions TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL,
      assigned_waiter_id TEXT REFERENCES employee_profiles(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, order_number),
      UNIQUE(tenant_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      menu_item_id TEXT NOT NULL REFERENCES menu_items(id),
      item_name_snapshot TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price_cents INTEGER NOT NULL,
      item_status TEXT NOT NULL DEFAULT 'PENDING',
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS order_item_customizations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      label TEXT NOT NULL,
      price_delta_cents INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS order_status_history (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      changed_by_employee_id TEXT REFERENCES employee_profiles(id),
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      method TEXT NOT NULL,
      status TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      target_role TEXT NOT NULL,
      target_order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_menu_items_tenant ON menu_items(tenant_id, category_id);
    CREATE INDEX IF NOT EXISTS idx_orders_tenant_created ON orders(tenant_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_tenant_status ON orders(tenant_id, status);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_tenant_date ON expenses(tenant_id, expense_date);
  `);
}

// server/routes.ts
import crypto3 from "node:crypto";
import { Router } from "express";

// server/analyticsEngine.ts
function startOfDayIso(d) {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy.toISOString();
}
function endOfDayIso(d) {
  const copy = new Date(d);
  copy.setHours(23, 59, 59, 999);
  return copy.toISOString();
}
function resolveDateRange(range, customFrom, customTo) {
  const now = /* @__PURE__ */ new Date();
  let start = new Date(now);
  let end = new Date(now);
  let bucketMode = "day";
  switch (range) {
    case "today": {
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = "hour";
      break;
    }
    case "yesterday": {
      start.setDate(start.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      end = new Date(start);
      end.setHours(23, 59, 59, 999);
      bucketMode = "hour";
      break;
    }
    case "7d": {
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = "day";
      break;
    }
    case "month": {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = "day";
      break;
    }
    case "year": {
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = "month";
      break;
    }
    case "custom": {
      if (customFrom && customTo) {
        start = new Date(customFrom);
        start.setHours(0, 0, 0, 0);
        end = new Date(customTo);
        end.setHours(23, 59, 59, 999);
        const diffDays = (end.getTime() - start.getTime()) / 864e5;
        bucketMode = diffDays <= 1.5 ? "hour" : diffDays > 90 ? "month" : "day";
      } else {
        start.setDate(start.getDate() - 29);
        start.setHours(0, 0, 0, 0);
        end.setHours(23, 59, 59, 999);
      }
      break;
    }
    case "30d":
    default: {
      start.setDate(start.getDate() - 29);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      bucketMode = "day";
      break;
    }
  }
  const spanMs = Math.max(864e5, end.getTime() - start.getTime() + 1);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - spanMs + 1);
  return {
    from: start.toISOString(),
    to: end.toISOString(),
    prevFrom: prevStart.toISOString(),
    prevTo: prevEnd.toISOString(),
    bucketMode
  };
}
function computeTenantAnalytics(tenantId, range, customFrom, customTo) {
  const db = getDb();
  const { from, to, prevFrom, prevTo, bucketMode } = resolveDateRange(range, customFrom, customTo);
  const now = /* @__PURE__ */ new Date();
  const todayStart = startOfDayIso(now);
  const todayEnd = endOfDayIso(now);
  const weekStartDate = new Date(now);
  weekStartDate.setDate(weekStartDate.getDate() - 6);
  const weekStart = startOfDayIso(weekStartDate);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();
  const revTodayRow = db.prepare(
    `SELECT COALESCE(SUM(total_cents), 0) as rev, COUNT(*) as cnt
       FROM orders WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
  ).get(tenantId, todayStart, todayEnd);
  const revWeekRow = db.prepare(
    `SELECT COALESCE(SUM(total_cents), 0) as rev
       FROM orders WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
  ).get(tenantId, weekStart, todayEnd);
  const revMonthRow = db.prepare(
    `SELECT COALESCE(SUM(total_cents), 0) as rev
       FROM orders WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
  ).get(tenantId, monthStart, todayEnd);
  const statusCounts = db.prepare(
    `SELECT
         SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) as completed,
         SUM(CASE WHEN status IN ('NEW','ACCEPTED','PREPARING','READY','ASSIGNED') THEN 1 ELSE 0 END) as pending,
         SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) as cancelled,
         COALESCE(AVG(CASE WHEN status != 'CANCELLED' THEN total_cents END), 0) as aov
       FROM orders WHERE tenant_id = ? AND created_at >= ? AND created_at <= ?`
  ).get(tenantId, from, to);
  const custRow = db.prepare("SELECT COUNT(*) as cnt FROM customer_profiles WHERE tenant_id = ?").get(tenantId);
  const profitOrders = db.prepare(
    `SELECT
         COALESCE(SUM(total_cents), 0) as gross_all,
         COALESCE(SUM(discount_cents), 0) as discounts,
         COALESCE(SUM(CASE WHEN status = 'CANCELLED' THEN total_cents ELSE 0 END), 0) as refunded,
         COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN tax_cents ELSE 0 END), 0) as taxes
       FROM orders WHERE tenant_id = ? AND created_at >= ? AND created_at <= ?`
  ).get(tenantId, from, to);
  const cogsRow = db.prepare(
    `SELECT COALESCE(SUM(oi.quantity * COALESCE(ic.unit_cogs_cents, 0)), 0) as total_cogs
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN inventory_costs ic ON ic.menu_item_id = oi.menu_item_id AND ic.tenant_id = oi.tenant_id
       WHERE o.tenant_id = ? AND o.status != 'CANCELLED' AND o.created_at >= ? AND o.created_at <= ?`
  ).get(tenantId, from, to);
  const fromDate = from.slice(0, 10);
  const toDate = to.slice(0, 10);
  const expRow = db.prepare(
    `SELECT COALESCE(SUM(amount_cents), 0) as total_exp
       FROM expenses WHERE tenant_id = ? AND expense_date >= ? AND expense_date <= ?`
  ).get(tenantId, fromDate, toDate);
  const grossRevenueCents = profitOrders.gross_all;
  const discountsAndRefundsCents = profitOrders.discounts + profitOrders.refunded;
  const netSalesCents = grossRevenueCents - discountsAndRefundsCents;
  const taxCollectedCents = profitOrders.taxes;
  const cogsCents = cogsRow.total_cogs;
  const estimatedGrossProfitCents = netSalesCents - taxCollectedCents - cogsCents;
  const operatingExpensesCents = expRow.total_exp;
  const estimatedNetOperatingProfitCents = estimatedGrossProfitCents - operatingExpensesCents;
  const currentOrders = db.prepare(
    `SELECT total_cents, created_at FROM orders
       WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
  ).all(tenantId, from, to);
  const previousOrders = db.prepare(
    `SELECT total_cents, created_at FROM orders
       WHERE tenant_id = ? AND status != 'CANCELLED' AND created_at >= ? AND created_at <= ?`
  ).all(tenantId, prevFrom, prevTo);
  const seriesMap = /* @__PURE__ */ new Map();
  const getBucketKey = (iso) => {
    const d = new Date(iso);
    if (bucketMode === "hour") {
      return `${String(d.getHours()).padStart(2, "0")}:00`;
    }
    if (bucketMode === "month") {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    }
    return iso.slice(5, 10);
  };
  if (bucketMode === "hour") {
    for (let h = 7; h <= 18; h++) {
      const k = `${String(h).padStart(2, "0")}:00`;
      seriesMap.set(k, { label: k, revenueCents: 0, previousRevenueCents: 0, orders: 0 });
    }
  } else if (bucketMode === "day") {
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
      seriesMap.get(targetKey).previousRevenueCents += po.total_cents;
    }
  }
  const hourMap = /* @__PURE__ */ new Map();
  for (let h = 7; h <= 18; h++) {
    const label = h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`;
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
  const categorySales = db.prepare(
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
  ).all(from, to, tenantId);
  const menuItems = db.prepare(
    `SELECT mi.id, mi.name, mc.name as categoryName, mi.base_price_cents,
              COALESCE(ic.unit_cogs_cents, 0) as unitCogsCents
       FROM menu_items mi
       JOIN menu_categories mc ON mc.id = mi.category_id
       LEFT JOIN inventory_costs ic ON ic.menu_item_id = mi.id AND ic.tenant_id = mi.tenant_id
       WHERE mi.tenant_id = ? AND mi.is_archived = 0
       ORDER BY mi.sort_order ASC`
  ).all(tenantId);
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
  const menuPerformance = menuItems.map((mi) => {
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
    );
    const avgSellingPriceCents = stats.qtyRange > 0 ? Math.round(stats.totalSalesCents / stats.qtyRange) : mi.base_price_cents;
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
      grossProfitCents
    };
  }).sort((a, b) => b.totalSalesCents - a.totalSalesCents);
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
      totalCustomers: custRow.cnt
    },
    profit: {
      grossRevenueCents,
      discountsAndRefundsCents,
      netSalesCents,
      taxCollectedCents,
      cogsCents,
      estimatedGrossProfitCents,
      operatingExpensesCents,
      estimatedNetOperatingProfitCents
    },
    revenueSeries: Array.from(seriesMap.values()),
    ordersByHour: Array.from(hourMap.values()),
    categorySales,
    menuPerformance
  };
}

// server/auth.ts
import crypto from "node:crypto";
var RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");
function getSigningSecret() {
  const configured = process.env.CAFEOS_SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : RUNTIME_FALLBACK_SECRET;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
function createSessionToken(payload) {
  const fullPayload = {
    ...payload,
    exp: Date.now() + 1e3 * 60 * 60 * 12
    // 12 hours
  };
  const body = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}
function verifySessionToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
function requireStaffAuth(allowedRoles) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Authentication required" });
    }
    const token = authHeader.slice("Bearer ".length).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({ error: "Invalid or expired session token" });
    }
    const slug = req.params.slug;
    if (slug && payload.tenantSlug !== slug) {
      return res.status(403).json({
        error: "Tenant isolation violation: staff account does not belong to this cafe"
      });
    }
    const db = getDb();
    const row = db.prepare(
      `SELECT ep.id, ep.is_active, r.code as role_code, t.status as tenant_status
         FROM employee_profiles ep
         JOIN roles r ON r.id = ep.role_id
         JOIN tenants t ON t.id = ep.tenant_id
         WHERE ep.id = ? AND ep.tenant_id = ?`
    ).get(payload.employeeId, payload.tenantId);
    if (!row || row.is_active !== 1 || row.tenant_status !== "ACTIVE") {
      return res.status(403).json({ error: "Account disabled or inactive" });
    }
    if (allowedRoles && !allowedRoles.includes(row.role_code)) {
      return res.status(403).json({
        error: `Insufficient permissions: requires ${allowedRoles.join(" or ")}`
      });
    }
    req.staff = {
      ...payload,
      role: row.role_code
    };
    req.tenantId = payload.tenantId;
    return next();
  };
}
function createRateLimiter(maxRequests, windowMs) {
  const hits = /* @__PURE__ */ new Map();
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      return res.status(429).json({ error: "Too many requests, please wait briefly and retry." });
    }
    recent.push(now);
    hits.set(ip, recent);
    return next();
  };
}

// server/orderEngine.ts
import crypto2 from "node:crypto";

// src/shared/types.ts
var ORDER_TRANSITIONS = [
  { from: "NEW", to: "ACCEPTED", allowedRoles: ["CHEF", "OWNER"], label: "Accept Order" },
  { from: "NEW", to: "CANCELLED", allowedRoles: ["OWNER", "CHEF"], label: "Cancel Order" },
  { from: "ACCEPTED", to: "PREPARING", allowedRoles: ["CHEF", "OWNER"], label: "Start Preparing" },
  { from: "ACCEPTED", to: "CANCELLED", allowedRoles: ["OWNER"], label: "Cancel Order" },
  { from: "PREPARING", to: "READY", allowedRoles: ["CHEF", "OWNER"], label: "Mark Ready" },
  { from: "PREPARING", to: "CANCELLED", allowedRoles: ["OWNER"], label: "Cancel Order" },
  { from: "READY", to: "ASSIGNED", allowedRoles: ["WAITER", "OWNER"], label: "Claim Delivery" },
  { from: "READY", to: "CANCELLED", allowedRoles: ["OWNER"], label: "Cancel Order" },
  { from: "ASSIGNED", to: "DELIVERED", allowedRoles: ["WAITER", "OWNER"], label: "Mark Delivered" },
  { from: "ASSIGNED", to: "READY", allowedRoles: ["WAITER", "OWNER"], label: "Release Claim" }
];
function isValidOrderTransition(from, to, role) {
  return ORDER_TRANSITIONS.some(
    (rule) => rule.from === from && rule.to === to && rule.allowedRoles.includes(role)
  );
}

// server/ws.ts
import { WebSocketServer, WebSocket } from "ws";
var clients = /* @__PURE__ */ new Set();
function setupWebSocket(server) {
  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (ws, req) => {
    const url = new URL(req.url || "/", "http://localhost");
    const tenantSlug = url.searchParams.get("tenantSlug") || "";
    const role = url.searchParams.get("role") || "CUSTOMER";
    const meta = { ws, tenantSlug, role };
    clients.add(meta);
    ws.send(JSON.stringify({ type: "connected", tenantSlug, role }));
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "subscribe" && msg.tenantSlug) {
          meta.tenantSlug = msg.tenantSlug;
          if (msg.role) meta.role = msg.role;
        }
      } catch {
      }
    });
    ws.on("close", () => {
      clients.delete(meta);
    });
  });
  return wss;
}
function broadcastToTenant(tenantSlug, event) {
  const serialized = JSON.stringify(event);
  for (const client of clients) {
    if (client.tenantSlug === tenantSlug && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

// server/orderEngine.ts
var uuid = () => crypto2.randomUUID();
var AppError = class extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
};
function getFullOrder(tenantId, orderId) {
  const db = getDb();
  const row = db.prepare(
    `SELECT o.*, ct.table_number, ep.full_name as assigned_waiter_name,
              p.method as payment_method, p.status as payment_status
       FROM orders o
       JOIN cafe_tables ct ON ct.id = o.table_id
       LEFT JOIN employee_profiles ep ON ep.id = o.assigned_waiter_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.id = ? AND o.tenant_id = ?`
  ).get(orderId, tenantId);
  if (!row) return null;
  const itemRows = db.prepare(
    `SELECT * FROM order_items WHERE order_id = ? AND tenant_id = ? ORDER BY rowid ASC`
  ).all(orderId, tenantId);
  const customRows = db.prepare(
    `SELECT oic.* FROM order_item_customizations oic
       JOIN order_items oi ON oi.id = oic.order_item_id
       WHERE oi.order_id = ? AND oic.tenant_id = ?`
  ).all(orderId, tenantId);
  const historyRows = db.prepare(
    `SELECT osh.*, COALESCE(ep.full_name, 'Customer') as changed_by_name
       FROM order_status_history osh
       LEFT JOIN employee_profiles ep ON ep.id = osh.changed_by_employee_id
       WHERE osh.order_id = ? AND osh.tenant_id = ?
       ORDER BY osh.changed_at ASC`
  ).all(orderId, tenantId);
  const items = itemRows.map((it) => ({
    id: it.id,
    orderId: it.order_id,
    menuItemId: it.menu_item_id,
    itemNameSnapshot: it.item_name_snapshot,
    quantity: it.quantity,
    unitPriceCents: it.unit_price_cents,
    itemStatus: it.item_status,
    notes: it.notes,
    customizations: customRows.filter((c) => c.order_item_id === it.id).map((c) => ({
      id: c.id,
      type: c.type,
      label: c.label,
      priceDeltaCents: c.price_delta_cents
    }))
  }));
  return {
    id: row.id,
    tenantId: row.tenant_id,
    orderNumber: row.order_number,
    tableId: row.table_id,
    tableNumber: row.table_number,
    guestName: row.guest_name,
    guestPhone: row.guest_phone,
    status: row.status,
    subtotalCents: row.subtotal_cents,
    discountCents: row.discount_cents,
    taxCents: row.tax_cents,
    feeCents: row.fee_cents,
    totalCents: row.total_cents,
    specialInstructions: row.special_instructions,
    assignedWaiterId: row.assigned_waiter_id,
    assignedWaiterName: row.assigned_waiter_name,
    paymentMethod: row.payment_method || "PAY_AT_COUNTER",
    paymentStatus: row.payment_status || "PENDING",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
    history: historyRows.map((h) => ({
      id: h.id,
      orderId: h.order_id,
      previousStatus: h.previous_status,
      newStatus: h.new_status,
      changedByEmployeeId: h.changed_by_employee_id,
      changedByName: h.changed_by_name,
      changedAt: h.changed_at
    }))
  };
}
function listTenantOrders(tenantId, options) {
  const db = getDb();
  let sql = `SELECT o.id FROM orders o JOIN cafe_tables ct ON ct.id = o.table_id WHERE o.tenant_id = ?`;
  const params = [tenantId];
  if (options?.status && options.status !== "ALL") {
    sql += ` AND o.status = ?`;
    params.push(options.status);
  }
  if (options?.search && options.search.trim()) {
    const q = `%${options.search.trim()}%`;
    sql += ` AND (o.order_number LIKE ? OR ct.table_number LIKE ? OR o.guest_name LIKE ?)`;
    params.push(q, q, q);
  }
  sql += ` ORDER BY o.created_at DESC LIMIT ?`;
  params.push(options?.limit || 100);
  const ids = db.prepare(sql).all(...params);
  return ids.map((r) => getFullOrder(tenantId, r.id)).filter((o) => o !== null);
}
function createAuthoritativeOrder(tenantId, tenantSlug, input) {
  const db = getDb();
  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 6) {
    throw new AppError(400, "Missing or invalid idempotency key");
  }
  const existing = db.prepare("SELECT id FROM orders WHERE tenant_id = ? AND idempotency_key = ?").get(tenantId, input.idempotencyKey.trim());
  if (existing) {
    const ord = getFullOrder(tenantId, existing.id);
    if (ord) return ord;
  }
  if (!input.items || !Array.isArray(input.items) || input.items.length === 0) {
    throw new AppError(400, "Order must contain at least one item");
  }
  const guestName = (input.guestName || "").trim();
  if (!guestName) {
    throw new AppError(400, "Guest name is required for dine-in orders");
  }
  let tableRow;
  if (input.qrToken && input.qrToken.trim()) {
    tableRow = db.prepare("SELECT id, table_number, is_active FROM cafe_tables WHERE tenant_id = ? AND qr_code_token = ?").get(tenantId, input.qrToken.trim().toUpperCase());
  } else if (input.tableNumber && input.tableNumber.trim()) {
    const cleanNum = input.tableNumber.trim().padStart(2, "0");
    tableRow = db.prepare(
      "SELECT id, table_number, is_active FROM cafe_tables WHERE tenant_id = ? AND (table_number = ? OR table_number = ?)"
    ).get(tenantId, input.tableNumber.trim(), cleanNum);
  }
  if (!tableRow || tableRow.is_active !== 1) {
    throw new AppError(400, "Valid active dine-in table number or QR token is required");
  }
  const settings = db.prepare("SELECT tax_rate_bps, service_fee_bps FROM cafe_settings WHERE tenant_id = ?").get(tenantId);
  const taxBps = settings?.tax_rate_bps ?? 825;
  const feeBps = settings?.service_fee_bps ?? 0;
  const createdOrderId = db.transaction(() => {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let subtotalCents = 0;
    const preparedLines = [];
    for (const line of input.items) {
      const qty = Math.floor(Number(line.quantity));
      if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
        throw new AppError(400, "Item quantity must be between 1 and 50");
      }
      const dbItem = db.prepare(
        `SELECT id, name, base_price_cents, is_available, is_sold_out, is_archived
           FROM menu_items WHERE id = ? AND tenant_id = ?`
      ).get(line.menuItemId, tenantId);
      if (!dbItem || dbItem.is_archived === 1) {
        throw new AppError(400, "Selected menu item is not available at this cafe");
      }
      if (dbItem.is_available !== 1 || dbItem.is_sold_out === 1) {
        throw new AppError(409, `"${dbItem.name}" is currently sold out or unavailable`);
      }
      let unitPrice = dbItem.base_price_cents;
      const customizations = [];
      if (Array.isArray(line.variantIds)) {
        for (const vId of line.variantIds) {
          const variant = db.prepare(
            "SELECT group_name, name, price_delta_cents FROM menu_item_variants WHERE id = ? AND menu_item_id = ? AND tenant_id = ?"
          ).get(vId, dbItem.id, tenantId);
          if (!variant) {
            throw new AppError(400, `Invalid variant selection for ${dbItem.name}`);
          }
          unitPrice += variant.price_delta_cents;
          customizations.push({
            type: "VARIANT",
            label: `${variant.group_name}: ${variant.name}`,
            priceDeltaCents: variant.price_delta_cents
          });
        }
      }
      if (Array.isArray(line.addonIds)) {
        for (const aId of line.addonIds) {
          const addon = db.prepare(
            "SELECT name, price_cents, is_available FROM menu_item_addons WHERE id = ? AND menu_item_id = ? AND tenant_id = ?"
          ).get(aId, dbItem.id, tenantId);
          if (!addon || addon.is_available !== 1) {
            throw new AppError(400, `Invalid or unavailable addon for ${dbItem.name}`);
          }
          unitPrice += addon.price_cents;
          customizations.push({
            type: "ADDON",
            label: addon.name,
            priceDeltaCents: addon.price_cents
          });
        }
      }
      subtotalCents += unitPrice * qty;
      preparedLines.push({
        menuItemId: dbItem.id,
        name: dbItem.name,
        quantity: qty,
        unitPriceCents: unitPrice,
        notes: (line.notes || "").slice(0, 200),
        customizations
      });
    }
    const taxCents = Math.round(subtotalCents * taxBps / 1e4);
    const feeCents = Math.round(subtotalCents * feeBps / 1e4);
    const totalCents = subtotalCents + taxCents + feeCents;
    const countRow = db.prepare("SELECT COUNT(*) as c FROM orders WHERE tenant_id = ?").get(tenantId);
    const orderNumber = `ORD-${1001 + countRow.c}`;
    const customerId = uuid();
    db.prepare(
      "INSERT INTO customer_profiles (id, tenant_id, name, phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(customerId, tenantId, guestName, (input.guestPhone || "").trim(), "", now);
    const orderId = uuid();
    db.prepare(
      `INSERT INTO orders (id, tenant_id, order_number, table_id, customer_id, guest_name, guest_phone, status, subtotal_cents, discount_cents, tax_cents, fee_cents, total_cents, special_instructions, idempotency_key, assigned_waiter_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'NEW', ?, 0, ?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(
      orderId,
      tenantId,
      orderNumber,
      tableRow.id,
      customerId,
      guestName,
      (input.guestPhone || "").trim(),
      subtotalCents,
      taxCents,
      feeCents,
      totalCents,
      (input.specialInstructions || "").trim().slice(0, 400),
      input.idempotencyKey.trim(),
      now,
      now
    );
    for (const line of preparedLines) {
      const oiId = uuid();
      db.prepare(
        `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, item_name_snapshot, quantity, unit_price_cents, item_status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
      ).run(oiId, tenantId, orderId, line.menuItemId, line.name, line.quantity, line.unitPriceCents, line.notes);
      for (const cust of line.customizations) {
        db.prepare(
          "INSERT INTO order_item_customizations (id, tenant_id, order_item_id, type, label, price_delta_cents) VALUES (?, ?, ?, ?, ?, ?)"
        ).run(uuid(), tenantId, oiId, cust.type, cust.label, cust.priceDeltaCents);
      }
    }
    db.prepare(
      "INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, NULL, ?, NULL, ?)"
    ).run(uuid(), tenantId, orderId, "NEW", now);
    const method = input.paymentMethod || "PAY_AT_COUNTER";
    const paymentStatus = method === "CARD_DEMO" ? "PAID" : "PENDING";
    db.prepare(
      "INSERT INTO payments (id, tenant_id, order_id, method, status, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(uuid(), tenantId, orderId, method, paymentStatus, totalCents, paymentStatus === "PAID" ? now : null);
    const summaryText = preparedLines.map((l) => `${l.quantity}x ${l.name}`).join(", ");
    db.prepare(
      "INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)"
    ).run(
      uuid(),
      tenantId,
      "CHEF",
      orderId,
      `New Order ${orderNumber}`,
      `Table ${tableRow.table_number}: ${summaryText}`,
      now
    );
    db.prepare(
      "INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)"
    ).run(
      uuid(),
      tenantId,
      "OWNER",
      orderId,
      `Order Placed (${orderNumber})`,
      `Table ${tableRow.table_number} \xB7 $${(totalCents / 100).toFixed(2)}`,
      now
    );
    return orderId;
  })();
  const fullOrder = getFullOrder(tenantId, createdOrderId);
  broadcastToTenant(tenantSlug, { type: "order:created", payload: fullOrder });
  return fullOrder;
}
function transitionOrderStatus(tenantId, tenantSlug, orderId, nextStatus, staff) {
  const db = getDb();
  db.transaction(() => {
    const current = db.prepare("SELECT id, order_number, status, table_id, assigned_waiter_id FROM orders WHERE id = ? AND tenant_id = ?").get(orderId, tenantId);
    if (!current) {
      throw new AppError(404, "Order not found for this cafe");
    }
    if (current.status === "ACCEPTED" && nextStatus === "ACCEPTED") {
      throw new AppError(409, "Order was already accepted by another kitchen member");
    }
    if (current.status === "ASSIGNED" && nextStatus === "ASSIGNED") {
      throw new AppError(409, "Order already claimed by another waiter");
    }
    if (!isValidOrderTransition(current.status, nextStatus, staff.role)) {
      throw new AppError(
        400,
        `Invalid transition from ${current.status} to ${nextStatus} for role ${staff.role}`
      );
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (current.status === "NEW" && nextStatus === "ACCEPTED") {
      const res = db.prepare("UPDATE orders SET status = 'ACCEPTED', updated_at = ? WHERE id = ? AND tenant_id = ? AND status = 'NEW'").run(now, orderId, tenantId);
      if (res.changes === 0) {
        throw new AppError(409, "Order was already accepted by another kitchen member");
      }
    } else if (current.status === "READY" && nextStatus === "ASSIGNED") {
      const res = db.prepare(
        "UPDATE orders SET status = 'ASSIGNED', assigned_waiter_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND status = 'READY' AND assigned_waiter_id IS NULL"
      ).run(staff.employeeId, now, orderId, tenantId);
      if (res.changes === 0) {
        throw new AppError(409, "Order already claimed by another waiter");
      }
    } else if (current.status === "ASSIGNED" && nextStatus === "READY") {
      db.prepare(
        "UPDATE orders SET status = 'READY', assigned_waiter_id = NULL, updated_at = ? WHERE id = ? AND tenant_id = ?"
      ).run(now, orderId, tenantId);
    } else {
      const res = db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND status = ?").run(nextStatus, now, orderId, tenantId, current.status);
      if (res.changes === 0) {
        throw new AppError(409, "Order status changed concurrently; please refresh");
      }
    }
    if (nextStatus === "PREPARING") {
      db.prepare("UPDATE order_items SET item_status = 'PREPARING' WHERE order_id = ? AND item_status = 'PENDING'").run(
        orderId
      );
    } else if (nextStatus === "READY") {
      db.prepare("UPDATE order_items SET item_status = 'READY' WHERE order_id = ?").run(orderId);
    } else if (nextStatus === "DELIVERED") {
      db.prepare("UPDATE payments SET status = 'PAID', paid_at = COALESCE(paid_at, ?) WHERE order_id = ? AND status = 'PENDING'").run(
        now,
        orderId
      );
    } else if (nextStatus === "CANCELLED") {
      db.prepare("UPDATE payments SET status = 'REFUNDED' WHERE order_id = ? AND status = 'PAID'").run(orderId);
    }
    db.prepare(
      "INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(uuid(), tenantId, orderId, current.status, nextStatus, staff.employeeId, now);
    db.prepare(
      "INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(
      uuid(),
      tenantId,
      staff.employeeId,
      `ORDER_${nextStatus}`,
      "ORDER",
      orderId,
      JSON.stringify({ from: current.status, to: nextStatus, orderNumber: current.order_number }),
      now
    );
    const tableRow = db.prepare("SELECT table_number FROM cafe_tables WHERE id = ?").get(current.table_id);
    if (nextStatus === "READY") {
      db.prepare(
        "INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)"
      ).run(
        uuid(),
        tenantId,
        "WAITER",
        orderId,
        `${current.order_number} Ready`,
        `Table ${tableRow.table_number} is ready for pickup at the kitchen pass.`,
        now
      );
    } else if (nextStatus === "DELIVERED" || nextStatus === "CANCELLED") {
      db.prepare(
        "INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)"
      ).run(
        uuid(),
        tenantId,
        "OWNER",
        orderId,
        `${current.order_number} ${nextStatus === "DELIVERED" ? "Delivered" : "Cancelled"}`,
        `Table ${tableRow.table_number} marked ${nextStatus.toLowerCase()} by ${staff.fullName}.`,
        now
      );
    }
  })();
  const updated = getFullOrder(tenantId, orderId);
  broadcastToTenant(tenantSlug, { type: "order:updated", payload: updated });
  return updated;
}
function updateOrderItemStatus(tenantId, tenantSlug, orderId, itemId, itemStatus, staff) {
  const db = getDb();
  const validStatuses = ["PENDING", "PREPARING", "READY"];
  if (!validStatuses.includes(itemStatus)) {
    throw new AppError(400, "Invalid item status");
  }
  const res = db.prepare("UPDATE order_items SET item_status = ? WHERE id = ? AND order_id = ? AND tenant_id = ?").run(itemStatus, itemId, orderId, tenantId);
  if (res.changes === 0) {
    throw new AppError(404, "Order item not found");
  }
  db.prepare(
    "INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    uuid(),
    tenantId,
    staff.employeeId,
    `ITEM_${itemStatus}`,
    "ORDER_ITEM",
    itemId,
    JSON.stringify({ orderId, itemStatus }),
    (/* @__PURE__ */ new Date()).toISOString()
  );
  const updated = getFullOrder(tenantId, orderId);
  broadcastToTenant(tenantSlug, { type: "order:updated", payload: updated });
  return updated;
}

// server/routes.ts
var uuid2 = () => crypto3.randomUUID();
function getTenantBySlug(slug) {
  const db = getDb();
  const row = db.prepare("SELECT id, slug, name, status FROM tenants WHERE slug = ? AND status = 'ACTIVE'").get(slug);
  return row || null;
}
function createApiRouter() {
  const router = Router();
  const authLimiter = createRateLimiter(30, 6e4);
  const orderLimiter = createRateLimiter(25, 6e4);
  router.get("/health", (_req, res) => {
    res.json({ ok: true, service: "CafeOS" });
  });
  router.get("/tenants", (_req, res) => {
    const db = getDb();
    const rows = db.prepare(
      `SELECT t.id, t.slug, t.name, cb.tagline, cb.logo_url, cb.cover_url,
                cb.primary_color, cb.secondary_color, cs.city
         FROM tenants t
         JOIN cafe_branding cb ON cb.tenant_id = t.id
         JOIN cafe_settings cs ON cs.tenant_id = t.id
         WHERE t.status = 'ACTIVE'
         ORDER BY t.created_at ASC`
    ).all();
    res.json(
      rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        city: r.city,
        tagline: r.tagline,
        logoUrl: r.logo_url,
        coverUrl: r.cover_url,
        primaryColor: r.primary_color,
        secondaryColor: r.secondary_color
      }))
    );
  });
  router.post("/tenants/onboard", authLimiter, (req, res) => {
    try {
      const { cafeName, city, ownerName, ownerEmail, ownerPassword, primaryColor, secondaryColor, tagline } = req.body || {};
      if (!cafeName || !ownerName || !ownerEmail || !ownerPassword || String(ownerPassword).length < 6) {
        return res.status(400).json({ error: "Cafe name, owner name, email, and a password (6+ chars) are required." });
      }
      const db = getDb();
      const baseSlug = String(cafeName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
      const slug = `${baseSlug || "cafe"}-${crypto3.randomBytes(2).toString("hex")}`;
      const existingEmail = db.prepare("SELECT id FROM users WHERE email = ?").get(String(ownerEmail).trim().toLowerCase());
      if (existingEmail) {
        return res.status(409).json({ error: "An account with that email already exists." });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const tenantId = uuid2();
      db.transaction(() => {
        db.prepare("INSERT INTO tenants (id, slug, name, status, created_at) VALUES (?, ?, ?, ?, ?)").run(
          tenantId,
          slug,
          String(cafeName).trim(),
          "ACTIVE",
          now
        );
        db.prepare(
          `INSERT INTO cafe_branding (tenant_id, app_name, tagline, logo_url, cover_url, primary_color, secondary_color)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          tenantId,
          String(cafeName).trim(),
          (tagline || "Specialty Coffee & Kitchen").trim(),
          "/src/assets/images/menu_latte_art_1796196726729.jpg",
          "/src/assets/images/cafe_hero_roast_ember_1796196726877.jpg",
          primaryColor || "#1E293B",
          secondaryColor || "#B45309"
        );
        db.prepare(
          `INSERT INTO cafe_settings (tenant_id, currency, tax_rate_bps, service_fee_bps, opening_hours, address, city, phone, email, maps_url, instagram_url, facebook_url)
           VALUES (?, 'USD', 825, 0, 'Mon-Sun 7:00 AM - 6:00 PM', '100 Main Street', ?, '(555) 010-2026', ?, 'https://maps.google.com', 'https://instagram.com', 'https://facebook.com')`
        ).run(tenantId, (city || "Austin, TX").trim(), String(ownerEmail).trim().toLowerCase());
        const ownerRole = db.prepare("SELECT id FROM roles WHERE code = 'OWNER'").get();
        const userId = uuid2();
        const empId = uuid2();
        db.prepare("INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)").run(
          userId,
          String(ownerEmail).trim().toLowerCase(),
          hashPassword(String(ownerPassword)),
          String(ownerName).trim(),
          now
        );
        db.prepare(
          "INSERT INTO employee_profiles (id, tenant_id, user_id, role_id, full_name, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
        ).run(empId, tenantId, userId, ownerRole.id, String(ownerName).trim(), now);
        for (let i = 1; i <= 5; i++) {
          const num = String(i).padStart(2, "0");
          db.prepare(
            "INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, 4, ?, 1)"
          ).run(uuid2(), tenantId, num, `${slug.slice(0, 3).toUpperCase()}-T${num}`, "Main Floor");
        }
        const catId = uuid2();
        db.prepare(
          "INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1, 1)"
        ).run(catId, tenantId, "Signature Drinks", "Espresso & specialty pours");
        const itemId = uuid2();
        db.prepare(
          `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
           VALUES (?, ?, ?, 'House Espresso Latte', 'Double shot espresso with velvety steamed milk.', 550, '/src/assets/images/menu_latte_art_1796196726729.jpg', 1, 0, 0, 1)`
        ).run(itemId, tenantId, catId);
        db.prepare(
          "INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, 140, ?, ?)"
        ).run(uuid2(), tenantId, itemId, "Default COGS", now);
      })();
      res.status(201).json({ slug, name: cafeName });
    } catch (err) {
      console.error("Onboard error:", err);
      res.status(500).json({ error: "Failed to onboard cafe" });
    }
  });
  router.get("/cafes/:slug/bootstrap", (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: "Cafe not found" });
    const db = getDb();
    const branding = db.prepare("SELECT * FROM cafe_branding WHERE tenant_id = ?").get(tenant.id);
    const settings = db.prepare("SELECT * FROM cafe_settings WHERE tenant_id = ?").get(tenant.id);
    const gallery = db.prepare("SELECT * FROM gallery_images WHERE tenant_id = ? ORDER BY sort_order ASC").all(tenant.id);
    const tables = db.prepare("SELECT * FROM cafe_tables WHERE tenant_id = ? AND is_active = 1 ORDER BY table_number ASC").all(tenant.id);
    const categories = db.prepare("SELECT * FROM menu_categories WHERE tenant_id = ? AND is_active = 1 ORDER BY sort_order ASC").all(tenant.id);
    const rawItems = db.prepare("SELECT * FROM menu_items WHERE tenant_id = ? AND is_archived = 0 ORDER BY sort_order ASC").all(tenant.id);
    const variants = db.prepare("SELECT * FROM menu_item_variants WHERE tenant_id = ?").all(tenant.id);
    const addons = db.prepare("SELECT * FROM menu_item_addons WHERE tenant_id = ?").all(tenant.id);
    res.json({
      tenant,
      branding: {
        tenantId: branding.tenant_id,
        appName: branding.app_name,
        tagline: branding.tagline,
        logoUrl: branding.logo_url,
        coverUrl: branding.cover_url,
        primaryColor: branding.primary_color,
        secondaryColor: branding.secondary_color
      },
      settings: {
        tenantId: settings.tenant_id,
        currency: settings.currency,
        taxRateBps: settings.tax_rate_bps,
        serviceFeeBps: settings.service_fee_bps,
        openingHours: settings.opening_hours,
        address: settings.address,
        city: settings.city,
        phone: settings.phone,
        email: settings.email,
        mapsUrl: settings.maps_url,
        instagramUrl: settings.instagram_url,
        facebookUrl: settings.facebook_url
      },
      gallery: gallery.map((g) => ({
        id: g.id,
        tenantId: g.tenant_id,
        imageUrl: g.image_url,
        caption: g.caption,
        sortOrder: g.sort_order
      })),
      tables: tables.map((t) => ({
        id: t.id,
        tenantId: t.tenant_id,
        tableNumber: t.table_number,
        qrCodeToken: t.qr_code_token,
        seats: t.seats,
        zone: t.zone,
        isActive: t.is_active === 1
      })),
      categories: categories.map((c) => ({
        id: c.id,
        tenantId: c.tenant_id,
        name: c.name,
        description: c.description,
        sortOrder: c.sort_order,
        isActive: c.is_active === 1
      })),
      items: rawItems.map((it) => ({
        id: it.id,
        tenantId: it.tenant_id,
        categoryId: it.category_id,
        name: it.name,
        description: it.description,
        basePriceCents: it.base_price_cents,
        imageUrl: it.image_url,
        isAvailable: it.is_available === 1,
        isSoldOut: it.is_sold_out === 1,
        isArchived: it.is_archived === 1,
        sortOrder: it.sort_order,
        variants: variants.filter((v) => v.menu_item_id === it.id).map((v) => ({
          id: v.id,
          tenantId: v.tenant_id,
          menuItemId: v.menu_item_id,
          groupName: v.group_name,
          name: v.name,
          priceDeltaCents: v.price_delta_cents,
          isDefault: v.is_default === 1
        })),
        addons: addons.filter((a) => a.menu_item_id === it.id).map((a) => ({
          id: a.id,
          tenantId: a.tenant_id,
          menuItemId: a.menu_item_id,
          name: a.name,
          priceCents: a.price_cents,
          isAvailable: a.is_available === 1
        }))
      }))
    });
  });
  router.post("/cafes/:slug/tables/validate", (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: "Cafe not found" });
    const { tableNumber, qrToken } = req.body || {};
    const db = getDb();
    let row;
    if (qrToken && String(qrToken).trim()) {
      row = db.prepare("SELECT * FROM cafe_tables WHERE tenant_id = ? AND qr_code_token = ? AND is_active = 1").get(tenant.id, String(qrToken).trim().toUpperCase());
    } else if (tableNumber && String(tableNumber).trim()) {
      const padded = String(tableNumber).trim().padStart(2, "0");
      row = db.prepare(
        "SELECT * FROM cafe_tables WHERE tenant_id = ? AND (table_number = ? OR table_number = ?) AND is_active = 1"
      ).get(tenant.id, String(tableNumber).trim(), padded);
    }
    if (!row) {
      return res.status(404).json({ error: "Table not found or inactive for this cafe." });
    }
    return res.json({
      id: row.id,
      tenantId: tenant.id,
      tableNumber: row.table_number,
      qrCodeToken: row.qr_code_token,
      seats: row.seats,
      zone: row.zone,
      isActive: true
    });
  });
  router.post("/cafes/:slug/orders", orderLimiter, (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: "Cafe not found" });
    try {
      const order = createAuthoritativeOrder(tenant.id, tenant.slug, req.body);
      return res.status(201).json(order);
    } catch (err) {
      if (err instanceof AppError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      console.error("Order creation failed:", err);
      return res.status(500).json({ error: "Unable to create order" });
    }
  });
  router.get("/cafes/:slug/orders/lookup", (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: "Cafe not found" });
    const numbersParam = String(req.query.numbers || "");
    const phoneParam = String(req.query.phone || "").trim();
    const db = getDb();
    let orderIds = [];
    if (numbersParam.trim()) {
      const nums = numbersParam.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 20);
      if (nums.length > 0) {
        const placeholders = nums.map(() => "?").join(",");
        orderIds = db.prepare(`SELECT id FROM orders WHERE tenant_id = ? AND order_number IN (${placeholders}) ORDER BY created_at DESC`).all(tenant.id, ...nums);
      }
    } else if (phoneParam.length >= 4) {
      orderIds = db.prepare("SELECT id FROM orders WHERE tenant_id = ? AND guest_phone = ? ORDER BY created_at DESC LIMIT 20").all(tenant.id, phoneParam);
    }
    const orders = orderIds.map((r) => getFullOrder(tenant.id, r.id)).filter((o) => o !== null);
    res.json(orders);
  });
  router.get("/cafes/:slug/orders/:orderNumber", (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: "Cafe not found" });
    const db = getDb();
    const row = db.prepare("SELECT id FROM orders WHERE tenant_id = ? AND order_number = ?").get(tenant.id, req.params.orderNumber.toUpperCase());
    if (!row) return res.status(404).json({ error: "Order not found" });
    const order = getFullOrder(tenant.id, row.id);
    return res.json(order);
  });
  router.post("/auth/login", authLimiter, (req, res) => {
    const { tenantSlug, email, password } = req.body || {};
    if (!tenantSlug || !email || !password) {
      return res.status(400).json({ error: "Cafe, email, and password are required" });
    }
    const tenant = getTenantBySlug(String(tenantSlug));
    if (!tenant) {
      return res.status(404).json({ error: "Cafe not found" });
    }
    const db = getDb();
    const row = db.prepare(
      `SELECT u.id as user_id, u.email, u.password_hash,
                ep.id as employee_id, ep.full_name, ep.is_active,
                r.code as role_code
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         JOIN roles r ON r.id = ep.role_id
         WHERE u.email = ? AND ep.tenant_id = ?`
    ).get(String(email).trim().toLowerCase(), tenant.id);
    if (!row || !verifyPassword(String(password), row.password_hash)) {
      return res.status(401).json({ error: "Invalid credentials for this cafe" });
    }
    if (row.is_active !== 1) {
      return res.status(403).json({ error: "Employee account is disabled" });
    }
    const token = createSessionToken({
      sub: row.user_id,
      employeeId: row.employee_id,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      role: row.role_code,
      email: row.email,
      fullName: row.full_name
    });
    res.json({
      token,
      employeeId: row.employee_id,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      email: row.email,
      fullName: row.full_name,
      role: row.role_code
    });
  });
  router.get(
    "/staff/:slug/orders",
    requireStaffAuth(["OWNER", "CHEF", "WAITER"]),
    (req, res) => {
      const status = typeof req.query.status === "string" ? req.query.status : void 0;
      const search = typeof req.query.search === "string" ? req.query.search : void 0;
      const orders = listTenantOrders(req.tenantId, { status, search, limit: 150 });
      res.json(orders);
    }
  );
  router.patch(
    "/staff/:slug/orders/:orderId/status",
    requireStaffAuth(["OWNER", "CHEF", "WAITER"]),
    (req, res) => {
      try {
        const nextStatus = req.body?.status;
        if (!nextStatus) return res.status(400).json({ error: "Target status is required" });
        const updated = transitionOrderStatus(
          req.tenantId,
          req.params.slug,
          req.params.orderId,
          nextStatus,
          req.staff
        );
        return res.json(updated);
      } catch (err) {
        if (err instanceof AppError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error("Status transition error:", err);
        return res.status(500).json({ error: "Failed to update order status" });
      }
    }
  );
  router.patch(
    "/staff/:slug/orders/:orderId/items/:itemId/status",
    requireStaffAuth(["OWNER", "CHEF"]),
    (req, res) => {
      try {
        const itemStatus = req.body?.itemStatus;
        const updated = updateOrderItemStatus(
          req.tenantId,
          req.params.slug,
          req.params.orderId,
          req.params.itemId,
          itemStatus,
          req.staff
        );
        return res.json(updated);
      } catch (err) {
        if (err instanceof AppError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: "Failed to update item status" });
      }
    }
  );
  router.get(
    "/staff/:slug/notifications",
    requireStaffAuth(["OWNER", "CHEF", "WAITER"]),
    (req, res) => {
      const db = getDb();
      const rows = db.prepare(
        `SELECT * FROM notifications
           WHERE tenant_id = ? AND (target_role = ? OR ? = 'OWNER')
           ORDER BY created_at DESC LIMIT 30`
      ).all(req.tenantId, req.staff.role, req.staff.role);
      res.json(
        rows.map((r) => ({
          id: r.id,
          tenantId: r.tenant_id,
          targetRole: r.target_role,
          targetOrderId: r.target_order_id,
          title: r.title,
          message: r.message,
          isRead: r.is_read === 1,
          createdAt: r.created_at
        }))
      );
    }
  );
  router.patch(
    "/staff/:slug/notifications/read",
    requireStaffAuth(["OWNER", "CHEF", "WAITER"]),
    (req, res) => {
      const db = getDb();
      db.prepare("UPDATE notifications SET is_read = 1 WHERE tenant_id = ? AND (target_role = ? OR ? = 'OWNER')").run(
        req.tenantId,
        req.staff.role,
        req.staff.role
      );
      res.json({ ok: true });
    }
  );
  router.get(
    "/admin/:slug/analytics",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const range = typeof req.query.range === "string" ? req.query.range : "30d";
      const from = typeof req.query.from === "string" ? req.query.from : void 0;
      const to = typeof req.query.to === "string" ? req.query.to : void 0;
      const analytics = computeTenantAnalytics(req.tenantId, range, from, to);
      res.json(analytics);
    }
  );
  router.get(
    "/admin/:slug/menu",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const db = getDb();
      const categories = db.prepare("SELECT * FROM menu_categories WHERE tenant_id = ? ORDER BY sort_order ASC").all(req.tenantId);
      const items = db.prepare(
        `SELECT mi.*, COALESCE(ic.unit_cogs_cents, 0) as unit_cogs_cents
           FROM menu_items mi
           LEFT JOIN inventory_costs ic ON ic.menu_item_id = mi.id AND ic.tenant_id = mi.tenant_id
           WHERE mi.tenant_id = ? AND mi.is_archived = 0
           ORDER BY mi.sort_order ASC`
      ).all(req.tenantId);
      const variants = db.prepare("SELECT * FROM menu_item_variants WHERE tenant_id = ?").all(req.tenantId);
      const addons = db.prepare("SELECT * FROM menu_item_addons WHERE tenant_id = ?").all(req.tenantId);
      res.json({
        categories: categories.map((c) => ({
          id: c.id,
          tenantId: c.tenant_id,
          name: c.name,
          description: c.description,
          sortOrder: c.sort_order,
          isActive: c.is_active === 1
        })),
        items: items.map((it) => ({
          id: it.id,
          tenantId: it.tenant_id,
          categoryId: it.category_id,
          name: it.name,
          description: it.description,
          basePriceCents: it.base_price_cents,
          imageUrl: it.image_url,
          isAvailable: it.is_available === 1,
          isSoldOut: it.is_sold_out === 1,
          isArchived: it.is_archived === 1,
          sortOrder: it.sort_order,
          unitCogsCents: it.unit_cogs_cents,
          variants: variants.filter((v) => v.menu_item_id === it.id).map((v) => ({
            id: v.id,
            tenantId: v.tenant_id,
            menuItemId: v.menu_item_id,
            groupName: v.group_name,
            name: v.name,
            priceDeltaCents: v.price_delta_cents,
            isDefault: v.is_default === 1
          })),
          addons: addons.filter((a) => a.menu_item_id === it.id).map((a) => ({
            id: a.id,
            tenantId: a.tenant_id,
            menuItemId: a.menu_item_id,
            name: a.name,
            priceCents: a.price_cents,
            isAvailable: a.is_available === 1
          }))
        }))
      });
    }
  );
  router.post(
    "/admin/:slug/categories",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { name, description } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: "Category name is required" });
      }
      const db = getDb();
      const countRow = db.prepare("SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM menu_categories WHERE tenant_id = ?").get(req.tenantId);
      const id = uuid2();
      db.prepare(
        "INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)"
      ).run(id, req.tenantId, String(name).trim(), String(description || "").trim(), countRow.maxOrder + 1);
      broadcastToTenant(req.params.slug, { type: "menu:updated", payload: {} });
      res.status(201).json({ id, name: String(name).trim() });
    }
  );
  router.patch(
    "/admin/:slug/categories/:id",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { name, description, sortOrder, isActive } = req.body || {};
      const db = getDb();
      db.prepare(
        `UPDATE menu_categories
         SET name = COALESCE(?, name),
             description = COALESCE(?, description),
             sort_order = COALESCE(?, sort_order),
             is_active = COALESCE(?, is_active)
         WHERE id = ? AND tenant_id = ?`
      ).run(
        name ?? null,
        description ?? null,
        sortOrder ?? null,
        typeof isActive === "boolean" ? isActive ? 1 : 0 : null,
        req.params.id,
        req.tenantId
      );
      broadcastToTenant(req.params.slug, { type: "menu:updated", payload: {} });
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/:slug/items",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { categoryId, name, description, basePriceCents, unitCogsCents, imageUrl, variants, addons } = req.body || {};
      if (!categoryId || !name || typeof basePriceCents !== "number" || basePriceCents < 0) {
        return res.status(400).json({ error: "Category, name, and valid price are required" });
      }
      const db = getDb();
      const catCheck = db.prepare("SELECT id FROM menu_categories WHERE id = ? AND tenant_id = ?").get(categoryId, req.tenantId);
      if (!catCheck) return res.status(400).json({ error: "Invalid category for this cafe" });
      const id = uuid2();
      const now = (/* @__PURE__ */ new Date()).toISOString();
      db.transaction(() => {
        const maxRow = db.prepare("SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM menu_items WHERE tenant_id = ?").get(req.tenantId);
        db.prepare(
          `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?)`
        ).run(
          id,
          req.tenantId,
          categoryId,
          String(name).trim(),
          String(description || "").trim(),
          Math.round(basePriceCents),
          String(imageUrl || "").trim(),
          maxRow.maxOrder + 1
        );
        db.prepare(
          "INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
        ).run(uuid2(), req.tenantId, id, Math.max(0, Math.round(unitCogsCents || 0)), "Configured by owner", now);
        if (Array.isArray(variants)) {
          for (const v of variants) {
            db.prepare(
              "INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)"
            ).run(
              uuid2(),
              req.tenantId,
              id,
              v.groupName || "Size",
              v.name,
              Math.round(v.priceDeltaCents || 0),
              v.isDefault ? 1 : 0
            );
          }
        }
        if (Array.isArray(addons)) {
          for (const a of addons) {
            db.prepare(
              "INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)"
            ).run(uuid2(), req.tenantId, id, a.name, Math.round(a.priceCents || 0));
          }
        }
      })();
      broadcastToTenant(req.params.slug, { type: "menu:updated", payload: {} });
      res.status(201).json({ id });
    }
  );
  router.patch(
    "/admin/:slug/items/:id",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const {
        categoryId,
        name,
        description,
        basePriceCents,
        unitCogsCents,
        imageUrl,
        isAvailable,
        isSoldOut,
        isArchived,
        sortOrder
      } = req.body || {};
      const db = getDb();
      const now = (/* @__PURE__ */ new Date()).toISOString();
      db.transaction(() => {
        db.prepare(
          `UPDATE menu_items
           SET category_id = COALESCE(?, category_id),
               name = COALESCE(?, name),
               description = COALESCE(?, description),
               base_price_cents = COALESCE(?, base_price_cents),
               image_url = COALESCE(?, image_url),
               is_available = COALESCE(?, is_available),
               is_sold_out = COALESCE(?, is_sold_out),
               is_archived = COALESCE(?, is_archived),
               sort_order = COALESCE(?, sort_order)
           WHERE id = ? AND tenant_id = ?`
        ).run(
          categoryId ?? null,
          name ?? null,
          description ?? null,
          typeof basePriceCents === "number" ? Math.round(basePriceCents) : null,
          imageUrl ?? null,
          typeof isAvailable === "boolean" ? isAvailable ? 1 : 0 : null,
          typeof isSoldOut === "boolean" ? isSoldOut ? 1 : 0 : null,
          typeof isArchived === "boolean" ? isArchived ? 1 : 0 : null,
          typeof sortOrder === "number" ? sortOrder : null,
          req.params.id,
          req.tenantId
        );
        if (typeof unitCogsCents === "number") {
          db.prepare(
            `INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at)
             VALUES (?, ?, ?, ?, 'Updated by owner', ?)
             ON CONFLICT(tenant_id, menu_item_id) DO UPDATE SET unit_cogs_cents = excluded.unit_cogs_cents, updated_at = excluded.updated_at`
          ).run(uuid2(), req.tenantId, req.params.id, Math.max(0, Math.round(unitCogsCents)), now);
        }
      })();
      broadcastToTenant(req.params.slug, { type: "menu:updated", payload: {} });
      res.json({ ok: true });
    }
  );
  router.get(
    "/admin/:slug/expenses",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const db = getDb();
      const rows = db.prepare("SELECT * FROM expenses WHERE tenant_id = ? ORDER BY expense_date DESC, created_at DESC").all(req.tenantId);
      res.json(
        rows.map((r) => ({
          id: r.id,
          tenantId: r.tenant_id,
          category: r.category,
          description: r.description,
          amountCents: r.amount_cents,
          expenseDate: r.expense_date,
          createdAt: r.created_at
        }))
      );
    }
  );
  router.post(
    "/admin/:slug/expenses",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { category, description, amountCents, expenseDate } = req.body || {};
      if (!category || !description || typeof amountCents !== "number" || amountCents <= 0) {
        return res.status(400).json({ error: "Category, description, and positive amount are required" });
      }
      const db = getDb();
      const id = uuid2();
      const dateStr = (expenseDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)).slice(0, 10);
      db.prepare(
        "INSERT INTO expenses (id, tenant_id, category, description, amount_cents, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(id, req.tenantId, String(category).trim(), String(description).trim(), Math.round(amountCents), dateStr, (/* @__PURE__ */ new Date()).toISOString());
      res.status(201).json({ id });
    }
  );
  router.delete(
    "/admin/:slug/expenses/:id",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const db = getDb();
      db.prepare("DELETE FROM expenses WHERE id = ? AND tenant_id = ?").run(req.params.id, req.tenantId);
      res.json({ ok: true });
    }
  );
  router.patch(
    "/admin/:slug/cafe",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { branding, settings, gallery } = req.body || {};
      const db = getDb();
      db.transaction(() => {
        if (branding) {
          db.prepare(
            `UPDATE cafe_branding
             SET app_name = COALESCE(?, app_name),
                 tagline = COALESCE(?, tagline),
                 logo_url = COALESCE(?, logo_url),
                 cover_url = COALESCE(?, cover_url),
                 primary_color = COALESCE(?, primary_color),
                 secondary_color = COALESCE(?, secondary_color)
             WHERE tenant_id = ?`
          ).run(
            branding.appName ?? null,
            branding.tagline ?? null,
            branding.logoUrl ?? null,
            branding.coverUrl ?? null,
            branding.primaryColor ?? null,
            branding.secondaryColor ?? null,
            req.tenantId
          );
          if (branding.appName) {
            db.prepare("UPDATE tenants SET name = ? WHERE id = ?").run(branding.appName, req.tenantId);
          }
        }
        if (settings) {
          db.prepare(
            `UPDATE cafe_settings
             SET currency = COALESCE(?, currency),
                 tax_rate_bps = COALESCE(?, tax_rate_bps),
                 service_fee_bps = COALESCE(?, service_fee_bps),
                 opening_hours = COALESCE(?, opening_hours),
                 address = COALESCE(?, address),
                 city = COALESCE(?, city),
                 phone = COALESCE(?, phone),
                 email = COALESCE(?, email),
                 maps_url = COALESCE(?, maps_url),
                 instagram_url = COALESCE(?, instagram_url),
                 facebook_url = COALESCE(?, facebook_url)
             WHERE tenant_id = ?`
          ).run(
            settings.currency ?? null,
            typeof settings.taxRateBps === "number" ? settings.taxRateBps : null,
            typeof settings.serviceFeeBps === "number" ? settings.serviceFeeBps : null,
            settings.openingHours ?? null,
            settings.address ?? null,
            settings.city ?? null,
            settings.phone ?? null,
            settings.email ?? null,
            settings.mapsUrl ?? null,
            settings.instagramUrl ?? null,
            settings.facebookUrl ?? null,
            req.tenantId
          );
        }
        if (Array.isArray(gallery)) {
          db.prepare("DELETE FROM gallery_images WHERE tenant_id = ?").run(req.tenantId);
          gallery.forEach((g, idx) => {
            if (g.imageUrl) {
              db.prepare(
                "INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, ?)"
              ).run(uuid2(), req.tenantId, g.imageUrl, g.caption || "", idx + 1);
            }
          });
        }
      })();
      broadcastToTenant(req.params.slug, { type: "cafe:updated", payload: {} });
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/:slug/tables",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { tableNumber, seats, zone } = req.body || {};
      if (!tableNumber || !String(tableNumber).trim()) {
        return res.status(400).json({ error: "Table number is required" });
      }
      const db = getDb();
      const num = String(tableNumber).trim().padStart(2, "0");
      const token = `${req.params.slug.slice(0, 2).toUpperCase()}-T${num}-${crypto3.randomBytes(2).toString("hex").toUpperCase()}`;
      const id = uuid2();
      try {
        db.prepare(
          "INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)"
        ).run(id, req.tenantId, num, token, Number(seats) || 2, String(zone || "Main Dining"));
        res.status(201).json({ id, tableNumber: num, qrCodeToken: token });
      } catch {
        res.status(409).json({ error: `Table ${num} already exists` });
      }
    }
  );
  router.patch(
    "/admin/:slug/tables/:id",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { seats, zone, isActive } = req.body || {};
      const db = getDb();
      db.prepare(
        `UPDATE cafe_tables
         SET seats = COALESCE(?, seats),
             zone = COALESCE(?, zone),
             is_active = COALESCE(?, is_active)
         WHERE id = ? AND tenant_id = ?`
      ).run(
        typeof seats === "number" ? seats : null,
        zone ?? null,
        typeof isActive === "boolean" ? isActive ? 1 : 0 : null,
        req.params.id,
        req.tenantId
      );
      res.json({ ok: true });
    }
  );
  router.get(
    "/admin/:slug/employees",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const db = getDb();
      const employees = db.prepare(
        `SELECT ep.id, ep.tenant_id, ep.user_id, u.email, r.code as role, ep.full_name, ep.is_active, ep.created_at
           FROM employee_profiles ep
           JOIN users u ON u.id = ep.user_id
           JOIN roles r ON r.id = ep.role_id
           WHERE ep.tenant_id = ?
           ORDER BY ep.created_at ASC`
      ).all(req.tenantId);
      const logs = db.prepare(
        `SELECT eal.*, ep.full_name as employee_name
           FROM employee_activity_logs eal
           JOIN employee_profiles ep ON ep.id = eal.employee_id
           WHERE eal.tenant_id = ?
           ORDER BY eal.created_at DESC LIMIT 40`
      ).all(req.tenantId);
      res.json({
        employees: employees.map((e) => ({
          id: e.id,
          tenantId: e.tenant_id,
          userId: e.user_id,
          email: e.email,
          role: e.role,
          fullName: e.full_name,
          isActive: e.is_active === 1,
          createdAt: e.created_at
        })),
        activityLogs: logs.map((l) => ({
          id: l.id,
          tenantId: l.tenant_id,
          employeeId: l.employee_id,
          employeeName: l.employee_name,
          action: l.action,
          entityType: l.entity_type,
          entityId: l.entity_id,
          metadataJson: l.metadata_json,
          createdAt: l.created_at
        }))
      });
    }
  );
  router.post(
    "/admin/:slug/employees",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { fullName, email, password, role } = req.body || {};
      if (!fullName || !email || !password || !["OWNER", "CHEF", "WAITER"].includes(role)) {
        return res.status(400).json({ error: "Full name, email, password, and valid role are required" });
      }
      const db = getDb();
      const cleanEmail = String(email).trim().toLowerCase();
      const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
      if (existing) {
        return res.status(409).json({ error: "An account with this email already exists" });
      }
      const roleRow = db.prepare("SELECT id FROM roles WHERE code = ?").get(role);
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const userId = uuid2();
      const empId = uuid2();
      db.transaction(() => {
        db.prepare("INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)").run(
          userId,
          cleanEmail,
          hashPassword(String(password)),
          String(fullName).trim(),
          now
        );
        db.prepare(
          "INSERT INTO employee_profiles (id, tenant_id, user_id, role_id, full_name, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
        ).run(empId, req.tenantId, userId, roleRow.id, String(fullName).trim(), now);
        db.prepare(
          "INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          uuid2(),
          req.tenantId,
          req.staff.employeeId,
          "EMPLOYEE_CREATED",
          "EMPLOYEE",
          empId,
          JSON.stringify({ fullName, role }),
          now
        );
      })();
      res.status(201).json({ id: empId });
    }
  );
  router.patch(
    "/admin/:slug/employees/:id",
    requireStaffAuth(["OWNER"]),
    (req, res) => {
      const { isActive, role, newPassword } = req.body || {};
      const db = getDb();
      const emp = db.prepare("SELECT id, user_id FROM employee_profiles WHERE id = ? AND tenant_id = ?").get(req.params.id, req.tenantId);
      if (!emp) return res.status(404).json({ error: "Employee not found" });
      const now = (/* @__PURE__ */ new Date()).toISOString();
      db.transaction(() => {
        if (typeof isActive === "boolean") {
          db.prepare("UPDATE employee_profiles SET is_active = ? WHERE id = ? AND tenant_id = ?").run(
            isActive ? 1 : 0,
            emp.id,
            req.tenantId
          );
        }
        if (role && ["OWNER", "CHEF", "WAITER"].includes(role)) {
          const roleRow = db.prepare("SELECT id FROM roles WHERE code = ?").get(role);
          db.prepare("UPDATE employee_profiles SET role_id = ? WHERE id = ? AND tenant_id = ?").run(
            roleRow.id,
            emp.id,
            req.tenantId
          );
        }
        if (newPassword && String(newPassword).length >= 6) {
          db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
            hashPassword(String(newPassword)),
            emp.user_id
          );
        }
        db.prepare(
          "INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          uuid2(),
          req.tenantId,
          req.staff.employeeId,
          newPassword ? "EMPLOYEE_ACCESS_RESET" : "EMPLOYEE_UPDATED",
          "EMPLOYEE",
          emp.id,
          JSON.stringify({ isActive, role, passwordReset: Boolean(newPassword) }),
          now
        );
      })();
      res.json({ ok: true });
    }
  );
  return router;
}

// server/seed.ts
import crypto4 from "node:crypto";
var uuid3 = () => crypto4.randomUUID();
function isoDaysAgo(daysAgo, hour = 10, minute = 0) {
  const d = /* @__PURE__ */ new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}
function isoMinutesAgo(minutesAgo) {
  const d = new Date(Date.now() - minutesAgo * 6e4);
  return d.toISOString();
}
function dateOnlyDaysAgo(daysAgo) {
  const d = /* @__PURE__ */ new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}
function seedIfEmpty() {
  const db = getDb();
  const existing = db.prepare("SELECT COUNT(*) as c FROM tenants").get();
  if (existing.c > 0) return;
  const seedTx = db.transaction(() => {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const roleOwnerId = uuid3();
    const roleChefId = uuid3();
    const roleWaiterId = uuid3();
    db.prepare("INSERT INTO roles (id, code) VALUES (?, ?)").run(roleOwnerId, "OWNER");
    db.prepare("INSERT INTO roles (id, code) VALUES (?, ?)").run(roleChefId, "CHEF");
    db.prepare("INSERT INTO roles (id, code) VALUES (?, ?)").run(roleWaiterId, "WAITER");
    const demoPassHash = hashPassword("CafeOS!2026");
    const createUserAndEmployee = (tenantId, email, fullName, roleId) => {
      const userId = uuid3();
      const empId = uuid3();
      db.prepare(
        "INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)"
      ).run(userId, email, demoPassHash, fullName, now);
      db.prepare(
        "INSERT INTO employee_profiles (id, tenant_id, user_id, role_id, full_name, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
      ).run(empId, tenantId, userId, roleId, fullName, now);
      return empId;
    };
    const t1 = uuid3();
    db.prepare("INSERT INTO tenants (id, slug, name, status, created_at) VALUES (?, ?, ?, ?, ?)").run(
      t1,
      "roast-ember",
      "Roast & Ember",
      "ACTIVE",
      now
    );
    db.prepare(
      `INSERT INTO cafe_branding (tenant_id, app_name, tagline, logo_url, cover_url, primary_color, secondary_color)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t1,
      "Roast & Ember",
      "Small-Batch Roastery & Sourdough Bakehouse",
      "/src/assets/images/menu_latte_art_1796196726729.jpg",
      "/src/assets/images/cafe_hero_roast_ember_1796196726877.jpg",
      "#292524",
      "#B45309"
    );
    db.prepare(
      `INSERT INTO cafe_settings (tenant_id, currency, tax_rate_bps, service_fee_bps, opening_hours, address, city, phone, email, maps_url, instagram_url, facebook_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t1,
      "USD",
      850,
      0,
      "Mon-Fri 7:00 AM - 6:00 PM \xB7 Sat-Sun 8:00 AM - 5:00 PM",
      "418 NW 11th Ave, Pearl District",
      "Portland, OR 97209",
      "(503) 555-0148",
      "hello@roastember.com",
      "https://maps.google.com/?q=418+NW+11th+Ave+Portland+OR",
      "https://instagram.com/roastandemberpdx",
      "https://facebook.com/roastandemberpdx"
    );
    const t1Owner = createUserAndEmployee(t1, "owner@roastember.com", "Elena Vance", roleOwnerId);
    const t1Chef1 = createUserAndEmployee(t1, "chef1@roastember.com", "Marco Rossi", roleChefId);
    createUserAndEmployee(t1, "chef2@roastember.com", "Sora Takahashi", roleChefId);
    const t1Waiter1 = createUserAndEmployee(t1, "waiter1@roastember.com", "Liam Brooks", roleWaiterId);
    createUserAndEmployee(t1, "waiter2@roastember.com", "Maya Chen", roleWaiterId);
    const t1Gallery = [
      { url: "/src/assets/images/cafe_hero_roast_ember_1796196726877.jpg", cap: "Our sunlit travertine espresso bar & roastery" },
      { url: "/src/assets/images/menu_latte_art_1796196726729.jpg", cap: "Single-origin microfoam pours roasted in-house" },
      { url: "/src/assets/images/menu_chocolate_croissant_1796196726410.jpg", cap: "72-hour laminated Valrhona pain au chocolat" },
      { url: "/src/assets/images/menu_avocado_tartine_1796196727020.jpg", cap: "Organic country sourdough tartines served all day" }
    ];
    t1Gallery.forEach((g, idx) => {
      db.prepare("INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, ?)").run(
        uuid3(),
        t1,
        g.url,
        g.cap,
        idx + 1
      );
    });
    const t1Tables = [
      { id: uuid3(), num: "01", token: "RE-T01", seats: 2, zone: "Window Bar" },
      { id: uuid3(), num: "02", token: "RE-T02", seats: 2, zone: "Window Bar" },
      { id: uuid3(), num: "03", token: "RE-T03", seats: 4, zone: "Main Dining" },
      { id: uuid3(), num: "04", token: "RE-T04", seats: 4, zone: "Main Dining" },
      { id: uuid3(), num: "05", token: "RE-T05", seats: 4, zone: "Roastery Alcove" },
      { id: uuid3(), num: "06", token: "RE-T06", seats: 6, zone: "Courtyard Patio" }
    ];
    for (const tb of t1Tables) {
      db.prepare(
        "INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)"
      ).run(tb.id, t1, tb.num, tb.token, tb.seats, tb.zone);
    }
    const catEspresso = uuid3();
    const catMatcha = uuid3();
    const catBakery = uuid3();
    const catKitchen = uuid3();
    db.prepare("INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)").run(
      catEspresso,
      t1,
      "Espresso & Coffee",
      "Single-origin espresso & slow pour-overs",
      1
    );
    db.prepare("INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)").run(
      catMatcha,
      t1,
      "Matcha & Botanicals",
      "Ceremonial Uji matcha & house-steeped teas",
      2
    );
    db.prepare("INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)").run(
      catBakery,
      t1,
      "Artisan Bakery",
      "Naturally leavened viennoiserie baked at 5 AM",
      3
    );
    db.prepare("INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)").run(
      catKitchen,
      t1,
      "All-Day Tartines",
      "Savory plates on stone-milled sourdough",
      4
    );
    const itemsData = [
      {
        id: uuid3(),
        cat: catEspresso,
        name: "Coffee Latte",
        desc: "Velvety double ristretto over textured local milk with subtle caramel & toasted hazelnut notes.",
        price: 550,
        cogs: 145,
        img: "/src/assets/images/menu_latte_art_1796196726729.jpg",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: true
      },
      {
        id: uuid3(),
        cat: catEspresso,
        name: "Honey Cardamom Cortado",
        desc: "Equal parts washed Ethiopian espresso and steamed whole milk infused with crushed green cardamom.",
        price: 525,
        cogs: 135,
        img: "/src/assets/images/menu_latte_art_1796196726729.jpg",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: true
      },
      {
        id: uuid3(),
        cat: catEspresso,
        name: "Kyoto Slow Cold Brew",
        desc: "18-hour cold-extracted Colombian single origin served over hand-carved crystal ice.",
        price: 575,
        cogs: 120,
        img: "",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: true
      },
      {
        id: uuid3(),
        cat: catEspresso,
        name: "Single-Origin V60 Pour Over",
        desc: "Hand-poured Gesha micro-lot with jasmine, bergamot, and white peach clarity.",
        price: 675,
        cogs: 195,
        img: "",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: false
      },
      {
        id: uuid3(),
        cat: catMatcha,
        name: "Ceremonial Iced Matcha",
        desc: "First-harvest Uji matcha hand-whisked to order over silky barista oat milk.",
        price: 625,
        cogs: 185,
        img: "/src/assets/images/menu_iced_matcha_1796196726929.jpg",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: true
      },
      {
        id: uuid3(),
        cat: catMatcha,
        name: "Spiced Masala Chai Fog",
        desc: "House-simmered Assam black tea with fresh ginger root, star anise, and vanilla microfoam.",
        price: 550,
        cogs: 130,
        img: "",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: true
      },
      {
        id: uuid3(),
        cat: catBakery,
        name: "Chocolate Croissant",
        desc: "Crisp honeycomb-layered croissant wrapped around two batons of 70% dark Valrhona chocolate.",
        price: 525,
        cogs: 165,
        img: "/src/assets/images/menu_chocolate_croissant_1796196726410.jpg",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: false
      },
      {
        id: uuid3(),
        cat: catBakery,
        name: "Brown Butter Kouign-Amann",
        desc: "Caramelized Breton pastry laminated with cultured Normandy butter and Maldon sea salt.",
        price: 500,
        cogs: 150,
        img: "",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: false
      },
      {
        id: uuid3(),
        cat: catBakery,
        name: "Pistachio Rosewater Bostock",
        desc: "Twice-baked brioche soaked in orange blossom syrup with roasted Sicilian pistachio frangipane.",
        price: 575,
        cogs: 190,
        img: "",
        soldOut: 1,
        avail: 1,
        // Marked sold out so customers see availability state!
        hasDrinkMods: false
      },
      {
        id: uuid3(),
        cat: catKitchen,
        name: "Sourdough Avocado Tartine",
        desc: "Thick-cut country levain, crushed Hass avocado, shaved watermelon radish, sesame & flaky salt.",
        price: 1350,
        cogs: 420,
        img: "/src/assets/images/menu_avocado_tartine_1796196727020.jpg",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: false
      },
      {
        id: uuid3(),
        cat: catKitchen,
        name: "Soft-Scrambled Brioche Roll",
        desc: "Pasture-raised eggs folded with chives, aged white cheddar, and caramelized shallots.",
        price: 1250,
        cogs: 390,
        img: "",
        soldOut: 0,
        avail: 1,
        hasDrinkMods: false
      }
    ];
    const itemIds = {};
    itemsData.forEach((it, idx) => {
      itemIds[it.name] = it.id;
      db.prepare(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(it.id, t1, it.cat, it.name, it.desc, it.price, it.img, it.avail, it.soldOut, idx + 1);
      db.prepare(
        "INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(uuid3(), t1, it.id, it.cogs, "Standard recipe COGS", now);
      if (it.hasDrinkMods) {
        db.prepare("INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
          uuid3(),
          t1,
          it.id,
          "Size",
          "Regular (12 oz)",
          0,
          1
        );
        db.prepare("INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
          uuid3(),
          t1,
          it.id,
          "Size",
          "Large (16 oz)",
          100,
          0
        );
        db.prepare("INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
          uuid3(),
          t1,
          it.id,
          "Milk",
          "Whole Pasture Milk",
          0,
          1
        );
        db.prepare("INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
          uuid3(),
          t1,
          it.id,
          "Milk",
          "Barista Oat Milk",
          75,
          0
        );
        db.prepare("INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
          uuid3(),
          t1,
          it.id,
          "Milk",
          "Organic Almond Milk",
          75,
          0
        );
        db.prepare("INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)").run(
          uuid3(),
          t1,
          it.id,
          "Extra Espresso Shot",
          150
        );
        db.prepare("INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)").run(
          uuid3(),
          t1,
          it.id,
          "Madagascar Vanilla Syrup",
          75
        );
      } else if (it.cat === catKitchen) {
        db.prepare("INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)").run(
          uuid3(),
          t1,
          it.id,
          "Poached Pasture Egg",
          250
        );
        db.prepare("INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)").run(
          uuid3(),
          t1,
          it.id,
          "Smoked Chili Crisp",
          100
        );
      } else {
        db.prepare("INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)").run(
          uuid3(),
          t1,
          it.id,
          "Warm Pastry Service",
          0
        );
      }
    });
    let ordSeq = 1001;
    const insertSeedOrder = (opts) => {
      const orderId = uuid3();
      const orderNumber = `ORD-${ordSeq++}`;
      const custId = uuid3();
      db.prepare("INSERT INTO customer_profiles (id, tenant_id, name, phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
        custId,
        t1,
        opts.guestName,
        opts.guestPhone,
        "",
        opts.createdAt
      );
      let subtotal = 0;
      for (const l of opts.lines) {
        subtotal += (l.unitPrice + (l.modPrice || 0)) * l.qty;
      }
      const tax = Math.round(subtotal * 0.085);
      const total = subtotal + tax;
      db.prepare(
        `INSERT INTO orders (id, tenant_id, order_number, table_id, customer_id, guest_name, guest_phone, status, subtotal_cents, discount_cents, tax_cents, fee_cents, total_cents, special_instructions, idempotency_key, assigned_waiter_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        t1,
        orderNumber,
        t1Tables[opts.tableIdx].id,
        custId,
        opts.guestName,
        opts.guestPhone,
        opts.status,
        subtotal,
        tax,
        total,
        opts.instructions || "",
        `seed-${orderNumber}`,
        opts.assignedWaiter || null,
        opts.createdAt,
        opts.createdAt
      );
      for (const l of opts.lines) {
        const oiId = uuid3();
        const itemStatus = opts.status === "DELIVERED" || opts.status === "READY" || opts.status === "ASSIGNED" ? "READY" : opts.status === "PREPARING" ? "PREPARING" : "PENDING";
        db.prepare(
          `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, item_name_snapshot, quantity, unit_price_cents, item_status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')`
        ).run(oiId, t1, orderId, itemIds[l.name], l.name, l.qty, l.unitPrice + (l.modPrice || 0), itemStatus);
        if (l.modLabel) {
          db.prepare(
            "INSERT INTO order_item_customizations (id, tenant_id, order_item_id, type, label, price_delta_cents) VALUES (?, ?, ?, ?, ?, ?)"
          ).run(uuid3(), t1, oiId, "VARIANT", l.modLabel, l.modPrice || 0);
        }
      }
      db.prepare(
        "INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, NULL, ?, NULL, ?)"
      ).run(uuid3(), t1, orderId, "NEW", opts.createdAt);
      if (opts.status !== "NEW") {
        db.prepare(
          "INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).run(uuid3(), t1, orderId, "NEW", opts.status, t1Chef1, opts.createdAt);
      }
      db.prepare(
        "INSERT INTO payments (id, tenant_id, order_id, method, status, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(
        uuid3(),
        t1,
        orderId,
        "CARD_DEMO",
        opts.status === "CANCELLED" ? "REFUNDED" : "PAID",
        total,
        opts.createdAt
      );
    };
    insertSeedOrder({
      tableIdx: 4,
      guestName: "Claire Bennett",
      guestPhone: "503-555-0191",
      status: "NEW",
      createdAt: isoMinutesAgo(3),
      instructions: "Extra hot please, oat milk on the latte.",
      lines: [
        { name: "Coffee Latte", qty: 2, unitPrice: 550, modLabel: "Barista Oat Milk", modPrice: 75 },
        { name: "Chocolate Croissant", qty: 1, unitPrice: 525 }
      ]
    });
    insertSeedOrder({
      tableIdx: 1,
      guestName: "Devon Park",
      guestPhone: "503-555-0182",
      status: "PREPARING",
      createdAt: isoMinutesAgo(9),
      instructions: "Allergy note: no sesame on tartine.",
      lines: [
        { name: "Sourdough Avocado Tartine", qty: 1, unitPrice: 1350 },
        { name: "Ceremonial Iced Matcha", qty: 1, unitPrice: 625, modLabel: "Barista Oat Milk", modPrice: 75 }
      ]
    });
    insertSeedOrder({
      tableIdx: 2,
      guestName: "Hannah Sterling",
      guestPhone: "503-555-0133",
      status: "READY",
      createdAt: isoMinutesAgo(14),
      lines: [
        { name: "Honey Cardamom Cortado", qty: 2, unitPrice: 525 },
        { name: "Brown Butter Kouign-Amann", qty: 2, unitPrice: 500 }
      ]
    });
    insertSeedOrder({
      tableIdx: 0,
      guestName: "Noah Alvarez",
      guestPhone: "503-555-0144",
      status: "DELIVERED",
      assignedWaiter: t1Waiter1,
      createdAt: isoDaysAgo(0, 8, 25),
      lines: [
        { name: "Coffee Latte", qty: 2, unitPrice: 550 },
        { name: "Sourdough Avocado Tartine", qty: 1, unitPrice: 1350 }
      ]
    });
    insertSeedOrder({
      tableIdx: 3,
      guestName: "Sophia Patel",
      guestPhone: "503-555-0155",
      status: "DELIVERED",
      assignedWaiter: t1Waiter1,
      createdAt: isoDaysAgo(0, 9, 40),
      lines: [
        { name: "Ceremonial Iced Matcha", qty: 2, unitPrice: 625, modLabel: "Barista Oat Milk", modPrice: 75 },
        { name: "Chocolate Croissant", qty: 2, unitPrice: 525 },
        { name: "Soft-Scrambled Brioche Roll", qty: 1, unitPrice: 1250 }
      ]
    });
    const historicalSpread = [
      { days: 1, hr: 8, name: "Lucas Grant", lines: [{ name: "Coffee Latte", qty: 3, unitPrice: 550 }, { name: "Chocolate Croissant", qty: 2, unitPrice: 525 }], status: "DELIVERED" },
      { days: 1, hr: 11, name: "Maya Lin", lines: [{ name: "Sourdough Avocado Tartine", qty: 2, unitPrice: 1350 }, { name: "Kyoto Slow Cold Brew", qty: 2, unitPrice: 575 }], status: "DELIVERED" },
      { days: 2, hr: 9, name: "Ethan Cole", lines: [{ name: "Coffee Latte", qty: 2, unitPrice: 550 }, { name: "Brown Butter Kouign-Amann", qty: 3, unitPrice: 500 }], status: "DELIVERED" },
      { days: 2, hr: 14, name: "Ava Morales", lines: [{ name: "Ceremonial Iced Matcha", qty: 2, unitPrice: 625 }], status: "CANCELLED" },
      { days: 3, hr: 10, name: "Oliver Reed", lines: [{ name: "Single-Origin V60 Pour Over", qty: 2, unitPrice: 675 }, { name: "Soft-Scrambled Brioche Roll", qty: 2, unitPrice: 1250 }], status: "DELIVERED" },
      { days: 4, hr: 8, name: "Chloe Kim", lines: [{ name: "Coffee Latte", qty: 4, unitPrice: 550 }, { name: "Chocolate Croissant", qty: 3, unitPrice: 525 }], status: "DELIVERED" },
      { days: 5, hr: 12, name: "Julian Mercer", lines: [{ name: "Sourdough Avocado Tartine", qty: 3, unitPrice: 1350 }, { name: "Honey Cardamom Cortado", qty: 2, unitPrice: 525 }], status: "DELIVERED" },
      { days: 6, hr: 9, name: "Isla Vance", lines: [{ name: "Spiced Masala Chai Fog", qty: 2, unitPrice: 550 }, { name: "Coffee Latte", qty: 2, unitPrice: 550 }], status: "DELIVERED" },
      { days: 9, hr: 10, name: "Mason Price", lines: [{ name: "Coffee Latte", qty: 5, unitPrice: 550 }, { name: "Sourdough Avocado Tartine", qty: 2, unitPrice: 1350 }], status: "DELIVERED" },
      { days: 14, hr: 11, name: "Aria Foster", lines: [{ name: "Ceremonial Iced Matcha", qty: 4, unitPrice: 625 }, { name: "Chocolate Croissant", qty: 4, unitPrice: 525 }], status: "DELIVERED" },
      { days: 21, hr: 9, name: "Owen Hughes", lines: [{ name: "Coffee Latte", qty: 6, unitPrice: 550 }, { name: "Soft-Scrambled Brioche Roll", qty: 3, unitPrice: 1250 }], status: "DELIVERED" }
    ];
    for (const h of historicalSpread) {
      insertSeedOrder({
        tableIdx: h.days % t1Tables.length,
        guestName: h.name,
        guestPhone: "503-555-0100",
        status: h.status,
        assignedWaiter: h.status === "DELIVERED" ? t1Waiter1 : null,
        createdAt: isoDaysAgo(h.days, h.hr, 15),
        lines: h.lines
      });
    }
    const expensesT1 = [
      { cat: "Wholesale Beans & Dairy", desc: "Heartwood Roasters & Clover Organic Delivery", amt: 14500, days: 0 },
      { cat: "Bakery Ingredients", desc: "Normandy cultured butter & Valrhona batons", amt: 9800, days: 2 },
      { cat: "Staff Payroll", desc: "Weekly barista & kitchen shift wages", amt: 18500, days: 5 },
      { cat: "Utilities & Lease", desc: "Monthly Pearl District storefront utilities", amt: 12e3, days: 12 }
    ];
    for (const ex of expensesT1) {
      db.prepare(
        "INSERT INTO expenses (id, tenant_id, category, description, amount_cents, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(uuid3(), t1, ex.cat, ex.desc, ex.amt, dateOnlyDaysAgo(ex.days), now);
    }
    db.prepare(
      "INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, NULL, ?, ?, 0, ?)"
    ).run(uuid3(), t1, "CHEF", "New Dine-In Ticket", "Table 05 placed ORD-1001 (2x Coffee Latte, 1x Chocolate Croissant)", isoMinutesAgo(3));
    db.prepare(
      "INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, NULL, ?, ?, 0, ?)"
    ).run(uuid3(), t1, "WAITER", "Order Ready for Delivery", "ORD-1003 for Table 03 is ready at the pass.", isoMinutesAgo(1));
    db.prepare(
      "INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(uuid3(), t1, t1Owner, "CAFE_LAUNCHED", "TENANT", t1, '{"note":"Initial store configuration completed"}', now);
    const t2 = uuid3();
    db.prepare("INSERT INTO tenants (id, slug, name, status, created_at) VALUES (?, ?, ?, ?, ?)").run(
      t2,
      "juniper-matcha",
      "Juniper Matcha & Bakehouse",
      "ACTIVE",
      now
    );
    db.prepare(
      `INSERT INTO cafe_branding (tenant_id, app_name, tagline, logo_url, cover_url, primary_color, secondary_color)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t2,
      "Juniper Matcha",
      "Stone-Milled Kyoto Matcha & Japanese Milk Bread",
      "/src/assets/images/menu_iced_matcha_1796196726929.jpg",
      "/src/assets/images/cafe_hero_juniper_1796196726386.jpg",
      "#14532D",
      "#A16207"
    );
    db.prepare(
      `INSERT INTO cafe_settings (tenant_id, currency, tax_rate_bps, service_fee_bps, opening_hours, address, city, phone, email, maps_url, instagram_url, facebook_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t2,
      "USD",
      1025,
      0,
      "Tue-Sun 7:30 AM - 6:00 PM",
      "1420 E Pine St, Capitol Hill",
      "Seattle, WA 98122",
      "(206) 555-0194",
      "hi@junipermatcha.com",
      "https://maps.google.com/?q=1420+E+Pine+St+Seattle+WA",
      "https://instagram.com/junipermatchaseattle",
      "https://facebook.com/junipermatchaseattle"
    );
    createUserAndEmployee(t2, "owner@junipermatcha.com", "Kenji Sato", roleOwnerId);
    createUserAndEmployee(t2, "chef1@junipermatcha.com", "Aoi Nakamura", roleChefId);
    createUserAndEmployee(t2, "chef2@junipermatcha.com", "Samira Patel", roleChefId);
    createUserAndEmployee(t2, "waiter1@junipermatcha.com", "Theo Morales", roleWaiterId);
    createUserAndEmployee(t2, "waiter2@junipermatcha.com", "Nina Walsh", roleWaiterId);
    db.prepare("INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, 1)").run(
      uuid3(),
      t2,
      "/src/assets/images/cafe_hero_juniper_1796196726386.jpg",
      "Hand-whisked matcha bar on Capitol Hill"
    );
    db.prepare("INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, 2)").run(
      uuid3(),
      t2,
      "/src/assets/images/menu_iced_matcha_1796196726929.jpg",
      "Ceremonial iced matcha layered over oat milk"
    );
    const t2Tables = ["01", "02", "03", "04", "05"].map((num) => {
      const id = uuid3();
      db.prepare(
        "INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)"
      ).run(id, t2, num, `JM-T${num}`, 2, "Cedar Counter");
      return { id, num };
    });
    const jCatTea = uuid3();
    const jCatSweets = uuid3();
    db.prepare("INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1, 1)").run(
      jCatTea,
      t2,
      "Ceremonial Matcha & Hojicha",
      "Whisked to order from Uji & Wazuka farms"
    );
    db.prepare("INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, 2, 1)").run(
      jCatSweets,
      t2,
      "Shokupan & Pastries",
      "Soft Japanese milk bread & seasonal bakes"
    );
    const jItems = [
      { id: uuid3(), cat: jCatTea, name: "Uji Ceremonial Matcha Latte", desc: "Single-cultivar Samidori matcha whisked with bamboo chasen.", price: 650, cogs: 195, img: "/src/assets/images/menu_iced_matcha_1796196726929.jpg" },
      { id: uuid3(), cat: jCatTea, name: "Roasted Hojicha Espresso Tonic", desc: "Toasty Kyoto hojicha paired with yuzu botanical tonic.", price: 625, cogs: 170, img: "" },
      { id: uuid3(), cat: jCatTea, name: "Black Sesame Oat Latte", desc: "House-ground toasted black sesame paste with espresso.", price: 600, cogs: 165, img: "/src/assets/images/menu_latte_art_1796196726729.jpg" },
      { id: uuid3(), cat: jCatSweets, name: "Matcha Cream Brioche", desc: "Fluffy Hokkaido milk bun filled with ceremonial matcha custard.", price: 575, cogs: 180, img: "/src/assets/images/menu_chocolate_croissant_1796196726410.jpg" },
      { id: uuid3(), cat: jCatSweets, name: "Yuzu Honey Sourdough Toast", desc: "Thick-sliced shokupan with whipped cultured butter & yuzu marmalade.", price: 950, cogs: 260, img: "/src/assets/images/menu_avocado_tartine_1796196727020.jpg" }
    ];
    jItems.forEach((it, idx) => {
      db.prepare(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?)`
      ).run(it.id, t2, it.cat, it.name, it.desc, it.price, it.img, idx + 1);
      db.prepare(
        "INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(uuid3(), t2, it.id, it.cogs, "Uji import COGS", now);
    });
    const jOrderId = uuid3();
    db.prepare(
      `INSERT INTO orders (id, tenant_id, order_number, table_id, customer_id, guest_name, guest_phone, status, subtotal_cents, discount_cents, tax_cents, fee_cents, total_cents, special_instructions, idempotency_key, assigned_waiter_id, created_at, updated_at)
       VALUES (?, ?, 'ORD-2001', ?, NULL, 'Mei Tanaka', '206-555-0188', 'DELIVERED', 1225, 0, 126, 0, 1351, '', 'seed-j-1', NULL, ?, ?)`
    ).run(jOrderId, t2, t2Tables[0].id, isoDaysAgo(0, 9, 10), isoDaysAgo(0, 9, 10));
    db.prepare(
      `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, item_name_snapshot, quantity, unit_price_cents, item_status, notes)
       VALUES (?, ?, ?, ?, ?, 1, 650, 'READY', '')`
    ).run(uuid3(), t2, jOrderId, jItems[0].id, jItems[0].name);
    db.prepare(
      `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, item_name_snapshot, quantity, unit_price_cents, item_status, notes)
       VALUES (?, ?, ?, ?, ?, 1, 575, 'READY', '')`
    ).run(uuid3(), t2, jOrderId, jItems[3].id, jItems[3].name);
    db.prepare(
      "INSERT INTO payments (id, tenant_id, order_id, method, status, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(uuid3(), t2, jOrderId, "CARD_DEMO", "PAID", 1351, isoDaysAgo(0, 9, 10));
  });
  seedTx();
}

// server.ts
async function startServer() {
  getDb();
  seedIfEmpty();
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/api", createApiRouter());
  const server = http.createServer(app);
  setupWebSocket(server);
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  const port = Number(process.env.PORT) || 3e3;
  server.listen(port, "0.0.0.0", () => {
    console.log(`CafeOS server listening on http://0.0.0.0:${port}`);
  });
}
startServer().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
