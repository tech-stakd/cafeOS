import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import http from 'node:http';

const tmpDb = path.join(os.tmpdir(), `cafeos-test-${Date.now()}.db`);
process.env.CAFEOS_DB_PATH = tmpDb;
process.env.CAFEOS_SESSION_SECRET = 'test-secret-key-at-least-32-chars-long';

import { getDb } from '../server/db.ts';
import { seedIfEmpty } from '../server/seed.ts';
import { createApiRouter } from '../server/routes.ts';
import { isValidOrderTransition } from '../src/shared/types.ts';

let baseUrl = '';
let server: http.Server;

test.before(async () => {
  getDb();
  seedIfEmpty();
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
});

test('Order state machine blocks invalid transitions and role escalation', () => {
  assert.equal(isValidOrderTransition('NEW', 'ACCEPTED', 'CHEF'), true);
  assert.equal(isValidOrderTransition('NEW', 'DELIVERED', 'CHEF'), false);
  assert.equal(isValidOrderTransition('READY', 'ASSIGNED', 'WAITER'), true);
  assert.equal(isValidOrderTransition('NEW', 'ACCEPTED', 'WAITER'), false);
});

test('End-to-end order lifecycle, idempotency, concurrency locks, and analytics', async () => {
  // 1. Bootstrap customer menu
  const bootRes = await fetch(`${baseUrl}/api/cafes/roast-ember/bootstrap`);
  assert.equal(bootRes.status, 200);
  const boot = await bootRes.json();
  const latte = boot.items.find((i: { name: string }) => i.name === 'Coffee Latte');
  const croissant = boot.items.find((i: { name: string }) => i.name === 'Chocolate Croissant');
  const soldOutItem = boot.items.find((i: { isSoldOut: boolean }) => i.isSoldOut);
  assert.ok(latte && croissant && soldOutItem);

  // 2. Reject sold-out item
  const soldOutRes = await fetch(`${baseUrl}/api/cafes/roast-ember/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      idempotencyKey: 'key-soldout-1',
      tableNumber: '05',
      guestName: 'Test Guest',
      items: [{ menuItemId: soldOutItem.id, quantity: 1 }],
    }),
  });
  assert.equal(soldOutRes.status, 409);

  // 3. Place valid dine-in order & verify idempotency
  const orderPayload = {
    idempotencyKey: 'key-e2e-order-100',
    tableNumber: '05',
    guestName: 'Alice Test',
    specialInstructions: 'Extra hot',
    items: [
      { menuItemId: latte.id, quantity: 2 },
      { menuItemId: croissant.id, quantity: 1 },
    ],
  };
  const ordRes1 = await fetch(`${baseUrl}/api/cafes/roast-ember/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(orderPayload),
  });
  assert.equal(ordRes1.status, 201);
  const createdOrder = await ordRes1.json();
  assert.equal(createdOrder.tableNumber, '05');
  assert.equal(createdOrder.status, 'NEW');
  // 2 * 550 + 525 = 1625 subtotal; 8.5% tax = 138; total = 1763
  assert.equal(createdOrder.subtotalCents, 1625);
  assert.equal(createdOrder.taxCents, 138);
  assert.equal(createdOrder.totalCents, 1763);

  // Duplicate submission returns same order without creating second record
  const ordRes2 = await fetch(`${baseUrl}/api/cafes/roast-ember/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(orderPayload),
  });
  const dupOrder = await ordRes2.json();
  assert.equal(dupOrder.id, createdOrder.id);

  // 4. Staff login (Chef 1 & Chef 2, Waiter 1 & Waiter 2, Owner)
  const login = async (slug: string, email: string) => {
    const r = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantSlug: slug, email, password: 'CafeOS!2026' }),
    });
    assert.equal(r.status, 200);
    return r.json();
  };

  const chef1 = await login('roast-ember', 'chef1@roastember.com');
  const chef2 = await login('roast-ember', 'chef2@roastember.com');
  const waiter1 = await login('roast-ember', 'waiter1@roastember.com');
  const waiter2 = await login('roast-ember', 'waiter2@roastember.com');
  const owner = await login('roast-ember', 'owner@roastember.com');

  // 5. Chef 1 accepts; Chef 2 duplicate accept blocked with 409
  const acc1 = await fetch(`${baseUrl}/api/staff/roast-ember/orders/${createdOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chef1.token}` },
    body: JSON.stringify({ status: 'ACCEPTED' }),
  });
  assert.equal(acc1.status, 200);

  const acc2 = await fetch(`${baseUrl}/api/staff/roast-ember/orders/${createdOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chef2.token}` },
    body: JSON.stringify({ status: 'ACCEPTED' }),
  });
  assert.equal(acc2.status, 409);

  // 6. Chef prepares -> Ready
  await fetch(`${baseUrl}/api/staff/roast-ember/orders/${createdOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chef1.token}` },
    body: JSON.stringify({ status: 'PREPARING' }),
  });
  const readyRes = await fetch(`${baseUrl}/api/staff/roast-ember/orders/${createdOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chef1.token}` },
    body: JSON.stringify({ status: 'READY' }),
  });
  assert.equal(readyRes.status, 200);

  // 7. Waiter 1 claims; Waiter 2 simultaneous claim blocked with 409
  const claim1 = await fetch(`${baseUrl}/api/staff/roast-ember/orders/${createdOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${waiter1.token}` },
    body: JSON.stringify({ status: 'ASSIGNED' }),
  });
  assert.equal(claim1.status, 200);

  const claim2 = await fetch(`${baseUrl}/api/staff/roast-ember/orders/${createdOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${waiter2.token}` },
    body: JSON.stringify({ status: 'ASSIGNED' }),
  });
  assert.equal(claim2.status, 409);

  // 8. Waiter 1 marks Delivered
  const delivRes = await fetch(`${baseUrl}/api/staff/roast-ember/orders/${createdOrder.id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${waiter1.token}` },
    body: JSON.stringify({ status: 'DELIVERED' }),
  });
  assert.equal(delivRes.status, 200);

  // 9. Unauthorized & Cross-Tenant Isolation Checks
  const chefAnalyticsRes = await fetch(`${baseUrl}/api/admin/roast-ember/analytics`, {
    headers: { Authorization: `Bearer ${chef1.token}` },
  });
  assert.equal(chefAnalyticsRes.status, 403);

  const crossTenantRes = await fetch(`${baseUrl}/api/admin/juniper-matcha/analytics`, {
    headers: { Authorization: `Bearer ${owner.token}` },
  });
  assert.equal(crossTenantRes.status, 403);

  // 10. Verify Owner Analytics & Profit Accounting
  const analyticsRes = await fetch(`${baseUrl}/api/admin/roast-ember/analytics?range=30d`, {
    headers: { Authorization: `Bearer ${owner.token}` },
  });
  assert.equal(analyticsRes.status, 200);
  const analytics = await analyticsRes.json();
  assert.ok(analytics.overview.revenueTodayCents >= 1763);
  assert.ok(analytics.profit.grossRevenueCents >= analytics.profit.netSalesCents);
  assert.ok(analytics.profit.estimatedGrossProfitCents < analytics.profit.netSalesCents);
});
