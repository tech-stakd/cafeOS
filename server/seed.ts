import crypto from 'node:crypto';
import { hashPassword } from './auth.ts';
import { getDb } from './db.ts';

const uuid = () => crypto.randomUUID();

function isoDaysAgo(daysAgo: number, hour = 10, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function isoMinutesAgo(minutesAgo: number): string {
  const d = new Date(Date.now() - minutesAgo * 60_000);
  return d.toISOString();
}

function dateOnlyDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

export function seedIfEmpty() {
  const db = getDb();
  const existing = db.prepare('SELECT COUNT(*) as c FROM tenants').get() as { c: number };
  if (existing.c > 0) return;

  const seedTx = db.transaction(() => {
    const now = new Date().toISOString();

    // Roles
    const roleOwnerId = uuid();
    const roleChefId = uuid();
    const roleWaiterId = uuid();
    db.prepare('INSERT INTO roles (id, code) VALUES (?, ?)').run(roleOwnerId, 'OWNER');
    db.prepare('INSERT INTO roles (id, code) VALUES (?, ?)').run(roleChefId, 'CHEF');
    db.prepare('INSERT INTO roles (id, code) VALUES (?, ?)').run(roleWaiterId, 'WAITER');

    const demoPassHash = hashPassword('CafeOS!2026');

    const createUserAndEmployee = (
      tenantId: string,
      email: string,
      fullName: string,
      roleId: string
    ): string => {
      const userId = uuid();
      const empId = uuid();
      db.prepare(
        'INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(userId, email, demoPassHash, fullName, now);
      db.prepare(
        'INSERT INTO employee_profiles (id, tenant_id, user_id, role_id, full_name, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
      ).run(empId, tenantId, userId, roleId, fullName, now);
      return empId;
    };

    // =========================================================================
    // TENANT 1: ROAST & EMBER (Portland, OR)
    // =========================================================================
    const t1 = uuid();
    db.prepare('INSERT INTO tenants (id, slug, name, status, created_at) VALUES (?, ?, ?, ?, ?)').run(
      t1,
      'roast-ember',
      'Roast & Ember',
      'ACTIVE',
      now
    );

    db.prepare(
      `INSERT INTO cafe_branding (tenant_id, app_name, tagline, logo_url, cover_url, primary_color, secondary_color)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t1,
      'Roast & Ember',
      'Small-Batch Roastery & Sourdough Bakehouse',
      '/src/assets/images/menu_latte_art_1796196726729.jpg',
      '/src/assets/images/cafe_hero_roast_ember_1796196726877.jpg',
      '#292524',
      '#B45309'
    );

    db.prepare(
      `INSERT INTO cafe_settings (tenant_id, currency, tax_rate_bps, service_fee_bps, opening_hours, address, city, phone, email, maps_url, instagram_url, facebook_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t1,
      'USD',
      850,
      0,
      'Mon-Fri 7:00 AM - 6:00 PM · Sat-Sun 8:00 AM - 5:00 PM',
      '418 NW 11th Ave, Pearl District',
      'Portland, OR 97209',
      '(503) 555-0148',
      'hello@roastember.com',
      'https://maps.google.com/?q=418+NW+11th+Ave+Portland+OR',
      'https://instagram.com/roastandemberpdx',
      'https://facebook.com/roastandemberpdx'
    );

    const t1Owner = createUserAndEmployee(t1, 'owner@roastember.com', 'Elena Vance', roleOwnerId);
    const t1Chef1 = createUserAndEmployee(t1, 'chef1@roastember.com', 'Marco Rossi', roleChefId);
    createUserAndEmployee(t1, 'chef2@roastember.com', 'Sora Takahashi', roleChefId);
    const t1Waiter1 = createUserAndEmployee(t1, 'waiter1@roastember.com', 'Liam Brooks', roleWaiterId);
    createUserAndEmployee(t1, 'waiter2@roastember.com', 'Maya Chen', roleWaiterId);

    const t1Gallery = [
      { url: '/src/assets/images/cafe_hero_roast_ember_1796196726877.jpg', cap: 'Our sunlit travertine espresso bar & roastery' },
      { url: '/src/assets/images/menu_latte_art_1796196726729.jpg', cap: 'Single-origin microfoam pours roasted in-house' },
      { url: '/src/assets/images/menu_chocolate_croissant_1796196726410.jpg', cap: '72-hour laminated Valrhona pain au chocolat' },
      { url: '/src/assets/images/menu_avocado_tartine_1796196727020.jpg', cap: 'Organic country sourdough tartines served all day' },
    ];
    t1Gallery.forEach((g, idx) => {
      db.prepare('INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, ?)').run(
        uuid(),
        t1,
        g.url,
        g.cap,
        idx + 1
      );
    });

    const t1Tables = [
      { id: uuid(), num: '01', token: 'RE-T01', seats: 2, zone: 'Window Bar' },
      { id: uuid(), num: '02', token: 'RE-T02', seats: 2, zone: 'Window Bar' },
      { id: uuid(), num: '03', token: 'RE-T03', seats: 4, zone: 'Main Dining' },
      { id: uuid(), num: '04', token: 'RE-T04', seats: 4, zone: 'Main Dining' },
      { id: uuid(), num: '05', token: 'RE-T05', seats: 4, zone: 'Roastery Alcove' },
      { id: uuid(), num: '06', token: 'RE-T06', seats: 6, zone: 'Courtyard Patio' },
    ];
    for (const tb of t1Tables) {
      db.prepare(
        'INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)'
      ).run(tb.id, t1, tb.num, tb.token, tb.seats, tb.zone);
    }

    const catEspresso = uuid();
    const catMatcha = uuid();
    const catBakery = uuid();
    const catKitchen = uuid();
    db.prepare('INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
      catEspresso, t1, 'Espresso & Coffee', 'Single-origin espresso & slow pour-overs', 1
    );
    db.prepare('INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
      catMatcha, t1, 'Matcha & Botanicals', 'Ceremonial Uji matcha & house-steeped teas', 2
    );
    db.prepare('INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
      catBakery, t1, 'Artisan Bakery', 'Naturally leavened viennoiserie baked at 5 AM', 3
    );
    db.prepare('INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
      catKitchen, t1, 'All-Day Tartines', 'Savory plates on stone-milled sourdough', 4
    );

    const itemsData = [
      {
        id: uuid(), cat: catEspresso, name: 'Coffee Latte',
        desc: 'Velvety double ristretto over textured local milk with subtle caramel & toasted hazelnut notes.',
        price: 550, cogs: 145, img: '/src/assets/images/menu_latte_art_1796196726729.jpg', soldOut: 0, avail: 1,
        hasDrinkMods: true,
      },
      {
        id: uuid(), cat: catEspresso, name: 'Honey Cardamom Cortado',
        desc: 'Equal parts washed Ethiopian espresso and steamed whole milk infused with crushed green cardamom.',
        price: 525, cogs: 135, img: '/src/assets/images/menu_latte_art_1796196726729.jpg', soldOut: 0, avail: 1,
        hasDrinkMods: true,
      },
      {
        id: uuid(), cat: catEspresso, name: 'Kyoto Slow Cold Brew',
        desc: '18-hour cold-extracted Colombian single origin served over hand-carved crystal ice.',
        price: 575, cogs: 120, img: '', soldOut: 0, avail: 1,
        hasDrinkMods: true,
      },
      {
        id: uuid(), cat: catEspresso, name: 'Single-Origin V60 Pour Over',
        desc: 'Hand-poured Gesha micro-lot with jasmine, bergamot, and white peach clarity.',
        price: 675, cogs: 195, img: '', soldOut: 0, avail: 1,
        hasDrinkMods: false,
      },
      {
        id: uuid(), cat: catMatcha, name: 'Ceremonial Iced Matcha',
        desc: 'First-harvest Uji matcha hand-whisked to order over silky barista oat milk.',
        price: 625, cogs: 185, img: '/src/assets/images/menu_iced_matcha_1796196726929.jpg', soldOut: 0, avail: 1,
        hasDrinkMods: true,
      },
      {
        id: uuid(), cat: catMatcha, name: 'Spiced Masala Chai Fog',
        desc: 'House-simmered Assam black tea with fresh ginger root, star anise, and vanilla microfoam.',
        price: 550, cogs: 130, img: '', soldOut: 0, avail: 1,
        hasDrinkMods: true,
      },
      {
        id: uuid(), cat: catBakery, name: 'Chocolate Croissant',
        desc: 'Crisp honeycomb-layered croissant wrapped around two batons of 70% dark Valrhona chocolate.',
        price: 525, cogs: 165, img: '/src/assets/images/menu_chocolate_croissant_1796196726410.jpg', soldOut: 0, avail: 1,
        hasDrinkMods: false,
      },
      {
        id: uuid(), cat: catBakery, name: 'Brown Butter Kouign-Amann',
        desc: 'Caramelized Breton pastry laminated with cultured Normandy butter and Maldon sea salt.',
        price: 500, cogs: 150, img: '', soldOut: 0, avail: 1,
        hasDrinkMods: false,
      },
      {
        id: uuid(), cat: catBakery, name: 'Pistachio Rosewater Bostock',
        desc: 'Twice-baked brioche soaked in orange blossom syrup with roasted Sicilian pistachio frangipane.',
        price: 575, cogs: 190, img: '', soldOut: 1, avail: 1, // Marked sold out so customers see availability state!
        hasDrinkMods: false,
      },
      {
        id: uuid(), cat: catKitchen, name: 'Sourdough Avocado Tartine',
        desc: 'Thick-cut country levain, crushed Hass avocado, shaved watermelon radish, sesame & flaky salt.',
        price: 1350, cogs: 420, img: '/src/assets/images/menu_avocado_tartine_1796196727020.jpg', soldOut: 0, avail: 1,
        hasDrinkMods: false,
      },
      {
        id: uuid(), cat: catKitchen, name: 'Soft-Scrambled Brioche Roll',
        desc: 'Pasture-raised eggs folded with chives, aged white cheddar, and caramelized shallots.',
        price: 1250, cogs: 390, img: '', soldOut: 0, avail: 1,
        hasDrinkMods: false,
      },
    ];

    const itemIds: Record<string, string> = {};
    itemsData.forEach((it, idx) => {
      itemIds[it.name] = it.id;
      db.prepare(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(it.id, t1, it.cat, it.name, it.desc, it.price, it.img, it.avail, it.soldOut, idx + 1);

      db.prepare(
        'INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(uuid(), t1, it.id, it.cogs, 'Standard recipe COGS', now);

      if (it.hasDrinkMods) {
        // Size group
        db.prepare('INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          uuid(), t1, it.id, 'Size', 'Regular (12 oz)', 0, 1
        );
        db.prepare('INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          uuid(), t1, it.id, 'Size', 'Large (16 oz)', 100, 0
        );
        // Milk group
        db.prepare('INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          uuid(), t1, it.id, 'Milk', 'Whole Pasture Milk', 0, 1
        );
        db.prepare('INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          uuid(), t1, it.id, 'Milk', 'Barista Oat Milk', 75, 0
        );
        db.prepare('INSERT INTO menu_item_variants (id, tenant_id, menu_item_id, group_name, name, price_delta_cents, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          uuid(), t1, it.id, 'Milk', 'Organic Almond Milk', 75, 0
        );
        // Addons
        db.prepare('INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)').run(
          uuid(), t1, it.id, 'Extra Espresso Shot', 150
        );
        db.prepare('INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)').run(
          uuid(), t1, it.id, 'Madagascar Vanilla Syrup', 75
        );
      } else if (it.cat === catKitchen) {
        db.prepare('INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)').run(
          uuid(), t1, it.id, 'Poached Pasture Egg', 250
        );
        db.prepare('INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)').run(
          uuid(), t1, it.id, 'Smoked Chili Crisp', 100
        );
      } else {
        db.prepare('INSERT INTO menu_item_addons (id, tenant_id, menu_item_id, name, price_cents, is_available) VALUES (?, ?, ?, ?, ?, 1)').run(
          uuid(), t1, it.id, 'Warm Pastry Service', 0
        );
      }
    });

    // Helper to insert realistic historical & live orders for Tenant 1
    let ordSeq = 1001;
    const insertSeedOrder = (opts: {
      tableIdx: number;
      guestName: string;
      guestPhone: string;
      status: string;
      createdAt: string;
      instructions?: string;
      assignedWaiter?: string | null;
      lines: Array<{ name: string; qty: number; unitPrice: number; modLabel?: string; modPrice?: number }>;
    }) => {
      const orderId = uuid();
      const orderNumber = `ORD-${ordSeq++}`;
      const custId = uuid();
      db.prepare('INSERT INTO customer_profiles (id, tenant_id, name, phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        custId, t1, opts.guestName, opts.guestPhone, '', opts.createdAt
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
        orderId, t1, orderNumber, t1Tables[opts.tableIdx].id, custId, opts.guestName, opts.guestPhone,
        opts.status, subtotal, tax, total, opts.instructions || '', `seed-${orderNumber}`,
        opts.assignedWaiter || null, opts.createdAt, opts.createdAt
      );

      for (const l of opts.lines) {
        const oiId = uuid();
        const itemStatus =
          opts.status === 'DELIVERED' || opts.status === 'READY' || opts.status === 'ASSIGNED'
            ? 'READY'
            : opts.status === 'PREPARING'
            ? 'PREPARING'
            : 'PENDING';
        db.prepare(
          `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, item_name_snapshot, quantity, unit_price_cents, item_status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')`
        ).run(oiId, t1, orderId, itemIds[l.name], l.name, l.qty, l.unitPrice + (l.modPrice || 0), itemStatus);
        if (l.modLabel) {
          db.prepare(
            'INSERT INTO order_item_customizations (id, tenant_id, order_item_id, type, label, price_delta_cents) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(uuid(), t1, oiId, 'VARIANT', l.modLabel, l.modPrice || 0);
        }
      }

      db.prepare(
        'INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, NULL, ?, NULL, ?)'
      ).run(uuid(), t1, orderId, 'NEW', opts.createdAt);

      if (opts.status !== 'NEW') {
        db.prepare(
          'INSERT INTO order_status_history (id, tenant_id, order_id, previous_status, new_status, changed_by_employee_id, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(uuid(), t1, orderId, 'NEW', opts.status, t1Chef1, opts.createdAt);
      }

      db.prepare(
        'INSERT INTO payments (id, tenant_id, order_id, method, status, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        uuid(),
        t1,
        orderId,
        'CARD_DEMO',
        opts.status === 'CANCELLED' ? 'REFUNDED' : 'PAID',
        total,
        opts.createdAt
      );
    };

    // Live active queue orders (Today, recent minutes)
    insertSeedOrder({
      tableIdx: 4, guestName: 'Claire Bennett', guestPhone: '503-555-0191', status: 'NEW',
      createdAt: isoMinutesAgo(3), instructions: 'Extra hot please, oat milk on the latte.',
      lines: [
        { name: 'Coffee Latte', qty: 2, unitPrice: 550, modLabel: 'Barista Oat Milk', modPrice: 75 },
        { name: 'Chocolate Croissant', qty: 1, unitPrice: 525 },
      ],
    });
    insertSeedOrder({
      tableIdx: 1, guestName: 'Devon Park', guestPhone: '503-555-0182', status: 'PREPARING',
      createdAt: isoMinutesAgo(9), instructions: 'Allergy note: no sesame on tartine.',
      lines: [
        { name: 'Sourdough Avocado Tartine', qty: 1, unitPrice: 1350 },
        { name: 'Ceremonial Iced Matcha', qty: 1, unitPrice: 625, modLabel: 'Barista Oat Milk', modPrice: 75 },
      ],
    });
    insertSeedOrder({
      tableIdx: 2, guestName: 'Hannah Sterling', guestPhone: '503-555-0133', status: 'READY',
      createdAt: isoMinutesAgo(14),
      lines: [
        { name: 'Honey Cardamom Cortado', qty: 2, unitPrice: 525 },
        { name: 'Brown Butter Kouign-Amann', qty: 2, unitPrice: 500 },
      ],
    });

    // Completed orders today
    insertSeedOrder({
      tableIdx: 0, guestName: 'Noah Alvarez', guestPhone: '503-555-0144', status: 'DELIVERED',
      assignedWaiter: t1Waiter1, createdAt: isoDaysAgo(0, 8, 25),
      lines: [
        { name: 'Coffee Latte', qty: 2, unitPrice: 550 },
        { name: 'Sourdough Avocado Tartine', qty: 1, unitPrice: 1350 },
      ],
    });
    insertSeedOrder({
      tableIdx: 3, guestName: 'Sophia Patel', guestPhone: '503-555-0155', status: 'DELIVERED',
      assignedWaiter: t1Waiter1, createdAt: isoDaysAgo(0, 9, 40),
      lines: [
        { name: 'Ceremonial Iced Matcha', qty: 2, unitPrice: 625, modLabel: 'Barista Oat Milk', modPrice: 75 },
        { name: 'Chocolate Croissant', qty: 2, unitPrice: 525 },
        { name: 'Soft-Scrambled Brioche Roll', qty: 1, unitPrice: 1250 },
      ],
    });

    // Yesterday & Past 7 Days & Past 30 Days historical orders
    const historicalSpread = [
      { days: 1, hr: 8, name: 'Lucas Grant', lines: [{ name: 'Coffee Latte', qty: 3, unitPrice: 550 }, { name: 'Chocolate Croissant', qty: 2, unitPrice: 525 }], status: 'DELIVERED' },
      { days: 1, hr: 11, name: 'Maya Lin', lines: [{ name: 'Sourdough Avocado Tartine', qty: 2, unitPrice: 1350 }, { name: 'Kyoto Slow Cold Brew', qty: 2, unitPrice: 575 }], status: 'DELIVERED' },
      { days: 2, hr: 9, name: 'Ethan Cole', lines: [{ name: 'Coffee Latte', qty: 2, unitPrice: 550 }, { name: 'Brown Butter Kouign-Amann', qty: 3, unitPrice: 500 }], status: 'DELIVERED' },
      { days: 2, hr: 14, name: 'Ava Morales', lines: [{ name: 'Ceremonial Iced Matcha', qty: 2, unitPrice: 625 }], status: 'CANCELLED' },
      { days: 3, hr: 10, name: 'Oliver Reed', lines: [{ name: 'Single-Origin V60 Pour Over', qty: 2, unitPrice: 675 }, { name: 'Soft-Scrambled Brioche Roll', qty: 2, unitPrice: 1250 }], status: 'DELIVERED' },
      { days: 4, hr: 8, name: 'Chloe Kim', lines: [{ name: 'Coffee Latte', qty: 4, unitPrice: 550 }, { name: 'Chocolate Croissant', qty: 3, unitPrice: 525 }], status: 'DELIVERED' },
      { days: 5, hr: 12, name: 'Julian Mercer', lines: [{ name: 'Sourdough Avocado Tartine', qty: 3, unitPrice: 1350 }, { name: 'Honey Cardamom Cortado', qty: 2, unitPrice: 525 }], status: 'DELIVERED' },
      { days: 6, hr: 9, name: 'Isla Vance', lines: [{ name: 'Spiced Masala Chai Fog', qty: 2, unitPrice: 550 }, { name: 'Coffee Latte', qty: 2, unitPrice: 550 }], status: 'DELIVERED' },
      { days: 9, hr: 10, name: 'Mason Price', lines: [{ name: 'Coffee Latte', qty: 5, unitPrice: 550 }, { name: 'Sourdough Avocado Tartine', qty: 2, unitPrice: 1350 }], status: 'DELIVERED' },
      { days: 14, hr: 11, name: 'Aria Foster', lines: [{ name: 'Ceremonial Iced Matcha', qty: 4, unitPrice: 625 }, { name: 'Chocolate Croissant', qty: 4, unitPrice: 525 }], status: 'DELIVERED' },
      { days: 21, hr: 9, name: 'Owen Hughes', lines: [{ name: 'Coffee Latte', qty: 6, unitPrice: 550 }, { name: 'Soft-Scrambled Brioche Roll', qty: 3, unitPrice: 1250 }], status: 'DELIVERED' },
    ];

    for (const h of historicalSpread) {
      insertSeedOrder({
        tableIdx: h.days % t1Tables.length,
        guestName: h.name,
        guestPhone: '503-555-0100',
        status: h.status,
        assignedWaiter: h.status === 'DELIVERED' ? t1Waiter1 : null,
        createdAt: isoDaysAgo(h.days, h.hr, 15),
        lines: h.lines,
      });
    }

    // Operating Expenses for Tenant 1
    const expensesT1 = [
      { cat: 'Wholesale Beans & Dairy', desc: 'Heartwood Roasters & Clover Organic Delivery', amt: 14500, days: 0 },
      { cat: 'Bakery Ingredients', desc: 'Normandy cultured butter & Valrhona batons', amt: 9800, days: 2 },
      { cat: 'Staff Payroll', desc: 'Weekly barista & kitchen shift wages', amt: 18500, days: 5 },
      { cat: 'Utilities & Lease', desc: 'Monthly Pearl District storefront utilities', amt: 12000, days: 12 },
    ];
    for (const ex of expensesT1) {
      db.prepare(
        'INSERT INTO expenses (id, tenant_id, category, description, amount_cents, expense_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(uuid(), t1, ex.cat, ex.desc, ex.amt, dateOnlyDaysAgo(ex.days), now);
    }

    db.prepare(
      'INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, NULL, ?, ?, 0, ?)'
    ).run(uuid(), t1, 'CHEF', 'New Dine-In Ticket', 'Table 05 placed ORD-1001 (2x Coffee Latte, 1x Chocolate Croissant)', isoMinutesAgo(3));
    db.prepare(
      'INSERT INTO notifications (id, tenant_id, target_role, target_order_id, title, message, is_read, created_at) VALUES (?, ?, ?, NULL, ?, ?, 0, ?)'
    ).run(uuid(), t1, 'WAITER', 'Order Ready for Delivery', 'ORD-1003 for Table 03 is ready at the pass.', isoMinutesAgo(1));

    db.prepare(
      'INSERT INTO employee_activity_logs (id, tenant_id, employee_id, action, entity_type, entity_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(uuid(), t1, t1Owner, 'CAFE_LAUNCHED', 'TENANT', t1, '{"note":"Initial store configuration completed"}', now);

    // =========================================================================
    // TENANT 2: JUNIPER MATCHA & BAKEHOUSE (Seattle, WA) - Isolation Verification
    // =========================================================================
    const t2 = uuid();
    db.prepare('INSERT INTO tenants (id, slug, name, status, created_at) VALUES (?, ?, ?, ?, ?)').run(
      t2,
      'juniper-matcha',
      'Juniper Matcha & Bakehouse',
      'ACTIVE',
      now
    );

    db.prepare(
      `INSERT INTO cafe_branding (tenant_id, app_name, tagline, logo_url, cover_url, primary_color, secondary_color)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t2,
      'Juniper Matcha',
      'Stone-Milled Kyoto Matcha & Japanese Milk Bread',
      '/src/assets/images/menu_iced_matcha_1796196726929.jpg',
      '/src/assets/images/cafe_hero_juniper_1796196726386.jpg',
      '#14532D',
      '#A16207'
    );

    db.prepare(
      `INSERT INTO cafe_settings (tenant_id, currency, tax_rate_bps, service_fee_bps, opening_hours, address, city, phone, email, maps_url, instagram_url, facebook_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      t2,
      'USD',
      1025,
      0,
      'Tue-Sun 7:30 AM - 6:00 PM',
      '1420 E Pine St, Capitol Hill',
      'Seattle, WA 98122',
      '(206) 555-0194',
      'hi@junipermatcha.com',
      'https://maps.google.com/?q=1420+E+Pine+St+Seattle+WA',
      'https://instagram.com/junipermatchaseattle',
      'https://facebook.com/junipermatchaseattle'
    );

    createUserAndEmployee(t2, 'owner@junipermatcha.com', 'Kenji Sato', roleOwnerId);
    createUserAndEmployee(t2, 'chef1@junipermatcha.com', 'Aoi Nakamura', roleChefId);
    createUserAndEmployee(t2, 'chef2@junipermatcha.com', 'Samira Patel', roleChefId);
    createUserAndEmployee(t2, 'waiter1@junipermatcha.com', 'Theo Morales', roleWaiterId);
    createUserAndEmployee(t2, 'waiter2@junipermatcha.com', 'Nina Walsh', roleWaiterId);

    db.prepare('INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, 1)').run(
      uuid(), t2, '/src/assets/images/cafe_hero_juniper_1796196726386.jpg', 'Hand-whisked matcha bar on Capitol Hill'
    );
    db.prepare('INSERT INTO gallery_images (id, tenant_id, image_url, caption, sort_order) VALUES (?, ?, ?, ?, 2)').run(
      uuid(), t2, '/src/assets/images/menu_iced_matcha_1796196726929.jpg', 'Ceremonial iced matcha layered over oat milk'
    );

    const t2Tables = ['01', '02', '03', '04', '05'].map((num) => {
      const id = uuid();
      db.prepare(
        'INSERT INTO cafe_tables (id, tenant_id, table_number, qr_code_token, seats, zone, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)'
      ).run(id, t2, num, `JM-T${num}`, 2, 'Cedar Counter');
      return { id, num };
    });

    const jCatTea = uuid();
    const jCatSweets = uuid();
    db.prepare('INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1, 1)').run(
      jCatTea, t2, 'Ceremonial Matcha & Hojicha', 'Whisked to order from Uji & Wazuka farms'
    );
    db.prepare('INSERT INTO menu_categories (id, tenant_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, 2, 1)').run(
      jCatSweets, t2, 'Shokupan & Pastries', 'Soft Japanese milk bread & seasonal bakes'
    );

    const jItems = [
      { id: uuid(), cat: jCatTea, name: 'Uji Ceremonial Matcha Latte', desc: 'Single-cultivar Samidori matcha whisked with bamboo chasen.', price: 650, cogs: 195, img: '/src/assets/images/menu_iced_matcha_1796196726929.jpg' },
      { id: uuid(), cat: jCatTea, name: 'Roasted Hojicha Espresso Tonic', desc: 'Toasty Kyoto hojicha paired with yuzu botanical tonic.', price: 625, cogs: 170, img: '' },
      { id: uuid(), cat: jCatTea, name: 'Black Sesame Oat Latte', desc: 'House-ground toasted black sesame paste with espresso.', price: 600, cogs: 165, img: '/src/assets/images/menu_latte_art_1796196726729.jpg' },
      { id: uuid(), cat: jCatSweets, name: 'Matcha Cream Brioche', desc: 'Fluffy Hokkaido milk bun filled with ceremonial matcha custard.', price: 575, cogs: 180, img: '/src/assets/images/menu_chocolate_croissant_1796196726410.jpg' },
      { id: uuid(), cat: jCatSweets, name: 'Yuzu Honey Sourdough Toast', desc: 'Thick-sliced shokupan with whipped cultured butter & yuzu marmalade.', price: 950, cogs: 260, img: '/src/assets/images/menu_avocado_tartine_1796196727020.jpg' },
    ];
    jItems.forEach((it, idx) => {
      db.prepare(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, description, base_price_cents, image_url, is_available, is_sold_out, is_archived, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, ?)`
      ).run(it.id, t2, it.cat, it.name, it.desc, it.price, it.img, idx + 1);
      db.prepare(
        'INSERT INTO inventory_costs (id, tenant_id, menu_item_id, unit_cogs_cents, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(uuid(), t2, it.id, it.cogs, 'Uji import COGS', now);
    });

    // One completed order in Tenant 2 to confirm separate analytics
    const jOrderId = uuid();
    db.prepare(
      `INSERT INTO orders (id, tenant_id, order_number, table_id, customer_id, guest_name, guest_phone, status, subtotal_cents, discount_cents, tax_cents, fee_cents, total_cents, special_instructions, idempotency_key, assigned_waiter_id, created_at, updated_at)
       VALUES (?, ?, 'ORD-2001', ?, NULL, 'Mei Tanaka', '206-555-0188', 'DELIVERED', 1225, 0, 126, 0, 1351, '', 'seed-j-1', NULL, ?, ?)`
    ).run(jOrderId, t2, t2Tables[0].id, isoDaysAgo(0, 9, 10), isoDaysAgo(0, 9, 10));
    db.prepare(
      `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, item_name_snapshot, quantity, unit_price_cents, item_status, notes)
       VALUES (?, ?, ?, ?, ?, 1, 650, 'READY', '')`
    ).run(uuid(), t2, jOrderId, jItems[0].id, jItems[0].name);
    db.prepare(
      `INSERT INTO order_items (id, tenant_id, order_id, menu_item_id, item_name_snapshot, quantity, unit_price_cents, item_status, notes)
       VALUES (?, ?, ?, ?, ?, 1, 575, 'READY', '')`
    ).run(uuid(), t2, jOrderId, jItems[3].id, jItems[3].name);
    db.prepare(
      'INSERT INTO payments (id, tenant_id, order_id, method, status, amount_cents, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuid(), t2, jOrderId, 'CARD_DEMO', 'PAID', 1351, isoDaysAgo(0, 9, 10));
  });

  seedTx();
}
