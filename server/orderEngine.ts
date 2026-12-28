import crypto from 'node:crypto';
import {
  isValidOrderTransition,
  type Order,
  type OrderItem,
  type OrderItemStatus,
  type OrderStatus,
  type PaymentMethod,
  type RoleCode,
} from '../src/shared/types.ts';
import type { SessionTokenPayload } from './auth.ts';
import { getDb } from './db.ts';
import { broadcastToTenant } from './ws.ts';

const uuid = () => crypto.randomUUID();

export class AppError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function getFullOrder(tenantId: string, orderId: string): Order | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT o.*, ct.table_number, ep.full_name as assigned_waiter_name,
              p.method as payment_method, p.status as payment_status
       FROM orders o
       JOIN cafe_tables ct ON ct.id = o.table_id
       LEFT JOIN employee_profiles ep ON ep.id = o.assigned_waiter_id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.id = ? AND o.tenant_id = ?`
    )
    .get(orderId, tenantId) as
    | {
        id: string;
        tenant_id: string;
        order_number: string;
        table_id: string;
        table_number: string;
        guest_name: string;
        guest_phone: string;
        status: OrderStatus;
        subtotal_cents: number;
        discount_cents: number;
        tax_cents: number;
        fee_cents: number;
        total_cents: number;
        special_instructions: string;
        assigned_waiter_id: string | null;
        assigned_waiter_name: string | null;
        payment_method: PaymentMethod | null;
        payment_status: 'PENDING' | 'PAID' | 'REFUNDED' | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;

  const itemRows = db
    .prepare(
      `SELECT * FROM order_items WHERE order_id = ? AND tenant_id = ? ORDER BY rowid ASC`
    )
    .all(orderId, tenantId) as Array<{
    id: string;
    order_id: string;
    menu_item_id: string;
    item_name_snapshot: string;
    quantity: number;
    unit_price_cents: number;
    item_status: OrderItemStatus;
    notes: string;
  }>;

  const customRows = db
    .prepare(
      `SELECT oic.* FROM order_item_customizations oic
       JOIN order_items oi ON oi.id = oic.order_item_id
       WHERE oi.order_id = ? AND oic.tenant_id = ?`
    )
    .all(orderId, tenantId) as Array<{
    id: string;
    order_item_id: string;
    type: 'VARIANT' | 'ADDON';
    label: string;
    price_delta_cents: number;
  }>;

  const historyRows = db
    .prepare(
      `SELECT osh.*, COALESCE(ep.full_name, 'Customer') as changed_by_name
       FROM order_status_history osh
       LEFT JOIN employee_profiles ep ON ep.id = osh.changed_by_employee_id
       WHERE osh.order_id = ? AND osh.tenant_id = ?
       ORDER BY osh.changed_at ASC`
    )
    .all(orderId, tenantId) as Array<{
    id: string;
    order_id: string;
    previous_status: OrderStatus | null;
    new_status: OrderStatus;
    changed_by_employee_id: string | null;
    changed_by_name: string;
    changed_at: string;
  }>;

  const items: OrderItem[] = itemRows.map((it) => ({
    id: it.id,
    orderId: it.order_id,
    menuItemId: it.menu_item_id,
    itemNameSnapshot: it.item_name_snapshot,
    quantity: it.quantity,
    unitPriceCents: it.unit_price_cents,
    itemStatus: it.item_status,
    notes: it.notes,
    customizations: customRows
      .filter((c) => c.order_item_id === it.id)
      .map((c) => ({
        id: c.id,
        type: c.type,
        label: c.label,
        priceDeltaCents: c.price_delta_cents,
      })),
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
    paymentMethod: row.payment_method || 'PAY_AT_COUNTER',
    paymentStatus: row.payment_status || 'PENDING',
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
      changedAt: h.changed_at,
    })),
  };
}

export function listTenantOrders(
  tenantId: string,
  options?: { status?: string; search?: string; limit?: number }
): Order[] {
  const db = getDb();
  let sql = `SELECT o.id FROM orders o JOIN cafe_tables ct ON ct.id = o.table_id WHERE o.tenant_id = ?`;
  const params: Array<string | number> = [tenantId];

  if (options?.status && options.status !== 'ALL') {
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

  const ids = db.prepare(sql).all(...params) as Array<{ id: string }>;
  return ids.map((r) => getFullOrder(tenantId, r.id)).filter((o): o is Order => o !== null);
}

export interface CreateOrderInput {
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

export function createAuthoritativeOrder(
  tenantId: string,
  tenantSlug: string,
  input: CreateOrderInput
): Order {
  const db = getDb();

  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 6) {
    throw new AppError(400, 'Missing or invalid idempotency key');
  }

  // Idempotency protection against double submission
  const existing = db
    .prepare('SELECT id FROM orders WHERE tenant_id = ? AND idempotency_key = ?')
    .get(tenantId, input.idempotencyKey.trim()) as { id: string } | undefined;
  if (existing) {
    const ord = getFullOrder(tenantId, existing.id);
    if (ord) return ord;
  }

  if (!input.items || !Array.isArray(input.items) || input.items.length === 0) {
    throw new AppError(400, 'Order must contain at least one item');
  }

  const guestName = (input.guestName || '').trim();
  if (!guestName) {
    throw new AppError(400, 'Guest name is required for dine-in orders');
  }

  // Validate dine-in table strictly within tenant
  let tableRow: { id: string; table_number: string; is_active: number } | undefined;
  if (input.qrToken && input.qrToken.trim()) {
    tableRow = db
      .prepare('SELECT id, table_number, is_active FROM cafe_tables WHERE tenant_id = ? AND qr_code_token = ?')
      .get(tenantId, input.qrToken.trim().toUpperCase()) as typeof tableRow;
  } else if (input.tableNumber && input.tableNumber.trim()) {
    const cleanNum = input.tableNumber.trim().padStart(2, '0');
    tableRow = db
      .prepare(
        'SELECT id, table_number, is_active FROM cafe_tables WHERE tenant_id = ? AND (table_number = ? OR table_number = ?)'
      )
      .get(tenantId, input.tableNumber.trim(), cleanNum) as typeof tableRow;
  }

  if (!tableRow || tableRow.is_active !== 1) {
    throw new AppError(400, 'Valid active dine-in table number or QR token is required');
  }

  const settings = db
    .prepare('SELECT tax_rate_bps, service_fee_bps FROM cafe_settings WHERE tenant_id = ?')
    .get(tenantId) as { tax_rate_bps: number; service_fee_bps: number } | undefined;

  const taxBps = settings?.tax_rate_bps ?? 825;
  const feeBps = settings?.service_fee_bps ?? 0;

  const createdOrderId = db.transaction(() => {
    const now = new Date().toISOString();

    // Validate every item & calculate authoritative prices from DB
    let subtotalCents = 0;
    const preparedLines: Array<{
      menuItemId: string;
      name: string;
      quantity: number;
      unitPriceCents: number;
      notes: string;
      customizations: Array<{ type: 'VARIANT' | 'ADDON'; label: string; priceDeltaCents: number }>;
    }> = [];

    for (const line of input.items) {
      const qty = Math.floor(Number(line.quantity));
      if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
        throw new AppError(400, 'Item quantity must be between 1 and 50');
      }

      const dbItem = db
        .prepare(
          `SELECT id, name, base_price_cents, is_available, is_sold_out, is_archived
           FROM menu_items WHERE id = ? AND tenant_id = ?`
        )
        .get(line.menuItemId, tenantId) as
        | {
            id: string;
            name: string;
            base_price_cents: number;
            is_available: number;
            is_sold_out: number;
            is_archived: number;
          }
        | undefined;

      if (!dbItem || dbItem.is_archived === 1) {
        throw new AppError(400, 'Selected menu item is not available at this cafe');
      }
      if (dbItem.is_available !== 1 || dbItem.is_sold_out === 1) {
        throw new AppError(409, `"${dbItem.name}" is currently sold out or unavailable`);
      }

      let unitPrice = dbItem.base_price_cents;
      const customizations: Array<{ type: 'VARIANT' | 'ADDON'; label: string; priceDeltaCents: number }> = [];

      if (Array.isArray(line.variantIds)) {
        for (const vId of line.variantIds) {
          const variant = db
            .prepare(
              'SELECT group_name, name, price_delta_cents FROM menu_item_variants WHERE id = ? AND menu_item_id = ? AND tenant_id = ?'
            )
            .get(vId, dbItem.id, tenantId) as
            | { group_name: string; name: string; price_delta_cents: number }
            | undefined;
          if (!variant) {
            throw new AppError(400, `Invalid variant selection for ${dbItem.name}`);
          }
          unitPrice += variant.price_delta_cents;
          customizations.push({
            type: 'VARIANT',
            label: `${variant.group_name}: ${variant.name}`,
            priceDeltaCents: variant.price_delta_cents,
          });
        }
      }

      if (Array.isArray(line.addonIds)) {
        for (const aId of line.addonIds) {
          const addon = db
            .prepare(
              'SELECT name, price_cents, is_available FROM menu_item_addons WHERE id = ? AND menu_item_id = ? AND tenant_id = ?'
            )
            .get(aId, dbItem.id, tenantId) as
            | { name: string; price_cents: number; is_available: number }
            | undefined;
          if (!addon || addon.is_available !== 1) {
            throw new AppError(400, `Invalid or unavailable addon for ${dbItem.name}`);
          }
          unitPrice += addon.price_cents;
          customizations.push({
            type: 'ADDON',
            label: addon.name,
            priceDeltaCents: addon.price_cents,
          });
        }
      }

      subtotalCents += unitPrice * qty;
      preparedLines.push({
        menuItemId: dbItem.id,
        name: dbItem.name,
        quantity: qty,
        unitPriceCents: unitPrice,
        notes: (line.notes || '').slice(0, 200),
        customizations,
      });
    }

    const taxCents = Math.round((subtotalCents * taxBps) / 10000);
    const feeCents = Math.round((subtotalCents * feeBps) / 10000);
    const totalCents = subtotalCents + taxCents + feeCents;

    const countRow = db
      .prepare('SELECT COUNT(*) as c FROM orders WHERE tenant_id = ?')
      .get(tenantId) as { c: number };
    const orderNumber = `ORD-${1001 + countRow.c}`;

    const customerId = uuid();
    db.prepare(
      'INSERT INTO customer_profiles (id, tenant_id, name, phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(customerId, tenantId, guestName, (input.guestPhone || '').trim(), '', now);

    const orderId = uuid();
    db.prepare(
      `INSERT INTO orders (id, tenant_id, order_number, table_id, customer_id, guest_name, guest_phone, status, subtotal_cents, discount_cents, tax_cents, fee_cents, total_cents, special_instructions, idempotency_key, assigned_waiter_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'NEW', ?, 0, ?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(
      orderId,
      tenantId,
      orderNumber,
      tableRow!.id,
      customerId,
      guestName,
      (input.guestPhone || '').trim(),
      subtotalCents,
      taxCents,
      feeCents,
      totalCents,
      (input.specialInstructions || '').trim().slice(0, 400),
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
          'INSERT INTO order_item_customizations (id, tenant_id, order_item_id, type, label, price_delta_cents) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(uuid(), tenantId, oiId, cust.type, cust.label, cust.priceDeltaCents);
      }
    }

    db.prepare(
      'INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, NULL, ?, NULL, ?)'
    ).run(uuid(), tenantId, orderId, 'NEW', now);

    const method: PaymentMethod = input.paymentMethod || 'PAY_AT_COUNTER';
    const paymentStatus = method === 'CARD_DEMO' ? 'PAID' : 'PENDING';
    db.prepare(
      'INSERT INTO payments (id, tenant_id, order_id, method, status, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuid(), tenantId, orderId, method, paymentStatus, totalCents, paymentStatus === 'PAID' ? now : null);

    const summaryText = preparedLines.map((l) => `${l.quantity}x ${l.name}`).join(', ');
    db.prepare(
      'INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
    ).run(
      uuid(),
      tenantId,
      'CHEF',
      orderId,
      `New Order ${orderNumber}`,
      `Table ${tableRow!.table_number}: ${summaryText}`,
      now
    );
    db.prepare(
      'INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
    ).run(
      uuid(),
      tenantId,
      'OWNER',
      orderId,
      `Order Placed (${orderNumber})`,
      `Table ${tableRow!.table_number} · $${(totalCents / 100).toFixed(2)}`,
      now
    );

    return orderId;
  })();

  const fullOrder = getFullOrder(tenantId, createdOrderId)!;
  broadcastToTenant(tenantSlug, { type: 'order:created', payload: fullOrder });
  return fullOrder;
}

export function transitionOrderStatus(
  tenantId: string,
  tenantSlug: string,
  orderId: string,
  nextStatus: OrderStatus,
  staff: SessionTokenPayload
): Order {
  const db = getDb();

  db.transaction(() => {
    const current = db
      .prepare('SELECT id, order_number, status, table_id, assigned_waiter_id FROM orders WHERE id = ? AND tenant_id = ?')
      .get(orderId, tenantId) as
      | {
          id: string;
          order_number: string;
          status: OrderStatus;
          table_id: string;
          assigned_waiter_id: string | null;
        }
      | undefined;

    if (!current) {
      throw new AppError(404, 'Order not found for this cafe');
    }

    if (current.status === 'ACCEPTED' && nextStatus === 'ACCEPTED') {
      throw new AppError(409, 'Order was already accepted by another kitchen member');
    }
    if (current.status === 'ASSIGNED' && nextStatus === 'ASSIGNED') {
      throw new AppError(409, 'Order already claimed by another waiter');
    }

    if (!isValidOrderTransition(current.status, nextStatus, staff.role as RoleCode)) {
      throw new AppError(
        400,
        `Invalid transition from ${current.status} to ${nextStatus} for role ${staff.role}`
      );
    }

    const now = new Date().toISOString();

    if (current.status === 'NEW' && nextStatus === 'ACCEPTED') {
      const res = db
        .prepare("UPDATE orders SET status = 'ACCEPTED', updated_at = ? WHERE id = ? AND tenant_id = ? AND status = 'NEW'")
        .run(now, orderId, tenantId);
      if (res.changes === 0) {
        throw new AppError(409, 'Order was already accepted by another kitchen member');
      }
    } else if (current.status === 'READY' && nextStatus === 'ASSIGNED') {
      const res = db
        .prepare(
          "UPDATE orders SET status = 'ASSIGNED', assigned_waiter_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND status = 'READY' AND assigned_waiter_id IS NULL"
        )
        .run(staff.employeeId, now, orderId, tenantId);
      if (res.changes === 0) {
        throw new AppError(409, 'Order already claimed by another waiter');
      }
    } else if (current.status === 'ASSIGNED' && nextStatus === 'READY') {
      db.prepare(
        "UPDATE orders SET status = 'READY', assigned_waiter_id = NULL, updated_at = ? WHERE id = ? AND tenant_id = ?"
      ).run(now, orderId, tenantId);
    } else {
      const res = db
        .prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND tenant_id = ? AND status = ?')
        .run(nextStatus, now, orderId, tenantId, current.status);
      if (res.changes === 0) {
        throw new AppError(409, 'Order status changed concurrently; please refresh');
      }
    }

    if (nextStatus === 'PREPARING') {
      db.prepare("UPDATE order_items SET item_status = 'PREPARING' WHERE order_id = ? AND item_status = 'PENDING'").run(
        orderId
      );
    } else if (nextStatus === 'READY') {
      db.prepare("UPDATE order_items SET item_status = 'READY' WHERE order_id = ?").run(orderId);
    } else if (nextStatus === 'DELIVERED') {
      db.prepare("UPDATE payments SET status = 'PAID', paid_at = COALESCE(paid_at, ?) WHERE order_id = ? AND status = 'PENDING'").run(
        now,
        orderId
      );
    } else if (nextStatus === 'CANCELLED') {
      db.prepare("UPDATE payments SET status = 'REFUNDED' WHERE order_id = ? AND status = 'PAID'").run(orderId);
    }

    db.prepare(
      'INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuid(), tenantId, orderId, current.status, nextStatus, staff.employeeId, now);

    db.prepare(
      'INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      uuid(),
      tenantId,
      staff.employeeId,
      `ORDER_${nextStatus}`,
      'ORDER',
      orderId,
      JSON.stringify({ from: current.status, to: nextStatus, orderNumber: current.order_number }),
      now
    );

    const tableRow = db
      .prepare('SELECT table_number FROM cafe_tables WHERE id = ?')
      .get(current.table_id) as { table_number: string };

    if (nextStatus === 'READY') {
      db.prepare(
        'INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
      ).run(
        uuid(),
        tenantId,
        'WAITER',
        orderId,
        `${current.order_number} Ready`,
        `Table ${tableRow.table_number} is ready for pickup at the kitchen pass.`,
        now
      );
    } else if (nextStatus === 'DELIVERED' || nextStatus === 'CANCELLED') {
      db.prepare(
        'INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
      ).run(
        uuid(),
        tenantId,
        'OWNER',
        orderId,
        `${current.order_number} ${nextStatus === 'DELIVERED' ? 'Delivered' : 'Cancelled'}`,
        `Table ${tableRow.table_number} marked ${nextStatus.toLowerCase()} by ${staff.fullName}.`,
        now
      );
    }
  })();

  const updated = getFullOrder(tenantId, orderId)!;
  broadcastToTenant(tenantSlug, { type: 'order:updated', payload: updated });
  return updated;
}

export function updateOrderItemStatus(
  tenantId: string,
  tenantSlug: string,
  orderId: string,
  itemId: string,
  itemStatus: OrderItemStatus,
  staff: SessionTokenPayload
): Order {
  const db = getDb();
  const validStatuses: OrderItemStatus[] = ['PENDING', 'PREPARING', 'READY'];
  if (!validStatuses.includes(itemStatus)) {
    throw new AppError(400, 'Invalid item status');
  }

  const res = db
    .prepare('UPDATE order_items SET item_status = ? WHERE id = ? AND order_id = ? AND tenant_id = ?')
    .run(itemStatus, itemId, orderId, tenantId);

  if (res.changes === 0) {
    throw new AppError(404, 'Order item not found');
  }

  db.prepare(
    'INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    uuid(),
    tenantId,
    staff.employeeId,
    `ITEM_${itemStatus}`,
    'ORDER_ITEM',
    itemId,
    JSON.stringify({ orderId, itemStatus }),
    new Date().toISOString()
  );

  const updated = getFullOrder(tenantId, orderId)!;
  broadcastToTenant(tenantSlug, { type: 'order:updated', payload: updated });
  return updated;
}
