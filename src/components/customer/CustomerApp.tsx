import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Coffee,
  ExternalLink,
  Image as ImageIcon,
  Mail,
  MapPin,
  Minus,
  Phone,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { CafeBootstrap, CafeTable, MenuItem, Order, PaymentMethod } from '../../shared/types.ts';
import { api, ApiError, useTenantSocket } from '../../lib/api.ts';
import { formatCents, formatDateTime, ORDER_STATUS_META } from '../../lib/format.ts';
import { ItemDetailModal, type CartItemDraft } from './ItemDetailModal.tsx';
import { OrderTracker } from './OrderTracker.tsx';

type CustomerTab = 'menu' | 'gallery' | 'orders' | 'info';

interface CustomerAppProps {
  cafe: CafeBootstrap;
  onRefreshCafe: () => void;
}

export function CustomerApp({ cafe, onRefreshCafe }: CustomerAppProps) {
  const { branding, settings, gallery, tables, categories, items } = cafe;

  const [activeTab, setActiveTab] = useState<CustomerTab>('menu');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [showAvailableOnly, setShowAvailableOnly] = useState(false);

  const [detailItem, setDetailItem] = useState<MenuItem | null>(null);
  const [cart, setCart] = useState<CartItemDraft[]>(() => {
    try {
      const saved = sessionStorage.getItem(`cafeos_cart_${cafe.tenant.slug}`);
      return saved ? (JSON.parse(saved) as CartItemDraft[]) : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);

  // Dine-in Table & Guest Checkout state
  const [selectedTable, setSelectedTable] = useState<CafeTable | null>(tables[0] || null);
  const [tableInput, setTableInput] = useState(tables[0]?.tableNumber || '');
  const [qrInput, setQrInput] = useState('');
  const [tableVerifyError, setTableVerifyError] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('PAY_AT_COUNTER');
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  // Orders & Real-Time Tracking
  const [recentOrderNumbers, setRecentOrderNumbers] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem(`cafeos_orders_${cafe.tenant.slug}`);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [trackedOrder, setTrackedOrder] = useState<Order | null>(null);
  const [historyOrders, setHistoryOrders] = useState<Order[]>([]);
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupOrderNum, setLookupOrderNum] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption: string } | null>(null);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);

  // Persist cart & recent order numbers per cafe slug
  useEffect(() => {
    try {
      sessionStorage.setItem(`cafeos_cart_${cafe.tenant.slug}`, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart, cafe.tenant.slug]);

  useEffect(() => {
    try {
      sessionStorage.setItem(`cafeos_orders_${cafe.tenant.slug}`, JSON.stringify(recentOrderNumbers));
    } catch {
      // ignore
    }
  }, [recentOrderNumbers, cafe.tenant.slug]);

  // Reset table selection when cafe switches
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlTable = params.get('table');
    if (urlTable) {
      const found = tables.find((t) => t.tableNumber === urlTable.padStart(2, '0') || t.qrCodeToken === urlTable);
      if (found) {
        setSelectedTable(found);
        setTableInput(found.tableNumber);
        return;
      }
    }
    setSelectedTable(tables[0] || null);
    setTableInput(tables[0]?.tableNumber || '');
  }, [cafe.tenant.slug, tables]);

  // Load recent guest orders when viewing orders tab
  const loadHistory = useCallback(async () => {
    if (recentOrderNumbers.length === 0) {
      setHistoryOrders([]);
      return;
    }
    try {
      const list = await api.lookupOrders(cafe.tenant.slug, { numbers: recentOrderNumbers });
      setHistoryOrders(list);
      if (!trackedOrder && list.length > 0) {
        setTrackedOrder(list[0]);
      }
    } catch {
      // ignore
    }
  }, [cafe.tenant.slug, recentOrderNumbers, trackedOrder]);

  useEffect(() => {
    if (activeTab === 'orders') {
      loadHistory();
    }
  }, [activeTab, loadHistory]);

  // Real-time WebSocket updates for Customer
  useTenantSocket(cafe.tenant.slug, 'CUSTOMER', (ev) => {
    if (ev.type === 'menu:updated' || ev.type === 'cafe:updated') {
      onRefreshCafe();
    } else if (ev.type === 'order:updated' && ev.payload) {
      const updated = ev.payload as Order;
      if (trackedOrder && trackedOrder.id === updated.id) {
        setTrackedOrder(updated);
        const label = ORDER_STATUS_META[updated.status]?.label || updated.status;
        setLiveNotice(`Order ${updated.orderNumber} is now ${label}.`);
      }
      setHistoryOrders((prev) =>
        prev.map((o) => (o.id === updated.id ? updated : o))
      );
    }
  });

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (selectedCategoryId !== 'ALL' && it.categoryId !== selectedCategoryId) return false;
      if (showAvailableOnly && (!it.isAvailable || it.isSoldOut)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          it.name.toLowerCase().includes(q) ||
          it.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, selectedCategoryId, showAvailableOnly, searchQuery]);

  const handleAddToCart = (draft: CartItemDraft) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.cartKey === draft.cartKey);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + draft.quantity };
        return copy;
      }
      return [...prev, draft];
    });
    setLiveNotice(`Added ${draft.quantity}x ${draft.menuItem.name} to cart.`);
  };

  const updateCartQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.cartKey === cartKey ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const subtotalCents = cart.reduce((s, c) => s + c.unitPriceCents * c.quantity, 0);
  const taxCents = Math.round((subtotalCents * settings.taxRateBps) / 10000);
  const feeCents = Math.round((subtotalCents * settings.serviceFeeBps) / 10000);
  const totalCents = subtotalCents + taxCents + feeCents;
  const totalCartItems = cart.reduce((s, c) => s + c.quantity, 0);

  const handleVerifyTable = async (mode: 'number' | 'qr') => {
    setTableVerifyError('');
    try {
      const validated = await api.validateTable(
        cafe.tenant.slug,
        mode === 'qr' ? { qrToken: qrInput } : { tableNumber: tableInput }
      );
      setSelectedTable(validated);
      setTableInput(validated.tableNumber);
      setQrInput('');
    } catch (err) {
      setSelectedTable(null);
      setTableVerifyError(err instanceof ApiError ? err.message : 'Invalid table');
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError('');
    if (!selectedTable) {
      setCheckoutError('Please select or verify a valid dine-in table before placing your order.');
      return;
    }
    if (!guestName.trim()) {
      setCheckoutError('Please enter your first name for table delivery.');
      return;
    }
    if (cart.length === 0) return;

    setPlacingOrder(true);
    try {
      const order = await api.createOrder(cafe.tenant.slug, {
        idempotencyKey,
        tableNumber: selectedTable.tableNumber,
        guestName: guestName.trim(),
        guestPhone: guestPhone.trim(),
        specialInstructions: specialInstructions.trim(),
        paymentMethod,
        items: cart.map((c) => ({
          menuItemId: c.menuItem.id,
          quantity: c.quantity,
          variantIds: c.selectedVariants.map((v) => v.id),
          addonIds: c.selectedAddons.map((a) => a.id),
          notes: c.notes,
        })),
      });

      setCart([]);
      setSpecialInstructions('');
      setIdempotencyKey(crypto.randomUUID());
      setRecentOrderNumbers((prev) => Array.from(new Set([order.orderNumber, ...prev])));
      setTrackedOrder(order);
      setHistoryOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
      setCartOpen(false);
      setActiveTab('orders');
      setLiveNotice(`Order ${order.orderNumber} confirmed for Table ${order.tableNumber}.`);
    } catch (err) {
      setCheckoutError(err instanceof ApiError ? err.message : 'Unable to place order');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    try {
      if (lookupOrderNum.trim()) {
        const ord = await api.getOrderByNumber(cafe.tenant.slug, lookupOrderNum.trim());
        setTrackedOrder(ord);
        setRecentOrderNumbers((prev) => Array.from(new Set([ord.orderNumber, ...prev])));
      } else if (lookupPhone.trim()) {
        const list = await api.lookupOrders(cafe.tenant.slug, { phone: lookupPhone.trim() });
        if (list.length === 0) {
          setLookupError('No orders found for that phone number.');
        } else {
          setHistoryOrders(list);
          setTrackedOrder(list[0]);
        }
      }
    } catch (err) {
      setLookupError(err instanceof ApiError ? err.message : 'Order not found');
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 pb-24 sm:pb-12">
      {/* Branded Hero Showcase */}
      <section className="relative h-64 sm:h-80 overflow-hidden bg-stone-900">
        <img
          src={branding.coverUrl || '/src/assets/images/cafe_hero_roast_ember_1796196726877.jpg'}
          alt={branding.appName}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/15" />

        <div className="absolute inset-0 max-w-6xl mx-auto px-4 sm:px-6 flex flex-col justify-end pb-6 sm:pb-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-center gap-4">
              <img
                src={branding.logoUrl || '/src/assets/images/menu_latte_art_1796196726729.jpg'}
                alt={`${branding.appName} logo`}
                referrerPolicy="no-referrer"
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-white/80 shrink-0"
              />
              <div className="text-white">
                <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-balance">
                  {branding.appName}
                </h1>
                <p className="text-sm text-stone-200 mt-0.5">{branding.tagline}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-300 mt-2">
                  <span>{settings.city}</span>
                  <span aria-hidden="true">·</span>
                  <span>{settings.openingHours}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {selectedTable && (
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-white/15 backdrop-blur-sm border border-white/25 text-white text-xs font-medium hover:bg-white/25 transition-colors whitespace-nowrap"
                >
                  Dine-In · Table {selectedTable.tableNumber}
                </button>
              )}
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="px-4 py-2.5 rounded-xl text-white text-sm font-semibold flex items-center gap-2 transition-opacity hover:opacity-95 whitespace-nowrap"
                style={{ backgroundColor: branding.secondaryColor }}
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Cart</span>
                <span className="font-mono-tabular">({totalCartItems})</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Live Toast Feedback */}
      {liveNotice && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-4">
          <div className="px-4 py-3 rounded-xl bg-stone-900 text-white text-xs sm:text-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{liveNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setLiveNotice(null)}
              className="text-stone-300 hover:text-white"
              aria-label="Dismiss message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-6">
        <div className="flex items-center justify-between gap-4 border-b border-stone-200 pb-3 overflow-x-auto">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'menu', label: 'Menu' },
                { id: 'gallery', label: 'Photo Gallery' },
                { id: 'orders', label: 'Live Order & History' },
                { id: 'info', label: 'Cafe Info & Map' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-white' : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                  }`}
                  style={active ? { backgroundColor: branding.primaryColor } : undefined}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {trackedOrder && activeTab !== 'orders' && (
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className="text-xs font-medium text-stone-700 hover:text-stone-900 whitespace-nowrap shrink-0 underline underline-offset-4"
            >
              Track {trackedOrder.orderNumber} ({ORDER_STATUS_META[trackedOrder.status]?.label})
            </button>
          )}
        </div>
      </div>

      {/* Main Content Viewport */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'menu' && (
          <div className="space-y-6">
            {/* Search & Category Filters */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search espresso, matcha, pastries..."
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-stone-900"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-stone-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showAvailableOnly}
                  onChange={(e) => setShowAvailableOnly(e.target.checked)}
                  className="rounded border-stone-300"
                />
                <span>Hide sold-out items</span>
              </label>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('ALL')}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategoryId === 'ALL'
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                }`}
                style={
                  selectedCategoryId === 'ALL'
                    ? { backgroundColor: branding.primaryColor, borderColor: branding.primaryColor }
                    : undefined
                }
              >
                All Items
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    selectedCategoryId === cat.id
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                  }`}
                  style={
                    selectedCategoryId === cat.id
                      ? { backgroundColor: branding.primaryColor, borderColor: branding.primaryColor }
                      : undefined
                  }
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Menu Grid */}
            {filteredItems.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-12 text-center">
                <p className="text-sm text-stone-600">No menu items match your search.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategoryId('ALL');
                    setShowAvailableOnly(false);
                  }}
                  className="mt-3 px-4 py-2 text-xs font-medium bg-stone-900 text-white rounded-lg"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredItems.map((item) => {
                  const soldOut = !item.isAvailable || item.isSoldOut;
                  const catName = categories.find((c) => c.id === item.categoryId)?.name || 'Menu';
                  return (
                    <article
                      key={item.id}
                      onClick={() => setDetailItem(item)}
                      className={`group bg-white border border-stone-200 rounded-2xl overflow-hidden flex flex-col cursor-pointer transition-transform duration-150 hover:-translate-y-0.5 ${
                        soldOut ? 'opacity-70' : ''
                      }`}
                    >
                      <div className="relative aspect-[4/3] bg-stone-100 overflow-hidden">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-stone-100">
                            <Coffee className="w-8 h-8 text-stone-400 mb-2" />
                            <span className="font-display text-base font-medium text-stone-700">
                              {item.name}
                            </span>
                            <span className="text-[11px] text-stone-500 mt-1">{catName}</span>
                          </div>
                        )}
                      </div>

                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2 text-xs text-stone-500 mb-1">
                            <span>{catName}</span>
                            {soldOut && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-red-700">Sold Out</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <h3 className="text-base font-semibold text-stone-900">{item.name}</h3>
                            <span className="font-mono-tabular text-sm font-semibold text-stone-900 shrink-0">
                              {formatCents(item.basePriceCents, settings.currency)}
                            </span>
                          </div>
                          <p className="text-xs text-stone-600 mt-1.5 line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-3 border-t border-stone-100 text-xs">
                          <span className="text-stone-500">
                            {item.variants.length > 0 || item.addons.length > 0
                              ? 'Customizable'
                              : 'House Standard'}
                          </span>
                          <span
                            className="font-semibold"
                            style={{ color: soldOut ? '#991B1B' : branding.secondaryColor }}
                          >
                            {soldOut ? 'Unavailable' : 'Select & Add →'}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'gallery' && (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-stone-900">Inside {branding.appName}</h2>
              <p className="text-sm text-stone-500 mt-1">Craftsmanship, morning pours, and our dining room.</p>
            </div>
            {gallery.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
                No gallery images uploaded yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {gallery.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setLightboxImage({ url: g.imageUrl, caption: g.caption })}
                    className="group text-left bg-white border border-stone-200 rounded-2xl overflow-hidden"
                  >
                    <div className="aspect-[16/10] bg-stone-100 overflow-hidden">
                      <img
                        src={g.imageUrl}
                        alt={g.caption}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </div>
                    <div className="p-4 flex items-center justify-between gap-3">
                      <p className="text-sm text-stone-700">{g.caption}</p>
                      <ImageIcon className="w-4 h-4 text-stone-400 shrink-0" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'orders' && (
          <div className="space-y-6">
            <form
              onSubmit={handleLookup}
              className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col md:flex-row items-stretch md:items-end gap-4"
            >
              <div className="flex-1">
                <label className="block text-xs font-medium text-stone-600 mb-1">Track by Order ID</label>
                <input
                  type="text"
                  value={lookupOrderNum}
                  onChange={(e) => setLookupOrderNum(e.target.value)}
                  placeholder="e.g., ORD-1001"
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-xl"
                />
              </div>
              <div className="flex-1">
                <label className="block text-xs font-medium text-stone-600 mb-1">Or Lookup by Phone</label>
                <input
                  type="text"
                  value={lookupPhone}
                  onChange={(e) => setLookupPhone(e.target.value)}
                  placeholder="e.g., 503-555-0191"
                  className="w-full px-3.5 py-2 text-sm border border-stone-200 rounded-xl"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl text-white text-sm font-medium whitespace-nowrap"
                style={{ backgroundColor: branding.primaryColor }}
              >
                Find Order
              </button>
            </form>

            {lookupError && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {lookupError}
              </div>
            )}

            {trackedOrder ? (
              <OrderTracker
                order={trackedOrder}
                currency={settings.currency}
                primaryColor={branding.primaryColor}
              />
            ) : (
              <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center">
                <p className="text-sm text-stone-600">
                  Place a dine-in order or search your Order ID (like <span className="font-mono-tabular font-semibold">ORD-1001</span>) to watch real-time kitchen & delivery updates.
                </p>
              </div>
            )}

            {historyOrders.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-stone-800">Previous Orders</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {historyOrders.map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setTrackedOrder(ord)}
                      className={`p-4 rounded-xl border text-left transition-colors bg-white ${
                        trackedOrder?.id === ord.id ? 'border-stone-900' : 'border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono-tabular text-sm font-semibold text-stone-900">
                          {ord.orderNumber}
                        </span>
                        <span className="text-xs font-medium text-stone-600">
                          {ORDER_STATUS_META[ord.status]?.label}
                        </span>
                      </div>
                      <div className="text-xs text-stone-500 mt-1 flex items-center justify-between">
                        <span>
                          Table {ord.tableNumber} · {formatDateTime(ord.createdAt)}
                        </span>
                        <span className="font-mono-tabular font-semibold text-stone-800">
                          {formatCents(ord.totalCents, settings.currency)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'info' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-5">
              <div>
                <h2 className="font-display text-2xl font-semibold text-stone-900">{branding.appName}</h2>
                <p className="text-sm text-stone-600 mt-1">{branding.tagline}</p>
              </div>

              <div className="space-y-3 text-sm text-stone-700">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-stone-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="font-medium text-stone-900">{settings.address}</div>
                    <div className="text-stone-500">{settings.city}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Clock className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>{settings.openingHours}</span>
                </div>
                <div className="flex items-center gap-3">
                  <Phone className="w-4 h-4 text-stone-400 shrink-0" />
                  <a href={`tel:${settings.phone}`} className="hover:underline">
                    {settings.phone}
                  </a>
                </div>
                <div className="flex items-center gap-3">
                  <Mail className="w-4 h-4 text-stone-400 shrink-0" />
                  <a href={`mailto:${settings.email}`} className="hover:underline">
                    {settings.email}
                  </a>
                </div>
              </div>

              <div className="pt-4 border-t border-stone-100 flex flex-wrap gap-2.5">
                <a
                  href={settings.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5"
                  style={{ backgroundColor: branding.primaryColor }}
                >
                  <span>Open in Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={settings.instagramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 rounded-xl border border-stone-200 bg-white text-stone-800 text-xs font-semibold flex items-center gap-1.5 hover:bg-stone-50"
                >
                  <span>Instagram</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={settings.facebookUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 rounded-xl border border-stone-200 bg-white text-stone-800 text-xs font-semibold flex items-center gap-1.5 hover:bg-stone-50"
                >
                  <span>Facebook</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
              <h3 className="font-display text-lg font-semibold text-stone-900">Dine-In Tables & QR Tokens</h3>
              <p className="text-xs text-stone-500">
                Tap any table below to set your active dine-in table or test QR code validation at checkout.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {tables.map((tb) => {
                  const active = selectedTable?.id === tb.id;
                  return (
                    <button
                      key={tb.id}
                      type="button"
                      onClick={() => {
                        setSelectedTable(tb);
                        setTableInput(tb.tableNumber);
                        setActiveTab('menu');
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        active ? 'border-stone-900 bg-stone-50' : 'border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      <div className="font-mono-tabular text-sm font-semibold text-stone-900">
                        Table {tb.tableNumber}
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5">{tb.zone}</div>
                      <div className="font-mono-tabular text-[11px] text-stone-400 mt-1">
                        QR: {tb.qrCodeToken}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Sticky Bottom Cart Bar (<= 15% viewport height) */}
      {totalCartItems > 0 && !cartOpen && (
        <div className="sm:hidden fixed bottom-3 left-4 right-4 z-40">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="w-full py-3.5 px-5 rounded-xl text-white text-sm font-semibold flex items-center justify-between shadow-lg"
            style={{ backgroundColor: branding.primaryColor }}
          >
            <span>View Cart ({totalCartItems})</span>
            <span className="font-mono-tabular">{formatCents(totalCents, settings.currency)}</span>
          </button>
        </div>
      )}

      {/* Item Customization Modal */}
      <ItemDetailModal
        item={detailItem}
        currency={settings.currency}
        primaryColor={branding.primaryColor}
        onClose={() => setDetailItem(null)}
        onAddToCart={handleAddToCart}
      />

      {/* Gallery Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div className="max-w-3xl w-full bg-white rounded-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.caption}
              referrerPolicy="no-referrer"
              className="w-full max-h-[75vh] object-cover"
            />
            <div className="p-4 flex items-center justify-between">
              <p className="text-sm text-stone-800">{lightboxImage.caption}</p>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="px-3 py-1.5 rounded-lg bg-stone-100 text-xs font-medium text-stone-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shopping Cart & Dine-In Checkout Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
          onClick={() => setCartOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white h-full flex flex-col border-l border-stone-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-stone-900">Your Dine-In Order</h2>
                <p className="text-xs text-stone-500">{branding.appName}</p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-stone-100"
                aria-label="Close cart"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {cart.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <ShoppingBag className="w-10 h-10 text-stone-300 mx-auto" />
                  <p className="text-sm text-stone-500">Your cart is empty.</p>
                </div>
              ) : (
                <>
                  {/* Cart Lines */}
                  <div className="divide-y divide-stone-100 border border-stone-200 rounded-xl overflow-hidden">
                    {cart.map((c) => (
                      <div key={c.cartKey} className="p-3.5 bg-white flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-stone-900">{c.menuItem.name}</div>
                          {(c.selectedVariants.length > 0 || c.selectedAddons.length > 0) && (
                            <div className="text-xs text-stone-500 mt-0.5">
                              {[
                                ...c.selectedVariants.map((v) => v.name),
                                ...c.selectedAddons.map((a) => `+ ${a.name}`),
                              ].join(' · ')}
                            </div>
                          )}
                          {c.notes && <div className="text-xs text-amber-700 mt-0.5">Note: {c.notes}</div>}
                          <div className="flex items-center gap-2 mt-2.5">
                            <button
                              type="button"
                              onClick={() => updateCartQty(c.cartKey, -1)}
                              className="w-7 h-7 rounded-lg border border-stone-200 flex items-center justify-center hover:bg-stone-50"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-mono-tabular text-xs font-semibold w-5 text-center">
                              {c.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(c.cartKey, 1)}
                              className="w-7 h-7 rounded-lg border border-stone-200 flex items-center justify-center hover:bg-stone-50"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => updateCartQty(c.cartKey, -c.quantity)}
                              className="ml-2 text-stone-400 hover:text-red-600"
                              aria-label="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="font-mono-tabular text-sm font-semibold text-stone-900 shrink-0">
                          {formatCents(c.unitPriceCents * c.quantity, settings.currency)}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Mandatory Table Selection / QR Validation */}
                  <div className="space-y-3 bg-stone-50 border border-stone-200 rounded-xl p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-800">
                        Dine-In Table Selection (Required)
                      </span>
                      {selectedTable && (
                        <span className="text-xs font-medium text-emerald-700">
                          Verified: Table {selectedTable.tableNumber}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {tables.map((tb) => (
                        <button
                          key={tb.id}
                          type="button"
                          onClick={() => {
                            setSelectedTable(tb);
                            setTableInput(tb.tableNumber);
                            setTableVerifyError('');
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular font-medium border ${
                            selectedTable?.id === tb.id
                              ? 'bg-stone-900 text-white border-stone-900'
                              : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                          }`}
                        >
                          T{tb.tableNumber}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={tableInput}
                          onChange={(e) => setTableInput(e.target.value)}
                          placeholder="Table #"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-stone-200 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => handleVerifyTable('number')}
                          className="px-2.5 py-1.5 text-xs font-medium bg-white border border-stone-200 rounded-lg hover:bg-stone-100"
                        >
                          Set
                        </button>
                      </div>
                      <div className="flex gap-1">
                        <div className="relative flex-1">
                          <QrCode className="w-3.5 h-3.5 text-stone-400 absolute left-2 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={qrInput}
                            onChange={(e) => setQrInput(e.target.value)}
                            placeholder="QR Token"
                            className="w-full pl-7 pr-2 py-1.5 text-xs bg-white border border-stone-200 rounded-lg"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleVerifyTable('qr')}
                          className="px-2.5 py-1.5 text-xs font-medium bg-white border border-stone-200 rounded-lg hover:bg-stone-100"
                        >
                          Scan
                        </button>
                      </div>
                    </div>
                    {tableVerifyError && <p className="text-xs text-red-700">{tableVerifyError}</p>}
                  </div>

                  {/* Guest Checkout Form */}
                  <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Guest Name <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        placeholder="Your name for table service"
                        className="w-full px-3 py-2 text-sm border border-stone-200 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Phone Number (optional, for order lookup)
                      </label>
                      <input
                        type="tel"
                        value={guestPhone}
                        onChange={(e) => setGuestPhone(e.target.value)}
                        placeholder="(503) 555-0199"
                        className="w-full px-3 py-2 text-sm border border-stone-200 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Kitchen Instructions
                      </label>
                      <textarea
                        rows={2}
                        value={specialInstructions}
                        onChange={(e) => setSpecialInstructions(e.target.value)}
                        placeholder="Allergies, extra napkins, timing..."
                        className="w-full px-3 py-2 text-sm border border-stone-200 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">Payment Option</label>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'PAY_AT_COUNTER', label: 'At Counter' },
                            { id: 'PAY_AT_TABLE', label: 'At Table' },
                            { id: 'CARD_DEMO', label: 'Pay Now' },
                          ] as const
                        ).map((pm) => (
                          <button
                            key={pm.id}
                            type="button"
                            onClick={() => setPaymentMethod(pm.id)}
                            className={`py-2 px-2 rounded-lg text-xs font-medium border ${
                              paymentMethod === pm.id
                                ? 'bg-stone-900 text-white border-stone-900'
                                : 'bg-white text-stone-700 border-stone-200'
                            }`}
                          >
                            {pm.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </form>
                </>
              )}
            </div>

            {cart.length > 0 && (
              <div className="p-5 border-t border-stone-200 bg-stone-50 space-y-3">
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotal</span>
                    <span className="font-mono-tabular">{formatCents(subtotalCents, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>Tax ({(settings.taxRateBps / 100).toFixed(2)}%)</span>
                    <span className="font-mono-tabular">{formatCents(taxCents, settings.currency)}</span>
                  </div>
                  {feeCents > 0 && (
                    <div className="flex justify-between text-stone-600">
                      <span>Service Fee</span>
                      <span className="font-mono-tabular">{formatCents(feeCents, settings.currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-semibold text-stone-900 pt-2 border-t border-stone-200">
                    <span>Total</span>
                    <span className="font-mono-tabular">{formatCents(totalCents, settings.currency)}</span>
                  </div>
                </div>

                {checkoutError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {checkoutError}
                  </div>
                )}

                <button
                  type="submit"
                  form="checkout-form"
                  disabled={placingOrder}
                  className="w-full py-3 px-4 rounded-xl text-white text-sm font-semibold disabled:opacity-50"
                  style={{ backgroundColor: branding.primaryColor }}
                >
                  {placingOrder ? 'Submitting Order...' : `Place Dine-In Order · ${formatCents(totalCents, settings.currency)}`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
