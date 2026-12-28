import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  ClipboardList,
  DollarSign,
  Plus,
  QrCode,
  Receipt,
  Trash2,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type {
  AnalyticsResponse,
  CafeBootstrap,
  EmployeeActivityLog,
  EmployeeProfile,
  Expense,
  MenuCategory,
  MenuItem,
  Order,
  OrderStatus,
  RoleCode,
  StaffSession,
} from '../../shared/types.ts';
import { api, ApiError, useTenantSocket } from '../../lib/api.ts';
import { formatCents, formatDateTime, ORDER_STATUS_META } from '../../lib/format.ts';
import { RevenueCharts } from './RevenueCharts.tsx';

type AdminTab =
  | 'overview'
  | 'menu-perf'
  | 'profit'
  | 'orders'
  | 'menu-mgmt'
  | 'cafe-settings'
  | 'employees';

interface AdminDashboardProps {
  cafe: CafeBootstrap;
  session: StaffSession;
  onRefreshCafe: () => void;
}

const IMAGE_PRESETS = [
  { label: 'Latte Art', url: '/src/assets/images/menu_latte_art_1796196726729.jpg' },
  { label: 'Chocolate Croissant', url: '/src/assets/images/menu_chocolate_croissant_1796196726410.jpg' },
  { label: 'Iced Matcha', url: '/src/assets/images/menu_iced_matcha_1796196726929.jpg' },
  { label: 'Avocado Tartine', url: '/src/assets/images/menu_avocado_tartine_1796196727020.jpg' },
];

export function AdminDashboard({ cafe, session, onRefreshCafe }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [range, setRange] = useState<string>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [employees, setEmployees] = useState<EmployeeProfile[]>([]);
  const [activityLogs, setActivityLogs] = useState<EmployeeActivityLog[]>([]);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // New Category / Item Forms
  const [newCatName, setNewCatName] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemCatId, setNewItemCatId] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('6.00');
  const [newItemCogs, setNewItemCogs] = useState('1.75');
  const [newItemImage, setNewItemImage] = useState(IMAGE_PRESETS[0].url);

  // Expense Form
  const [expCat, setExpCat] = useState('Ingredients & Dairy');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Employee Form
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPass, setEmpPass] = useState('');
  const [empRole, setEmpRole] = useState<RoleCode>('CHEF');

  // Table Form
  const [tableNum, setTableNum] = useState('');
  const [tableSeats, setTableSeats] = useState('4');
  const [tableZone, setTableZone] = useState('Main Dining');

  // Cafe Branding & Settings Draft
  const [brandDraft, setBrandDraft] = useState(cafe.branding);
  const [settingsDraft, setSettingsDraft] = useState(cafe.settings);

  useEffect(() => {
    setBrandDraft(cafe.branding);
    setSettingsDraft(cafe.settings);
  }, [cafe]);

  const loadAnalytics = useCallback(async () => {
    try {
      const data = await api.getAdminAnalytics(
        cafe.tenant.slug,
        session.token,
        range,
        range === 'custom' ? customFrom : undefined,
        range === 'custom' ? customTo : undefined
      );
      setAnalytics(data);
    } catch (err) {
      setBannerMsg(err instanceof ApiError ? err.message : 'Failed to load analytics');
    }
  }, [cafe.tenant.slug, session.token, range, customFrom, customTo]);

  const loadOrders = useCallback(async () => {
    try {
      const list = await api.getStaffOrders(cafe.tenant.slug, session.token, {
        status: orderStatusFilter,
        search: orderSearch,
      });
      setOrders(list);
    } catch {
      // ignore
    }
  }, [cafe.tenant.slug, session.token, orderStatusFilter, orderSearch]);

  const loadMenuMgmt = useCallback(async () => {
    try {
      const data = await api.getAdminMenu(cafe.tenant.slug, session.token);
      setMenuCategories(data.categories);
      setMenuItems(data.items);
      if (!newItemCatId && data.categories[0]) {
        setNewItemCatId(data.categories[0].id);
      }
    } catch {
      // ignore
    }
  }, [cafe.tenant.slug, session.token, newItemCatId]);

  const loadExpenses = useCallback(async () => {
    try {
      setExpenses(await api.getExpenses(cafe.tenant.slug, session.token));
    } catch {
      // ignore
    }
  }, [cafe.tenant.slug, session.token]);

  const loadEmployees = useCallback(async () => {
    try {
      const data = await api.getEmployees(cafe.tenant.slug, session.token);
      setEmployees(data.employees);
      setActivityLogs(data.activityLogs);
    } catch {
      // ignore
    }
  }, [cafe.tenant.slug, session.token]);

  useEffect(() => {
    loadAnalytics();
    loadOrders();
    loadMenuMgmt();
    loadExpenses();
    loadEmployees();
  }, [loadAnalytics, loadOrders, loadMenuMgmt, loadExpenses, loadEmployees]);

  // Real-time WebSocket live updates
  useTenantSocket(cafe.tenant.slug, 'OWNER', (ev) => {
    if (ev.type === 'order:created' || ev.type === 'order:updated') {
      loadOrders();
      loadAnalytics();
      if (ev.payload && selectedOrder && (ev.payload as Order).id === selectedOrder.id) {
        setSelectedOrder(ev.payload as Order);
      }
    }
  });

  const handleCancelOrder = async (orderId: string) => {
    try {
      const updated = await api.transitionOrderStatus(cafe.tenant.slug, orderId, 'CANCELLED', session.token);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      if (selectedOrder?.id === updated.id) setSelectedOrder(updated);
      loadAnalytics();
      setBannerMsg(`Order ${updated.orderNumber} cancelled.`);
    } catch (err) {
      setBannerMsg(err instanceof ApiError ? err.message : 'Unable to cancel order');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await api.createCategory(cafe.tenant.slug, session.token, { name: newCatName.trim() });
    setNewCatName('');
    loadMenuMgmt();
    onRefreshCafe();
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceCents = Math.round( parseFloat(newItemPrice || '0') * 100 );
    const cogsCents = Math.round( parseFloat(newItemCogs || '0') * 100 );
    await api.createMenuItem(cafe.tenant.slug, session.token, {
      categoryId: newItemCatId,
      name: newItemName,
      description: newItemDesc,
      basePriceCents: priceCents,
      unitCogsCents: cogsCents,
      imageUrl: newItemImage,
    });
    setNewItemName('');
    setNewItemDesc('');
    loadMenuMgmt();
    onRefreshCafe();
    setBannerMsg('Menu item added.');
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = Math.round(parseFloat(expAmount || '0') * 100);
    if (amountCents <= 0) return;
    await api.createExpense(cafe.tenant.slug, session.token, {
      category: expCat,
      description: expDesc,
      amountCents,
      expenseDate: expDate,
    });
    setExpDesc('');
    setExpAmount('');
    await loadExpenses();
    await loadAnalytics();
  };

  const handleSaveCafeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateCafeConfig(cafe.tenant.slug, session.token, {
      branding: brandDraft,
      settings: settingsDraft,
    });
    onRefreshCafe();
    setBannerMsg('Cafe branding & settings saved.');
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createTable(cafe.tenant.slug, session.token, {
        tableNumber: tableNum,
        seats: Number(tableSeats) || 2,
        zone: tableZone,
      });
      setTableNum('');
      onRefreshCafe();
      setBannerMsg('Dining table added with QR token.');
    } catch (err) {
      setBannerMsg(err instanceof ApiError ? err.message : 'Unable to add table');
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createEmployee(cafe.tenant.slug, session.token, {
        fullName: empName,
        email: empEmail,
        password: empPass,
        role: empRole,
      });
      setEmpName('');
      setEmpEmail('');
      setEmpPass('');
      loadEmployees();
      setBannerMsg('Employee account created.');
    } catch (err) {
      setBannerMsg(err instanceof ApiError ? err.message : 'Unable to create employee');
    }
  };

  const currency = cafe.settings.currency;
  const primaryColor = cafe.branding.primaryColor;

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview & Revenue', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'menu-perf', label: 'Menu Performance', icon: <UtensilsCrossed className="w-4 h-4" /> },
    { id: 'profit', label: 'Profit & Expenses', icon: <DollarSign className="w-4 h-4" /> },
    { id: 'orders', label: 'Order Management', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'menu-mgmt', label: 'Menu Builder', icon: <Receipt className="w-4 h-4" /> },
    { id: 'cafe-settings', label: 'Branding & Tables', icon: <Building2 className="w-4 h-4" /> },
    { id: 'employees', label: 'Staff & Activity', icon: <Users className="w-4 h-4" /> },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
      {/* Sidebar Navigation */}
      <aside className="lg:w-64 shrink-0 space-y-4">
        <div className="bg-white border border-stone-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-stone-500">Owner Console</div>
          <div className="font-display text-lg font-semibold text-stone-900 mt-0.5 truncate">
            {cafe.branding.appName}
          </div>
          <div className="text-xs text-stone-500 mt-1">{session.fullName}</div>
        </div>

        <nav className="bg-white border border-stone-200 rounded-2xl p-2 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-white' : 'text-stone-700 hover:bg-stone-100'
                }`}
                style={active ? { backgroundColor: primaryColor } : undefined}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 space-y-6">
        {bannerMsg && (
          <div className="px-4 py-3 rounded-xl bg-stone-900 text-white text-xs flex items-center justify-between">
            <span>{bannerMsg}</span>
            <button type="button" onClick={() => setBannerMsg(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Date Filter Bar on Analytics Tabs */}
        {(tab === 'overview' || tab === 'menu-perf' || tab === 'profit') && (
          <div className="bg-white border border-stone-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7d', label: 'Last 7 Days' },
                  { id: '30d', label: 'Last 30 Days' },
                  { id: 'month', label: 'This Month' },
                  { id: 'year', label: 'This Year' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRange(r.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    range === r.id
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {range === 'custom' && (
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="px-2.5 py-1.5 border border-stone-200 rounded-lg"
                />
                <span>to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="px-2.5 py-1.5 border border-stone-200 rounded-lg"
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 1: OVERVIEW & REVENUE ANALYTICS */}
        {tab === 'overview' && analytics && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="text-xs text-stone-500">Revenue Today</div>
                <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
                  {formatCents(analytics.overview.revenueTodayCents, currency)}
                </div>
                <div className="text-xs text-stone-500 mt-1 font-mono-tabular">
                  {analytics.overview.ordersToday} orders today
                </div>
              </div>
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="text-xs text-stone-500">Revenue This Week</div>
                <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
                  {formatCents(analytics.overview.revenueWeekCents, currency)}
                </div>
                <div className="text-xs text-stone-500 mt-1 font-mono-tabular">
                  Month: {formatCents(analytics.overview.revenueMonthCents, currency)}
                </div>
              </div>
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="text-xs text-stone-500">Average Order Value</div>
                <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
                  {formatCents(analytics.overview.averageOrderValueCents, currency)}
                </div>
                <div className="text-xs text-stone-500 mt-1 font-mono-tabular">
                  {analytics.overview.totalCustomers} total customers
                </div>
              </div>
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="text-xs text-stone-500">Order Status Breakdown</div>
                <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
                  {analytics.overview.completedOrders} Completed
                </div>
                <div className="text-xs text-stone-500 mt-1 font-mono-tabular">
                  {analytics.overview.pendingOrders} pending · {analytics.overview.cancelledOrders} cancelled
                </div>
              </div>
            </div>

            <RevenueCharts
              revenueSeries={analytics.revenueSeries}
              ordersByHour={analytics.ordersByHour}
              currency={currency}
              primaryColor={primaryColor}
            />

            {/* Best Selling & Category Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                <h3 className="text-sm font-semibold text-stone-900">Best-Selling Menu Items</h3>
                <div className="divide-y divide-stone-100">
                  {analytics.menuPerformance.slice(0, 5).map((item) => (
                    <div key={item.menuItemId} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-stone-900">{item.name}</div>
                        <div className="text-stone-500">{item.categoryName}</div>
                      </div>
                      <div className="text-right font-mono-tabular">
                        <div className="font-semibold text-stone-900">
                          {formatCents(item.totalSalesCents, currency)}
                        </div>
                        <div className="text-stone-500">{item.qtyRange} sold</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                <h3 className="text-sm font-semibold text-stone-900">Category Sales</h3>
                <div className="space-y-3">
                  {analytics.categorySales.map((cat) => {
                    const maxCat = Math.max(1, ...analytics.categorySales.map((c) => c.revenueCents));
                    const pct = Math.round((cat.revenueCents / maxCat) * 100);
                    return (
                      <div key={cat.categoryName} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-stone-800">{cat.categoryName}</span>
                          <span className="font-mono-tabular text-stone-700">
                            {formatCents(cat.revenueCents, currency)} ({cat.quantitySold} units)
                          </span>
                        </div>
                        <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, backgroundColor: primaryColor }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MENU PERFORMANCE ANALYTICS */}
        {tab === 'menu-perf' && analytics && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="text-xs text-stone-500">Top Performing Item</div>
                <div className="font-display text-xl font-semibold text-stone-900 mt-1">
                  {analytics.menuPerformance[0]?.name || '—'}
                </div>
                <div className="text-xs text-stone-600 mt-1 font-mono-tabular">
                  {analytics.menuPerformance[0]
                    ? `${analytics.menuPerformance[0].qtyRange} sold · ${formatCents(analytics.menuPerformance[0].totalSalesCents, currency)}`
                    : ''}
                </div>
              </div>
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <div className="text-xs text-stone-500">Lowest Performing Active Item</div>
                <div className="font-display text-xl font-semibold text-stone-900 mt-1">
                  {analytics.menuPerformance[analytics.menuPerformance.length - 1]?.name || '—'}
                </div>
                <div className="text-xs text-stone-600 mt-1 font-mono-tabular">
                  {analytics.menuPerformance[analytics.menuPerformance.length - 1]
                    ? `${analytics.menuPerformance[analytics.menuPerformance.length - 1].qtyRange} sold · ${formatCents(
                        analytics.menuPerformance[analytics.menuPerformance.length - 1].totalSalesCents,
                        currency
                      )}`
                    : ''}
                </div>
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="p-5 border-b border-stone-200">
                <h2 className="text-sm font-semibold text-stone-900">
                  Product-Wise Performance & Revenue Breakdown
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-50 border-b border-stone-200 text-stone-600">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Item</th>
                      <th className="py-3 px-4 font-semibold">Category</th>
                      <th className="py-3 px-4 font-semibold text-right">Today</th>
                      <th className="py-3 px-4 font-semibold text-right">This Week</th>
                      <th className="py-3 px-4 font-semibold text-right">This Month</th>
                      <th className="py-3 px-4 font-semibold text-right">Avg Price</th>
                      <th className="py-3 px-4 font-semibold text-right">Total Sales</th>
                      <th className="py-3 px-4 font-semibold text-right">Est. Gross Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {analytics.menuPerformance.map((row) => (
                      <tr key={row.menuItemId} className="hover:bg-stone-50">
                        <td className="py-3 px-4 font-medium text-stone-900">{row.name}</td>
                        <td className="py-3 px-4 text-stone-500">{row.categoryName}</td>
                        <td className="py-3 px-4 text-right font-mono-tabular">{row.qtyToday}</td>
                        <td className="py-3 px-4 text-right font-mono-tabular">{row.qtyWeek}</td>
                        <td className="py-3 px-4 text-right font-mono-tabular">{row.qtyMonth}</td>
                        <td className="py-3 px-4 text-right font-mono-tabular">
                          {formatCents(row.avgSellingPriceCents, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-stone-900">
                          {formatCents(row.totalSalesCents, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-emerald-700 font-semibold">
                          {formatCents(row.grossProfitCents, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PROFIT ANALYTICS & EXPENSE MANAGEMENT */}
        {tab === 'profit' && analytics && (
          <div className="space-y-6">
            <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Profit & Cost Accounting Waterfall
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Distinguishes Gross Revenue, Net Sales, Cost of Goods Sold (COGS), Gross Profit, Operating Expenses, and Estimated Net Operating Profit.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-stone-200 rounded-xl divide-y divide-stone-100 text-sm">
                  <div className="p-3.5 flex justify-between">
                    <span className="text-stone-600">Gross Revenue (before refunds/discounts)</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatCents(analytics.profit.grossRevenueCents, currency)}
                    </span>
                  </div>
                  <div className="p-3.5 flex justify-between text-red-700">
                    <span>Discounts & Cancelled Refunds</span>
                    <span className="font-mono-tabular">
                      -{formatCents(analytics.profit.discountsAndRefundsCents, currency)}
                    </span>
                  </div>
                  <div className="p-3.5 flex justify-between bg-stone-50 font-semibold">
                    <span>Net Sales (incl. tax)</span>
                    <span className="font-mono-tabular">
                      {formatCents(analytics.profit.netSalesCents, currency)}
                    </span>
                  </div>
                  <div className="p-3.5 flex justify-between text-stone-600">
                    <span>Less Collected Sales Tax</span>
                    <span className="font-mono-tabular">
                      -{formatCents(analytics.profit.taxCollectedCents, currency)}
                    </span>
                  </div>
                  <div className="p-3.5 flex justify-between text-stone-600">
                    <span>Less Cost of Goods Sold (COGS)</span>
                    <span className="font-mono-tabular">
                      -{formatCents(analytics.profit.cogsCents, currency)}
                    </span>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="p-5 rounded-xl border border-stone-200 bg-stone-50">
                    <div className="text-xs text-stone-500">Estimated Gross Profit</div>
                    <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
                      {formatCents(analytics.profit.estimatedGrossProfitCents, currency)}
                    </div>
                    <div className="text-xs text-stone-500 mt-1">
                      Net sales excluding tax minus recipe COGS
                    </div>
                  </div>

                  <div className="p-5 rounded-xl border border-stone-200 bg-white">
                    <div className="flex justify-between text-xs text-stone-600 mb-2">
                      <span>Recorded Operating Expenses (in period)</span>
                      <span className="font-mono-tabular font-semibold text-red-700">
                        -{formatCents(analytics.profit.operatingExpensesCents, currency)}
                      </span>
                    </div>
                    <div className="text-xs text-stone-500">Estimated Net Operating Profit</div>
                    <div
                      className={`font-mono-tabular text-2xl font-bold mt-1 ${
                        analytics.profit.estimatedNetOperatingProfitCents >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {formatCents(analytics.profit.estimatedNetOperatingProfitCents, currency)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Operating Expenses Logger */}
            <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-5">
              <h3 className="text-sm font-semibold text-stone-900">Record Operating Expense</h3>
              <form onSubmit={handleAddExpense} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={expCat}
                  onChange={(e) => setExpCat(e.target.value)}
                  className="px-3 py-2 text-xs border border-stone-200 rounded-xl bg-white"
                >
                  <option>Ingredients & Dairy</option>
                  <option>Wholesale Coffee Beans</option>
                  <option>Staff Payroll</option>
                  <option>Utilities & Lease</option>
                  <option>Packaging & Supplies</option>
                </select>
                <input
                  type="text"
                  required
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Expense description"
                  className="px-3 py-2 text-xs border border-stone-200 rounded-xl"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Amount ($)"
                  className="px-3 py-2 text-xs border border-stone-200 rounded-xl"
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="flex-1 px-2.5 py-2 text-xs border border-stone-200 rounded-xl"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold shrink-0"
                  >
                    Add
                  </button>
                </div>
              </form>

              <div className="divide-y divide-stone-100 border border-stone-200 rounded-xl">
                {expenses.map((ex) => (
                  <div key={ex.id} className="p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-stone-900">{ex.description}</div>
                      <div className="text-stone-500">
                        {ex.category} · <span className="font-mono-tabular">{ex.expenseDate}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tabular font-semibold text-stone-900">
                        {formatCents(ex.amountCents, currency)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteExpense(cafe.tenant.slug, session.token, ex.id);
                          loadExpenses();
                          loadAnalytics();
                        }}
                        className="text-stone-400 hover:text-red-600"
                        aria-label="Delete expense"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: ORDER MANAGEMENT */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <div className="bg-white border border-stone-200 rounded-2xl p-4 flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search order ID, table #, or guest..."
                className="flex-1 min-w-[200px] px-3.5 py-2 text-xs border border-stone-200 rounded-xl"
              />
              <select
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-stone-200 rounded-xl bg-white"
              >
                <option value="ALL">All Statuses</option>
                {(['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'ASSIGNED', 'DELIVERED', 'CANCELLED'] as OrderStatus[]).map(
                  (s) => (
                    <option key={s} value={s}>
                      {ORDER_STATUS_META[s].label}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="lg:col-span-2 bg-white border border-stone-200 rounded-2xl overflow-hidden">
                <div className="divide-y divide-stone-100">
                  {orders.map((ord) => {
                    const meta = ORDER_STATUS_META[ord.status];
                    return (
                      <div
                        key={ord.id}
                        onClick={() => setSelectedOrder(ord)}
                        className={`p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-stone-50 ${
                          selectedOrder?.id === ord.id ? 'bg-stone-50' : ''
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2 text-sm">
                            <span className="font-mono-tabular font-bold text-stone-900">{ord.orderNumber}</span>
                            <span className="text-stone-400">·</span>
                            <span className="font-medium text-stone-800">Table {ord.tableNumber}</span>
                            <span className="text-stone-400">·</span>
                            <span className="text-xs text-stone-600">{ord.guestName}</span>
                          </div>
                          <div className="text-xs text-stone-500 mt-0.5">
                            {formatDateTime(ord.createdAt)} · {ord.paymentMethod.replace(/_/g, ' ')} ({ord.paymentStatus})
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${meta.bgColor} ${meta.textColor} ${meta.borderColor}`}>
                            {meta.label}
                          </span>
                          <span className="font-mono-tabular text-sm font-semibold text-stone-900">
                            {formatCents(ord.totalCents, currency)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
                {selectedOrder ? (
                  <>
                    <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                      <div>
                        <h3 className="font-mono-tabular text-base font-bold text-stone-900">
                          {selectedOrder.orderNumber}
                        </h3>
                        <p className="text-xs text-stone-500">
                          Table {selectedOrder.tableNumber} · {selectedOrder.guestName} {selectedOrder.guestPhone}
                        </p>
                      </div>
                      {selectedOrder.status !== 'DELIVERED' && selectedOrder.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(selectedOrder.id)}
                          className="px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          Cancel Order
                        </button>
                      )}
                    </div>

                    <div className="space-y-2 text-xs">
                      {selectedOrder.items.map((it) => (
                        <div key={it.id} className="flex justify-between">
                          <span>
                            {it.quantity}x {it.itemNameSnapshot} ({it.itemStatus})
                          </span>
                          <span className="font-mono-tabular">
                            {formatCents(it.unitPriceCents * it.quantity, currency)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="pt-3 border-t border-stone-100 space-y-1.5">
                      <div className="text-xs font-semibold text-stone-700">Audit Trail</div>
                      {selectedOrder.history.map((h) => (
                        <div key={h.id} className="text-[11px] text-stone-600 flex justify-between">
                          <span>
                            {h.newStatus} ({h.changedByName})
                          </span>
                          <span className="font-mono-tabular">{formatDateTime(h.changedAt)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-stone-500">Select an order to inspect details and history.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: MENU & CATEGORY BUILDER */}
        {tab === 'menu-mgmt' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreateCategory}
                className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3"
              >
                <h3 className="text-sm font-semibold text-stone-900">Add Category</h3>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g., Seasonal Cold Drinks"
                  className="w-full px-3 py-2 text-xs border border-stone-200 rounded-xl"
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold"
                >
                  Create Category
                </button>
                <div className="pt-3 border-t border-stone-100 space-y-1.5">
                  {menuCategories.map((c) => (
                    <div key={c.id} className="flex items-center justify-between text-xs">
                      <span className="font-medium text-stone-800">{c.name}</span>
                      <span className="font-mono-tabular text-stone-400">#{c.sortOrder}</span>
                    </div>
                  ))}
                </div>
              </form>

              <form
                onSubmit={handleCreateItem}
                className="lg:col-span-2 bg-white border border-stone-200 rounded-2xl p-5 space-y-3"
              >
                <h3 className="text-sm font-semibold text-stone-900">Add Menu Item & COGS</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder="Item name"
                    className="px-3 py-2 text-xs border border-stone-200 rounded-xl"
                  />
                  <select
                    value={newItemCatId}
                    onChange={(e) => setNewItemCatId(e.target.value)}
                    className="px-3 py-2 text-xs border border-stone-200 rounded-xl bg-white"
                  >
                    {menuCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={newItemPrice}
                    onChange={(e) => setNewItemPrice(e.target.value)}
                    placeholder="Selling price ($)"
                    className="px-3 py-2 text-xs border border-stone-200 rounded-xl"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={newItemCogs}
                    onChange={(e) => setNewItemCogs(e.target.value)}
                    placeholder="Ingredient COGS ($)"
                    className="px-3 py-2 text-xs border border-stone-200 rounded-xl"
                  />
                </div>
                <input
                  type="text"
                  value={newItemDesc}
                  onChange={(e) => setNewItemDesc(e.target.value)}
                  placeholder="Short editorial description..."
                  className="w-full px-3 py-2 text-xs border border-stone-200 rounded-xl"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={newItemImage}
                    onChange={(e) => setNewItemImage(e.target.value)}
                    className="px-3 py-2 text-xs border border-stone-200 rounded-xl bg-white"
                  >
                    <option value="">No Photo (Typographic Card)</option>
                    {IMAGE_PRESETS.map((p) => (
                      <option key={p.url} value={p.url}>
                        Photo: {p.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Item to Menu</span>
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="divide-y divide-stone-100">
                {menuItems.map((it) => (
                  <div key={it.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-sm text-stone-900">{it.name}</div>
                      <div className="text-stone-500">
                        Price: <span className="font-mono-tabular">{formatCents(it.basePriceCents, currency)}</span> ·
                        COGS: <span className="font-mono-tabular">{formatCents(it.unitCogsCents || 0, currency)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateMenuItem(cafe.tenant.slug, session.token, it.id, {
                            isSoldOut: !it.isSoldOut,
                          });
                          loadMenuMgmt();
                          onRefreshCafe();
                        }}
                        className={`px-3 py-1.5 rounded-lg border font-medium ${
                          it.isSoldOut
                            ? 'bg-amber-50 border-amber-300 text-amber-800'
                            : 'bg-white border-stone-200 text-stone-700'
                        }`}
                      >
                        {it.isSoldOut ? 'Marked Sold Out' : 'Mark Sold Out'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateMenuItem(cafe.tenant.slug, session.token, it.id, {
                            isAvailable: !it.isAvailable,
                          });
                          loadMenuMgmt();
                          onRefreshCafe();
                        }}
                        className={`px-3 py-1.5 rounded-lg border font-medium ${
                          it.isAvailable
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-stone-100 border-stone-200 text-stone-600'
                        }`}
                      >
                        {it.isAvailable ? 'Available' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateMenuItem(cafe.tenant.slug, session.token, it.id, { isArchived: true });
                          loadMenuMgmt();
                          onRefreshCafe();
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-stone-200 text-red-700 hover:bg-red-50"
                      >
                        Archive
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: WHITE-LABEL BRANDING, SETTINGS & QR TABLES */}
        {tab === 'cafe-settings' && (
          <div className="space-y-6">
            <form
              onSubmit={handleSaveCafeConfig}
              className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-base font-semibold text-stone-900">
                White-Label Branding & Store Settings
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-medium text-stone-700 mb-1">App / Cafe Name</label>
                  <input
                    type="text"
                    value={brandDraft.appName}
                    onChange={(e) => setBrandDraft({ ...brandDraft, appName: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Tagline</label>
                  <input
                    type="text"
                    value={brandDraft.tagline}
                    onChange={(e) => setBrandDraft({ ...brandDraft, tagline: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Primary Brand Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brandDraft.primaryColor}
                      onChange={(e) => setBrandDraft({ ...brandDraft, primaryColor: e.target.value })}
                      className="w-10 h-9 rounded border border-stone-200"
                    />
                    <input
                      type="text"
                      value={brandDraft.primaryColor}
                      onChange={(e) => setBrandDraft({ ...brandDraft, primaryColor: e.target.value })}
                      className="flex-1 px-3 py-2 font-mono-tabular border border-stone-200 rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Secondary Accent Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brandDraft.secondaryColor}
                      onChange={(e) => setBrandDraft({ ...brandDraft, secondaryColor: e.target.value })}
                      className="w-10 h-9 rounded border border-stone-200"
                    />
                    <input
                      type="text"
                      value={brandDraft.secondaryColor}
                      onChange={(e) => setBrandDraft({ ...brandDraft, secondaryColor: e.target.value })}
                      className="flex-1 px-3 py-2 font-mono-tabular border border-stone-200 rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={settingsDraft.address}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, address: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Opening Hours</label>
                  <input
                    type="text"
                    value={settingsDraft.openingHours}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, openingHours: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Tax Rate (Basis Points, e.g. 850 = 8.5%)</label>
                  <input
                    type="number"
                    value={settingsDraft.taxRateBps}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, taxRateBps: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 font-mono-tabular border border-stone-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Google Maps URL</label>
                  <input
                    type="url"
                    value={settingsDraft.mapsUrl}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, mapsUrl: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Instagram URL</label>
                  <input
                    type="url"
                    value={settingsDraft.instagramUrl}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, instagramUrl: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Facebook URL</label>
                  <input
                    type="url"
                    value={settingsDraft.facebookUrl}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, facebookUrl: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-200 rounded-xl"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold"
              >
                Save White-Label Configuration
              </button>
            </form>

            {/* Tables & Printable QR Codes */}
            <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                    <QrCode className="w-4 h-4" />
                    <span>Dine-In Tables & QR Ordering Codes</span>
                  </h3>
                  <p className="text-xs text-stone-500">
                    Each QR code encodes the direct table link and verification token.
                  </p>
                </div>
              </div>

              <form onSubmit={handleAddTable} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <input
                  type="text"
                  required
                  value={tableNum}
                  onChange={(e) => setTableNum(e.target.value)}
                  placeholder="Table # (e.g. 07)"
                  className="px-3 py-2 border border-stone-200 rounded-xl"
                />
                <input
                  type="number"
                  min="1"
                  value={tableSeats}
                  onChange={(e) => setTableSeats(e.target.value)}
                  placeholder="Seats"
                  className="px-3 py-2 border border-stone-200 rounded-xl"
                />
                <input
                  type="text"
                  value={tableZone}
                  onChange={(e) => setTableZone(e.target.value)}
                  placeholder="Zone"
                  className="px-3 py-2 border border-stone-200 rounded-xl"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-stone-900 text-white font-semibold"
                >
                  Add Table
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {cafe.tables.map((tb) => {
                  const qrValue = `${window.location.origin}/?cafe=${cafe.tenant.slug}&table=${tb.tableNumber}`;
                  return (
                    <div
                      key={tb.id}
                      className="p-4 border border-stone-200 rounded-xl flex items-center gap-4 bg-stone-50"
                    >
                      <div className="p-2 bg-white rounded-lg border border-stone-200 shrink-0">
                        <QRCodeSVG value={qrValue} size={68} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-stone-900">Table {tb.tableNumber}</div>
                        <div className="text-xs text-stone-500">{tb.zone} · {tb.seats} seats</div>
                        <div className="font-mono-tabular text-[11px] text-stone-600 mt-1">
                          Token: {tb.qrCodeToken}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 7: EMPLOYEES & ACTIVITY LOGS */}
        {tab === 'employees' && (
          <div className="space-y-6">
            <form
              onSubmit={handleAddEmployee}
              className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-sm font-semibold text-stone-900">Create Employee Account</h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <input
                  type="text"
                  required
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  placeholder="Full name"
                  className="px-3 py-2 border border-stone-200 rounded-xl"
                />
                <input
                  type="email"
                  required
                  value={empEmail}
                  onChange={(e) => setEmpEmail(e.target.value)}
                  placeholder="staff@cafe.com"
                  className="px-3 py-2 border border-stone-200 rounded-xl"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={empPass}
                  onChange={(e) => setEmpPass(e.target.value)}
                  placeholder="Initial password (6+ chars)"
                  className="px-3 py-2 border border-stone-200 rounded-xl"
                />
                <div className="flex gap-2">
                  <select
                    value={empRole}
                    onChange={(e) => setEmpRole(e.target.value as RoleCode)}
                    className="flex-1 px-2.5 py-2 border border-stone-200 rounded-xl bg-white"
                  >
                    <option value="CHEF">CHEF</option>
                    <option value="WAITER">WAITER</option>
                    <option value="OWNER">OWNER</option>
                  </select>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-stone-900 text-white font-semibold"
                  >
                    Add
                  </button>
                </div>
              </div>
            </form>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-stone-200 text-sm font-semibold text-stone-900">
                Team Accounts ({employees.length})
              </div>
              <div className="divide-y divide-stone-100">
                {employees.map((emp) => (
                  <div key={emp.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-sm text-stone-900">{emp.fullName}</div>
                      <div className="text-stone-500">
                        {emp.email} · Role: <span className="font-semibold text-stone-800">{emp.role}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateEmployee(cafe.tenant.slug, session.token, emp.id, {
                            isActive: !emp.isActive,
                          });
                          loadEmployees();
                        }}
                        className={`px-3 py-1.5 rounded-lg border font-medium ${
                          emp.isActive
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-red-50 border-red-200 text-red-700'
                        }`}
                      >
                        {emp.isActive ? 'Active' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateEmployee(cafe.tenant.slug, session.token, emp.id, {
                            newPassword: 'CafeOS!2026',
                          });
                          setBannerMsg(`Reset password for ${emp.fullName} to CafeOS!2026`);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-stone-200 text-stone-700 hover:bg-stone-50"
                      >
                        Reset Password
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-stone-200 text-sm font-semibold text-stone-900">
                Recent Employee Activity Logs
              </div>
              <div className="divide-y divide-stone-100 max-h-72 overflow-y-auto">
                {activityLogs.map((log) => (
                  <div key={log.id} className="p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-stone-900">{log.employeeName}</span>
                      <span className="text-stone-500 mx-2">·</span>
                      <span className="font-mono-tabular text-stone-700">{log.action}</span>
                    </div>
                    <span className="font-mono-tabular text-stone-500">{formatDateTime(log.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
