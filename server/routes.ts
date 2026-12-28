import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { OrderItemStatus, OrderStatus, RoleCode } from '../src/shared/types.ts';
import { computeTenantAnalytics } from './analyticsEngine.ts';
import {
  createRateLimiter,
  createSessionToken,
  hashPassword,
  requireStaffAuth,
  verifyPassword,
  type StaffAuthRequest,
} from './auth.ts';
import { getDb } from './db.ts';
import {
  AppError,
  createAuthoritativeOrder,
  getFullOrder,
  listTenantOrders,
  transitionOrderStatus,
  updateOrderItemStatus,
} from './orderEngine.ts';
import { broadcastToTenant } from './ws.ts';

const uuid = () => crypto.randomUUID();

function getTenantBySlug(slug: string): { id: string; slug: string; name: string; status: string } | null {
  const db = getDb();
  const row = db
    .prepare("SELECT id, slug, name, status FROM tenants WHERE slug = ? AND status = 'ACTIVE'")
    .get(slug) as { id: string; slug: string; name: string; status: string } | undefined;
  return row || null;
}

export function createApiRouter(): Router {
  const router = Router();
  const authLimiter = createRateLimiter(30, 60_000);
  const orderLimiter = createRateLimiter(25, 60_000);

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'CafeOS' });
  });

  // =========================================================================
  // 1. MULTI-TENANT PORTAL & WHITE-LABEL ONBOARDING
  // =========================================================================
  router.get('/tenants', (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT t.id, t.slug, t.name, cb.tagline, cb.logo_url, cb.cover_url,
                cb.primary_color, cb.secondary_color, cs.city
         FROM tenants t
         JOIN cafe_branding cb ON cb.tenant_id = t.id
         JOIN cafe_settings cs ON cs.tenant_id = t.id
         WHERE t.status = 'ACTIVE'
         ORDER BY t.created_at ASC`
      )
      .all() as Array<{
      id: string;
      slug: string;
      name: string;
      tagline: string;
      logo_url: string;
      cover_url: string;
      primary_color: string;
      secondary_color: string;
      city: string;
    }>;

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
        secondaryColor: r.secondary_color,
      }))
    );
  });

  router.post('/tenants/onboard', authLimiter, (req: Request, res: Response) => {
    try {
      const { cafeName, city, ownerName, ownerEmail, ownerPassword, primaryColor, secondaryColor, tagline } =
        req.body || {};
      if (!cafeName || !ownerName || !ownerEmail || !ownerPassword || String(ownerPassword).length < 6) {
        return res
          .status(400)
          .json({ error: 'Cafe name, owner name, email, and a password (6+ chars) are required.' });
      }

      const db = getDb();
      const baseSlug = String(cafeName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const slug = `${baseSlug || 'cafe'}-${crypto.randomBytes(2).toString('hex')}`;

      const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(String(ownerEmail).trim().toLowerCase());
      if (existingEmail) {
        return res.status(409).json({ error: 'An account with that email already exists.' });
      }

      const now = new Date().toISOString();
      const tenantId = uuid();

      db.transaction(() => {
        db.prepare('INSERT INTO tenants (id, slug, name, status, created_at) VALUES (?, ?, ?, ?, ?)').run(
          tenantId,
          slug,
          String(cafeName).trim(),
          'ACTIVE',
          now
        );

        db.prepare(
          `INSERT INTO cafe_branding (tenant_id, app_name, tagline, logo_url, cover_url, primary_color, secondary_color)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          tenantId,
          String(cafeName).trim(),
          (tagline || 'Specialty Coffee & Kitchen').trim(),
          '/src/assets/images/menu_latte_art_1796196726729.jpg',
          '/src/assets/images/cafe_hero_roast_ember_1796196726877.jpg',
          primaryColor || '#1E293B',
          secondaryColor || '#B45309'
        );

        db.prepare(
          `INSERT INTO cafe_settings (tenant_id, currency, tax_rate_bps, service_fee_bps, opening_hours, address, city, phone, email, maps_url, instagram_url, facebook_url)
           VALUES (?, 'USD', 825, 0, 'Mon-Sun 7:00 AM - 6:00 PM', '100 Main Street', ?, '(555) 010-2026', ?, 'https://maps.google.com', 'https://instagram.com', 'https://facebook.com')`
        ).run(tenantId, (city || 'Austin, TX').trim(), String(ownerEmail).trim().toLowerCase());

        const ownerRole = db.prepare("SELECT id FROM roles WHERE code = 'OWNER'").get() as { id: string };
        const userId = uuid();
        const empId = uuid();
        db.prepare('INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)').run(
          userId,
          String(ownerEmail).trim().toLowerCase(),
          hashPassword(String(ownerPassword)),
          String(ownerName).trim(),
          now
        );
        db.prepare(
          'INSERT INTO employee_profiles (id, tenant_id, user_id, role_id, full_name, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
        ).run(empId, tenantId, userId, ownerRole.id, String(ownerName).trim(), now);

        for (let i = 1; i <= 5; i++) {
          const num = String(i).padStart(2, '0');
          db.prepare(
            'INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, 4, ?, 1)'
          ).run(uuid(), tenantId, num, `${slug.slice(0, 3).toUpperCase()}-T${num}`, 'Main Floor');
        }

        const catId = uuid();
        db.prepare(
          'INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1, 1)'
        ).run(catId, tenantId, 'Signature Drinks', 'Espresso & specialty pours');

        const itemId = uuid();
        db.prepare(
          `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
           VALUES (?, ?, ?, 'House Espresso Latte', 'Double shot espresso with velvety steamed milk.', 550, '/src/assets/images/menu_latte_art_1796196726729.jpg', 1, 0, 0, 1)`
        ).run(itemId, tenantId, catId);
        db.prepare(
          'INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, 140, ?, ?)'
        ).run(uuid(), tenantId, itemId, 'Default COGS', now);
      })();

      res.status(201).json({ slug, name: cafeName });
    } catch (err) {
      console.error('Onboard error:', err);
      res.status(500).json({ error: 'Failed to onboard cafe' });
    }
  });

  // =========================================================================
  // 2. PUBLIC CUSTOMER CAFE BOOTSTRAP, TABLE VALIDATION & ORDERS
  // =========================================================================
  router.get('/cafes/:slug/bootstrap', (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: 'Cafe not found' });

    const db = getDb();
    const branding = db.prepare('SELECT * FROM cafe_branding WHERE tenant_id = ?').get(tenant.id) as {
      tenant_id: string;
      app_name: string;
      tagline: string;
      logo_url: string;
      cover_url: string;
      primary_color: string;
      secondary_color: string;
    };
    const settings = db.prepare('SELECT * FROM cafe_settings WHERE tenant_id = ?').get(tenant.id) as {
      tenant_id: string;
      currency: string;
      tax_rate_bps: number;
      service_fee_bps: number;
      opening_hours: string;
      address: string;
      city: string;
      phone: string;
      email: string;
      maps_url: string;
      instagram_url: string;
      facebook_url: string;
    };
    const gallery = db
      .prepare('SELECT * FROM gallery_images WHERE tenant_id = ? ORDER BY sort_order ASC')
      .all(tenant.id) as Array<{ id: string; tenant_id: string; image_url: string; caption: string; sort_order: number }>;

    const tables = db
      .prepare('SELECT * FROM cafe_tables WHERE tenant_id = ? AND is_active = 1 ORDER BY table_number ASC')
      .all(tenant.id) as Array<{
      id: string;
      tenant_id: string;
      table_number: string;
      qr_code_token: string;
      seats: number;
      zone: string;
      is_active: number;
    }>;

    const categories = db
      .prepare('SELECT * FROM menu_categories WHERE tenant_id = ? AND is_active = 1 ORDER BY sort_order ASC')
      .all(tenant.id) as Array<{
      id: string;
      tenant_id: string;
      name: string;
      description: string;
      sort_order: number;
      is_active: number;
    }>;

    const rawItems = db
      .prepare('SELECT * FROM menu_items WHERE tenant_id = ? AND is_archived = 0 ORDER BY sort_order ASC')
      .all(tenant.id) as Array<{
      id: string;
      tenant_id: string;
      category_id: string;
      name: string;
      description: string;
      base_price_cents: number;
      image_url: string;
      is_available: number;
      is_sold_out: number;
      is_archived: number;
      sort_order: number;
    }>;

    const variants = db
      .prepare('SELECT * FROM menu_item_variants WHERE tenant_id = ?')
      .all(tenant.id) as Array<{
      id: string;
      tenant_id: string;
      menu_item_id: string;
      group_name: string;
      name: string;
      price_delta_cents: number;
      is_default: number;
    }>;

    const addons = db
      .prepare('SELECT * FROM menu_item_addons WHERE tenant_id = ?')
      .all(tenant.id) as Array<{
      id: string;
      tenant_id: string;
      menu_item_id: string;
      name: string;
      price_cents: number;
      is_available: number;
    }>;

    res.json({
      tenant,
      branding: {
        tenantId: branding.tenant_id,
        appName: branding.app_name,
        tagline: branding.tagline,
        logoUrl: branding.logo_url,
        coverUrl: branding.cover_url,
        primaryColor: branding.primary_color,
        secondaryColor: branding.secondary_color,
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
        facebookUrl: settings.facebook_url,
      },
      gallery: gallery.map((g) => ({
        id: g.id,
        tenantId: g.tenant_id,
        imageUrl: g.image_url,
        caption: g.caption,
        sortOrder: g.sort_order,
      })),
      tables: tables.map((t) => ({
        id: t.id,
        tenantId: t.tenant_id,
        tableNumber: t.table_number,
        qrCodeToken: t.qr_code_token,
        seats: t.seats,
        zone: t.zone,
        isActive: t.is_active === 1,
      })),
      categories: categories.map((c) => ({
        id: c.id,
        tenantId: c.tenant_id,
        name: c.name,
        description: c.description,
        sortOrder: c.sort_order,
        isActive: c.is_active === 1,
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
        variants: variants
          .filter((v) => v.menu_item_id === it.id)
          .map((v) => ({
            id: v.id,
            tenantId: v.tenant_id,
            menuItemId: v.menu_item_id,
            groupName: v.group_name,
            name: v.name,
            priceDeltaCents: v.price_delta_cents,
            isDefault: v.is_default === 1,
          })),
        addons: addons
          .filter((a) => a.menu_item_id === it.id)
          .map((a) => ({
            id: a.id,
            tenantId: a.tenant_id,
            menuItemId: a.menu_item_id,
            name: a.name,
            priceCents: a.price_cents,
            isAvailable: a.is_available === 1,
          })),
      })),
    });
  });

  router.post('/cafes/:slug/tables/validate', (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: 'Cafe not found' });

    const { tableNumber, qrToken } = req.body || {};
    const db = getDb();

    let row:
      | { id: string; table_number: string; qr_code_token: string; seats: number; zone: string; is_active: number }
      | undefined;

    if (qrToken && String(qrToken).trim()) {
      row = db
        .prepare('SELECT * FROM cafe_tables WHERE tenant_id = ? AND qr_code_token = ? AND is_active = 1')
        .get(tenant.id, String(qrToken).trim().toUpperCase()) as typeof row;
    } else if (tableNumber && String(tableNumber).trim()) {
      const padded = String(tableNumber).trim().padStart(2, '0');
      row = db
        .prepare(
          'SELECT * FROM cafe_tables WHERE tenant_id = ? AND (table_number = ? OR table_number = ?) AND is_active = 1'
        )
        .get(tenant.id, String(tableNumber).trim(), padded) as typeof row;
    }

    if (!row) {
      return res.status(404).json({ error: 'Table not found or inactive for this cafe.' });
    }

    return res.json({
      id: row.id,
      tenantId: tenant.id,
      tableNumber: row.table_number,
      qrCodeToken: row.qr_code_token,
      seats: row.seats,
      zone: row.zone,
      isActive: true,
    });
  });

  router.post('/cafes/:slug/orders', orderLimiter, (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: 'Cafe not found' });

    try {
      const order = createAuthoritativeOrder(tenant.id, tenant.slug, req.body);
      return res.status(201).json(order);
    } catch (err) {
      if (err instanceof AppError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      console.error('Order creation failed:', err);
      return res.status(500).json({ error: 'Unable to create order' });
    }
  });

  router.get('/cafes/:slug/orders/lookup', (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: 'Cafe not found' });

    const numbersParam = String(req.query.numbers || '');
    const phoneParam = String(req.query.phone || '').trim();
    const db = getDb();

    let orderIds: Array<{ id: string }> = [];
    if (numbersParam.trim()) {
      const nums = numbersParam
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 20);
      if (nums.length > 0) {
        const placeholders = nums.map(() => '?').join(',');
        orderIds = db
          .prepare(`SELECT id FROM orders WHERE tenant_id = ? AND order_number IN (${placeholders}) ORDER BY created_at DESC`)
          .all(tenant.id, ...nums) as Array<{ id: string }>;
      }
    } else if (phoneParam.length >= 4) {
      orderIds = db
        .prepare('SELECT id FROM orders WHERE tenant_id = ? AND guest_phone = ? ORDER BY created_at DESC LIMIT 20')
        .all(tenant.id, phoneParam) as Array<{ id: string }>;
    }

    const orders = orderIds
      .map((r) => getFullOrder(tenant.id, r.id))
      .filter((o) => o !== null);

    res.json(orders);
  });

  router.get('/cafes/:slug/orders/:orderNumber', (req, res) => {
    const tenant = getTenantBySlug(req.params.slug);
    if (!tenant) return res.status(404).json({ error: 'Cafe not found' });

    const db = getDb();
    const row = db
      .prepare('SELECT id FROM orders WHERE tenant_id = ? AND order_number = ?')
      .get(tenant.id, req.params.orderNumber.toUpperCase()) as { id: string } | undefined;
    if (!row) return res.status(404).json({ error: 'Order not found' });

    const order = getFullOrder(tenant.id, row.id);
    return res.json(order);
  });

  // =========================================================================
  // 3. STAFF AUTHENTICATION
  // =========================================================================
  router.post('/auth/login', authLimiter, (req, res) => {
    const { tenantSlug, email, password } = req.body || {};
    if (!tenantSlug || !email || !password) {
      return res.status(400).json({ error: 'Cafe, email, and password are required' });
    }

    const tenant = getTenantBySlug(String(tenantSlug));
    if (!tenant) {
      return res.status(404).json({ error: 'Cafe not found' });
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT u.id as user_id, u.email, u.password_hash,
                ep.id as employee_id, ep.full_name, ep.is_active,
                r.code as role_code
         FROM users u
         JOIN employee_profiles ep ON ep.user_id = u.id
         JOIN roles r ON r.id = ep.role_id
         WHERE u.email = ? AND ep.tenant_id = ?`
      )
      .get(String(email).trim().toLowerCase(), tenant.id) as
      | {
          user_id: string;
          email: string;
          password_hash: string;
          employee_id: string;
          full_name: string;
          is_active: number;
          role_code: RoleCode;
        }
      | undefined;

    if (!row || !verifyPassword(String(password), row.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials for this cafe' });
    }

    if (row.is_active !== 1) {
      return res.status(403).json({ error: 'Employee account is disabled' });
    }

    const token = createSessionToken({
      sub: row.user_id,
      employeeId: row.employee_id,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      role: row.role_code,
      email: row.email,
      fullName: row.full_name,
    });

    res.json({
      token,
      employeeId: row.employee_id,
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      email: row.email,
      fullName: row.full_name,
      role: row.role_code,
    });
  });

  // =========================================================================
  // 4. KITCHEN & WAITER STAFF ROUTES (CHEF | WAITER | OWNER)
  // =========================================================================
  router.get(
    '/staff/:slug/orders',
    requireStaffAuth(['OWNER', 'CHEF', 'WAITER']),
    (req: StaffAuthRequest, res: Response) => {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const orders = listTenantOrders(req.tenantId!, { status, search, limit: 150 });
      res.json(orders);
    }
  );

  router.patch(
    '/staff/:slug/orders/:orderId/status',
    requireStaffAuth(['OWNER', 'CHEF', 'WAITER']),
    (req: StaffAuthRequest, res: Response) => {
      try {
        const nextStatus = req.body?.status as OrderStatus;
        if (!nextStatus) return res.status(400).json({ error: 'Target status is required' });
        const updated = transitionOrderStatus(
          req.tenantId!,
          req.params.slug,
          req.params.orderId,
          nextStatus,
          req.staff!
        );
        return res.json(updated);
      } catch (err) {
        if (err instanceof AppError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error('Status transition error:', err);
        return res.status(500).json({ error: 'Failed to update order status' });
      }
    }
  );

  router.patch(
    '/staff/:slug/orders/:orderId/items/:itemId/status',
    requireStaffAuth(['OWNER', 'CHEF']),
    (req: StaffAuthRequest, res: Response) => {
      try {
        const itemStatus = req.body?.itemStatus as OrderItemStatus;
        const updated = updateOrderItemStatus(
          req.tenantId!,
          req.params.slug,
          req.params.orderId,
          req.params.itemId,
          itemStatus,
          req.staff!
        );
        return res.json(updated);
      } catch (err) {
        if (err instanceof AppError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({ error: 'Failed to update item status' });
      }
    }
  );

  router.get(
    '/staff/:slug/notifications',
    requireStaffAuth(['OWNER', 'CHEF', 'WAITER']),
    (req: StaffAuthRequest, res: Response) => {
      const db = getDb();
      const rows = db
        .prepare(
          `SELECT * FROM notifications
           WHERE tenant_id = ? AND (target_role = ? OR ? = 'OWNER')
           ORDER BY created_at DESC LIMIT 30`
        )
        .all(req.tenantId!, req.staff!.role, req.staff!.role) as Array<{
        id: string;
        tenant_id: string;
        target_role: string;
        target_order_id: string | null;
        title: string;
        message: string;
        is_read: number;
        created_at: string;
      }>;

      res.json(
        rows.map((r) => ({
          id: r.id,
          tenantId: r.tenant_id,
          targetRole: r.target_role,
          targetOrderId: r.target_order_id,
          title: r.title,
          message: r.message,
          isRead: r.is_read === 1,
          createdAt: r.created_at,
        }))
      );
    }
  );

  router.patch(
    '/staff/:slug/notifications/read',
    requireStaffAuth(['OWNER', 'CHEF', 'WAITER']),
    (req: StaffAuthRequest, res: Response) => {
      const db = getDb();
      db.prepare('UPDATE notifications SET is_read = 1 WHERE tenant_id = ? AND (target_role = ? OR ? = \'OWNER\')').run(
        req.tenantId!,
        req.staff!.role,
        req.staff!.role
      );
      res.json({ ok: true });
    }
  );

  // =========================================================================
  // 5. OWNER / ADMIN ANALYTICS, MENU, SETTINGS, TABLES & EMPLOYEE RBAC
  // =========================================================================
  router.get(
    '/admin/:slug/analytics',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const range = typeof req.query.range === 'string' ? req.query.range : '30d';
      const from = typeof req.query.from === 'string' ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' ? req.query.to : undefined;
      const analytics = computeTenantAnalytics(req.tenantId!, range, from, to);
      res.json(analytics);
    }
  );

  router.get(
    '/admin/:slug/menu',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const db = getDb();
      const categories = db
        .prepare('SELECT * FROM menu_categories WHERE tenant_id = ? ORDER BY sort_order ASC')
        .all(req.tenantId!) as Array<{
        id: string;
        tenant_id: string;
        name: string;
        description: string;
        sort_order: number;
        is_active: number;
      }>;
      const items = db
        .prepare(
          `SELECT mi.*, COALESCE(ic.unit_cogs_cents, 0) as unit_cogs_cents
           FROM menu_items mi
           LEFT JOIN inventory_costs ic ON ic.menu_item_id = mi.id AND ic.tenant_id = mi.tenant_id
           WHERE mi.tenant_id = ? AND mi.is_archived = 0
           ORDER BY mi.sort_order ASC`
        )
        .all(req.tenantId!) as Array<{
        id: string;
        tenant_id: string;
        category_id: string;
        name: string;
        description: string;
        base_price_cents: number;
        image_url: string;
        is_available: number;
        is_sold_out: number;
        is_archived: number;
        sort_order: number;
        unit_cogs_cents: number;
      }>;
      const variants = db.prepare('SELECT * FROM menu_item_variants WHERE tenant_id = ?').all(req.tenantId!) as Array<{
        id: string;
        tenant_id: string;
        menu_item_id: string;
        group_name: string;
        name: string;
        price_delta_cents: number;
        is_default: number;
      }>;
      const addons = db.prepare('SELECT * FROM menu_item_addons WHERE tenant_id = ?').all(req.tenantId!) as Array<{
        id: string;
        tenant_id: string;
        menu_item_id: string;
        name: string;
        price_cents: number;
        is_available: number;
      }>;

      res.json({
        categories: categories.map((c) => ({
          id: c.id,
          tenantId: c.tenant_id,
          name: c.name,
          description: c.description,
          sortOrder: c.sort_order,
          isActive: c.is_active === 1,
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
          variants: variants
            .filter((v) => v.menu_item_id === it.id)
            .map((v) => ({
              id: v.id,
              tenantId: v.tenant_id,
              menuItemId: v.menu_item_id,
              groupName: v.group_name,
              name: v.name,
              priceDeltaCents: v.price_delta_cents,
              isDefault: v.is_default === 1,
            })),
          addons: addons
            .filter((a) => a.menu_item_id === it.id)
            .map((a) => ({
              id: a.id,
              tenantId: a.tenant_id,
              menuItemId: a.menu_item_id,
              name: a.name,
              priceCents: a.price_cents,
              isAvailable: a.is_available === 1,
            })),
        })),
      });
    }
  );

  router.post(
    '/admin/:slug/categories',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const { name, description } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Category name is required' });
      }
      const db = getDb();
      const countRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM menu_categories WHERE tenant_id = ?')
        .get(req.tenantId!) as { maxOrder: number };
      const id = uuid();
      db.prepare(
        'INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)'
      ).run(id, req.tenantId!, String(name).trim(), String(description || '').trim(), countRow.maxOrder + 1);
      broadcastToTenant(req.params.slug, { type: 'menu:updated', payload: {} });
      res.status(201).json({ id, name: String(name).trim() });
    }
  );

  router.patch(
    '/admin/:slug/categories/:id',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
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
        typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
        req.params.id,
        req.tenantId!
      );
      broadcastToTenant(req.params.slug, { type: 'menu:updated', payload: {} });
      res.json({ ok: true });
    }
  );

  router.post(
    '/admin/:slug/items',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const { categoryId, name, description, basePriceCents, unitCogsCents, imageUrl, variants, addons } = req.body || {};
      if (!categoryId || !name || typeof basePriceCents !== 'number' || basePriceCents < 0) {
        return res.status(400).json({ error: 'Category, name, and valid price are required' });
      }

      const db = getDb();
      const catCheck = db
        .prepare('SELECT id FROM menu_categories WHERE id = ? AND tenant_id = ?')
        .get(categoryId, req.tenantId!);
      if (!catCheck) return res.status(400).json({ error: 'Invalid category for this cafe' });

      const id = uuid();
      const now = new Date().toISOString();
      db.transaction(() => {
        const maxRow = db
          .prepare('SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM menu_items WHERE tenant_id = ?')
          .get(req.tenantId!) as { maxOrder: number };

        db.prepare(
          `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?)`
        ).run(
          id,
          req.tenantId!,
          categoryId,
          String(name).trim(),
          String(description || '').trim(),
          Math.round(basePriceCents),
          String(imageUrl || '').trim(),
          maxRow.maxOrder + 1
        );

        db.prepare(
          'INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(uuid(), req.tenantId!, id, Math.max(0, Math.round(unitCogsCents || 0)), 'Configured by owner', now);

        if (Array.isArray(variants)) {
          for (const v of variants) {
            db.prepare(
              'INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)'
            ).run(
              uuid(),
              req.tenantId!,
              id,
              v.groupName || 'Size',
              v.name,
              Math.round(v.priceDeltaCents || 0),
              v.isDefault ? 1 : 0
            );
          }
        }
        if (Array.isArray(addons)) {
          for (const a of addons) {
            db.prepare(
              'INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)'
            ).run(uuid(), req.tenantId!, id, a.name, Math.round(a.priceCents || 0));
          }
        }
      })();

      broadcastToTenant(req.params.slug, { type: 'menu:updated', payload: {} });
      res.status(201).json({ id });
    }
  );

  router.patch(
    '/admin/:slug/items/:id',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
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
        sortOrder,
      } = req.body || {};
      const db = getDb();
      const now = new Date().toISOString();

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
          typeof basePriceCents === 'number' ? Math.round(basePriceCents) : null,
          imageUrl ?? null,
          typeof isAvailable === 'boolean' ? (isAvailable ? 1 : 0) : null,
          typeof isSoldOut === 'boolean' ? (isSoldOut ? 1 : 0) : null,
          typeof isArchived === 'boolean' ? (isArchived ? 1 : 0) : null,
          typeof sortOrder === 'number' ? sortOrder : null,
          req.params.id,
          req.tenantId!
        );

        if (typeof unitCogsCents === 'number') {
          db.prepare(
            `INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at)
             VALUES (?, ?, ?, ?, 'Updated by owner', ?)
             ON CONFLICT(tenant_id, menu_item_id) DO UPDATE SET unit_cogs_cents = excluded.unit_cogs_cents, updated_at = excluded.updated_at`
          ).run(uuid(), req.tenantId!, req.params.id, Math.max(0, Math.round(unitCogsCents)), now);
        }
      })();

      broadcastToTenant(req.params.slug, { type: 'menu:updated', payload: {} });
      res.json({ ok: true });
    }
  );

  // Expenses Management
  router.get(
    '/admin/:slug/expenses',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const db = getDb();
      const rows = db
        .prepare('SELECT * FROM expenses WHERE tenant_id = ? ORDER BY expense_date DESC, created_at DESC')
        .all(req.tenantId!) as Array<{
        id: string;
        tenant_id: string;
        category: string;
        description: string;
        amount_cents: number;
        expense_date: string;
        created_at: string;
      }>;
      res.json(
        rows.map((r) => ({
          id: r.id,
          tenantId: r.tenant_id,
          category: r.category,
          description: r.description,
          amountCents: r.amount_cents,
          expenseDate: r.expense_date,
          createdAt: r.created_at,
        }))
      );
    }
  );

  router.post(
    '/admin/:slug/expenses',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const { category, description, amountCents, expenseDate } = req.body || {};
      if (!category || !description || typeof amountCents !== 'number' || amountCents <= 0) {
        return res.status(400).json({ error: 'Category, description, and positive amount are required' });
      }
      const db = getDb();
      const id = uuid();
      const dateStr = (expenseDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      db.prepare(
        'INSERT INTO expenses (id, tenant_id, category, description, amount_cents, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(id, req.tenantId!, String(category).trim(), String(description).trim(), Math.round(amountCents), dateStr, new Date().toISOString());
      res.status(201).json({ id });
    }
  );

  router.delete(
    '/admin/:slug/expenses/:id',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const db = getDb();
      db.prepare('DELETE FROM expenses WHERE id = ? AND tenant_id = ?').run(req.params.id, req.tenantId!);
      res.json({ ok: true });
    }
  );

  // Cafe Branding & Settings Management
  router.patch(
    '/admin/:slug/cafe',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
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
            req.tenantId!
          );
          if (branding.appName) {
            db.prepare('UPDATE tenants SET name = ? WHERE id = ?').run(branding.appName, req.tenantId!);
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
            typeof settings.taxRateBps === 'number' ? settings.taxRateBps : null,
            typeof settings.serviceFeeBps === 'number' ? settings.serviceFeeBps : null,
            settings.openingHours ?? null,
            settings.address ?? null,
            settings.city ?? null,
            settings.phone ?? null,
            settings.email ?? null,
            settings.mapsUrl ?? null,
            settings.instagramUrl ?? null,
            settings.facebookUrl ?? null,
            req.tenantId!
          );
        }
        if (Array.isArray(gallery)) {
          db.prepare('DELETE FROM gallery_images WHERE tenant_id = ?').run(req.tenantId!);
          gallery.forEach((g: { imageUrl: string; caption?: string }, idx: number) => {
            if (g.imageUrl) {
              db.prepare(
                'INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, ?)'
              ).run(uuid(), req.tenantId!, g.imageUrl, g.caption || '', idx + 1);
            }
          });
        }
      })();
      broadcastToTenant(req.params.slug, { type: 'cafe:updated', payload: {} });
      res.json({ ok: true });
    }
  );

  // Tables Management
  router.post(
    '/admin/:slug/tables',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const { tableNumber, seats, zone } = req.body || {};
      if (!tableNumber || !String(tableNumber).trim()) {
        return res.status(400).json({ error: 'Table number is required' });
      }
      const db = getDb();
      const num = String(tableNumber).trim().padStart(2, '0');
      const token = `${req.params.slug.slice(0, 2).toUpperCase()}-T${num}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const id = uuid();
      try {
        db.prepare(
          'INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)'
        ).run(id, req.tenantId!, num, token, Number(seats) || 2, String(zone || 'Main Dining'));
        res.status(201).json({ id, tableNumber: num, qrCodeToken: token });
      } catch {
        res.status(409).json({ error: `Table ${num} already exists` });
      }
    }
  );

  router.patch(
    '/admin/:slug/tables/:id',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const { seats, zone, isActive } = req.body || {};
      const db = getDb();
      db.prepare(
        `UPDATE cafe_tables
         SET seats = COALESCE(?, seats),
             zone = COALESCE(?, zone),
             is_active = COALESCE(?, is_active)
         WHERE id = ? AND tenant_id = ?`
      ).run(
        typeof seats === 'number' ? seats : null,
        zone ?? null,
        typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
        req.params.id,
        req.tenantId!
      );
      res.json({ ok: true });
    }
  );

  // Employee & Activity Logs Management
  router.get(
    '/admin/:slug/employees',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const db = getDb();
      const employees = db
        .prepare(
          `SELECT ep.id, ep.tenant_id, ep.user_id, u.email, r.code as role, ep.full_name, ep.is_active, ep.created_at
           FROM employee_profiles ep
           JOIN users u ON u.id = ep.user_id
           JOIN roles r ON r.id = ep.role_id
           WHERE ep.tenant_id = ?
           ORDER BY ep.created_at ASC`
        )
        .all(req.tenantId!) as Array<{
        id: string;
        tenant_id: string;
        user_id: string;
        email: string;
        role: RoleCode;
        full_name: string;
        is_active: number;
        created_at: string;
      }>;

      const logs = db
        .prepare(
          `SELECT eal.*, ep.full_name as employee_name
           FROM employee_activity_logs eal
           JOIN employee_profiles ep ON ep.id = eal.employee_id
           WHERE eal.tenant_id = ?
           ORDER BY eal.created_at DESC LIMIT 40`
        )
        .all(req.tenantId!) as Array<{
        id: string;
        tenant_id: string;
        employee_id: string;
        employee_name: string;
        action: string;
        entity_type: string;
        entity_id: string;
        metadata_json: string;
        created_at: string;
      }>;

      res.json({
        employees: employees.map((e) => ({
          id: e.id,
          tenantId: e.tenant_id,
          userId: e.user_id,
          email: e.email,
          role: e.role,
          fullName: e.full_name,
          isActive: e.is_active === 1,
          createdAt: e.created_at,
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
          createdAt: l.created_at,
        })),
      });
    }
  );

  router.post(
    '/admin/:slug/employees',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const { fullName, email, password, role } = req.body || {};
      if (!fullName || !email || !password || !['OWNER', 'CHEF', 'WAITER'].includes(role)) {
        return res.status(400).json({ error: 'Full name, email, password, and valid role are required' });
      }
      const db = getDb();
      const cleanEmail = String(email).trim().toLowerCase();
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
      if (existing) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }
      const roleRow = db.prepare('SELECT id FROM roles WHERE code = ?').get(role) as { id: string };
      const now = new Date().toISOString();
      const userId = uuid();
      const empId = uuid();

      db.transaction(() => {
        db.prepare('INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)').run(
          userId,
          cleanEmail,
          hashPassword(String(password)),
          String(fullName).trim(),
          now
        );
        db.prepare(
          'INSERT INTO employee_profiles (id, tenant_id, user_id, role_id, full_name, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
        ).run(empId, req.tenantId!, userId, roleRow.id, String(fullName).trim(), now);
        db.prepare(
          'INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          uuid(),
          req.tenantId!,
          req.staff!.employeeId,
          'EMPLOYEE_CREATED',
          'EMPLOYEE',
          empId,
          JSON.stringify({ fullName, role }),
          now
        );
      })();

      res.status(201).json({ id: empId });
    }
  );

  router.patch(
    '/admin/:slug/employees/:id',
    requireStaffAuth(['OWNER']),
    (req: StaffAuthRequest, res: Response) => {
      const { isActive, role, newPassword } = req.body || {};
      const db = getDb();
      const emp = db
        .prepare('SELECT id, user_id FROM employee_profiles WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, req.tenantId!) as { id: string; user_id: string } | undefined;
      if (!emp) return res.status(404).json({ error: 'Employee not found' });

      const now = new Date().toISOString();
      db.transaction(() => {
        if (typeof isActive === 'boolean') {
          db.prepare('UPDATE employee_profiles SET is_active = ? WHERE id = ? AND tenant_id = ?').run(
            isActive ? 1 : 0,
            emp.id,
            req.tenantId!
          );
        }
        if (role && ['OWNER', 'CHEF', 'WAITER'].includes(role)) {
          const roleRow = db.prepare('SELECT id FROM roles WHERE code = ?').get(role) as { id: string };
          db.prepare('UPDATE employee_profiles SET role_id = ? WHERE id = ? AND tenant_id = ?').run(
            roleRow.id,
            emp.id,
            req.tenantId!
          );
        }
        if (newPassword && String(newPassword).length >= 6) {
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
            hashPassword(String(newPassword)),
            emp.user_id
          );
        }
        db.prepare(
          'INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          uuid(),
          req.tenantId!,
          req.staff!.employeeId,
          newPassword ? 'EMPLOYEE_ACCESS_RESET' : 'EMPLOYEE_UPDATED',
          'EMPLOYEE',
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
