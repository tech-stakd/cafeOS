import React, { useCallback, useEffect, useState } from 'react';
import { LogOut, Plus } from 'lucide-react';
import type { CafeBootstrap, RoleCode, StaffSession, TenantSummary } from './shared/types.ts';
import { api } from './lib/api.ts';
import { AgencyOnboardModal } from './components/AgencyOnboardModal.tsx';
import { StaffLoginCard } from './components/auth/StaffLoginCard.tsx';
import { AdminDashboard } from './components/admin/AdminDashboard.tsx';
import { CustomerApp } from './components/customer/CustomerApp.tsx';
import { KitchenDashboard } from './components/kitchen/KitchenDashboard.tsx';
import { WaiterDashboard } from './components/waiter/WaiterDashboard.tsx';

type WorkspaceMode = 'customer' | 'admin' | 'kitchen' | 'waiter';

export default function App() {
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [activeSlug, setActiveSlug] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('cafe') || 'roast-ember';
  });
  const [cafe, setCafe] = useState<CafeBootstrap | null>(null);
  const [loadingCafe, setLoadingCafe] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [workspace, setWorkspace] = useState<WorkspaceMode>('customer');
  // Session token stored strictly in React memory (never localStorage)
  const [session, setSession] = useState<StaffSession | null>(null);
  const [onboardOpen, setOnboardOpen] = useState(false);

  const loadTenants = useCallback(async () => {
    try {
      const list = await api.listTenants();
      setTenants(list);
      if (list.length > 0 && !list.some((t) => t.slug === activeSlug)) {
        setActiveSlug(list[0].slug);
      }
    } catch {
      // handled below
    }
  }, [activeSlug]);

  const loadCafe = useCallback(async (slug: string) => {
    setLoadingCafe(true);
    setLoadError('');
    try {
      const data = await api.getCafeBootstrap(slug);
      setCafe(data);
    } catch {
      setLoadError('Unable to load cafe data. Please verify the server is running.');
    } finally {
      setLoadingCafe(false);
    }
  }, []);

  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  useEffect(() => {
    loadCafe(activeSlug);
  }, [activeSlug, loadCafe]);

  const handleSelectTenant = (slug: string) => {
    setActiveSlug(slug);
    // Clear staff session when switching cafes to enforce strict tenant isolation
    if (session && session.tenantSlug !== slug) {
      setSession(null);
    }
  };

  const hasAccess = (required: RoleCode): boolean => {
    if (!session || session.tenantSlug !== activeSlug) return false;
    return session.role === required || session.role === 'OWNER';
  };

  return (
    <div className="min-h-screen flex flex-col bg-stone-50 text-stone-900">
      {/* Global 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Title + Active White-Label Tenant Selector */}
          <div className="flex items-center gap-4 shrink-0">
            <span className="font-display text-lg font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0">
              CafeOS
            </span>
            {tenants.length > 0 && (
              <select
                aria-label="Select cafe tenant"
                value={activeSlug}
                onChange={(e) => handleSelectTenant(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium bg-stone-50 border border-stone-200 rounded-lg text-stone-800 max-w-[180px] truncate"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.slug}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Zone 2: Single-Line Role Workspace Links */}
          <nav className="flex items-center gap-5 overflow-x-auto text-sm font-medium">
            {(
              [
                { id: 'customer', label: 'Customer App' },
                { id: 'admin', label: 'Owner Admin' },
                { id: 'kitchen', label: 'Kitchen KDS' },
                { id: 'waiter', label: 'Waiter' },
              ] as const
            ).map((item) => {
              const active = workspace === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setWorkspace(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-stone-900 border-stone-900 font-semibold'
                      : 'text-stone-500 border-transparent hover:text-stone-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {workspace !== 'customer' && session && session.tenantSlug === activeSlug ? (
              <button
                type="button"
                onClick={() => setSession(null)}
                className="px-3.5 py-2 rounded-lg border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setOnboardOpen(true)}
                className="px-4 py-2 rounded-lg bg-stone-900 text-white text-xs font-medium hover:bg-stone-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Onboard Cafe</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Active Workspace Viewport */}
      <div className="flex-1">
        {loadingCafe && !cafe ? (
          <div className="max-w-6xl mx-auto px-6 py-12 space-y-6">
            <div className="h-64 rounded-2xl bg-stone-200 animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-64 rounded-2xl bg-stone-200 animate-pulse" />
              ))}
            </div>
          </div>
        ) : loadError || !cafe ? (
          <div className="max-w-md mx-auto my-16 p-6 bg-white border border-stone-200 rounded-2xl text-center space-y-3">
            <p className="text-sm text-red-700">{loadError || 'Cafe unavailable'}</p>
            <button
              type="button"
              onClick={() => loadCafe(activeSlug)}
              className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        ) : workspace === 'customer' ? (
          <CustomerApp cafe={cafe} onRefreshCafe={() => loadCafe(activeSlug)} />
        ) : workspace === 'admin' ? (
          hasAccess('OWNER') ? (
            <AdminDashboard
              cafe={cafe}
              session={session!}
              onRefreshCafe={() => {
                loadCafe(activeSlug);
                loadTenants();
              }}
            />
          ) : (
            <StaffLoginCard
              tenantSlug={activeSlug}
              cafeName={cafe.branding.appName}
              requiredRole="OWNER"
              onAuthenticated={(s) => setSession(s)}
            />
          )
        ) : workspace === 'kitchen' ? (
          hasAccess('CHEF') ? (
            <KitchenDashboard cafe={cafe} session={session!} />
          ) : (
            <StaffLoginCard
              tenantSlug={activeSlug}
              cafeName={cafe.branding.appName}
              requiredRole="CHEF"
              onAuthenticated={(s) => setSession(s)}
            />
          )
        ) : hasAccess('WAITER') ? (
          <WaiterDashboard cafe={cafe} session={session!} />
        ) : (
          <StaffLoginCard
            tenantSlug={activeSlug}
            cafeName={cafe.branding.appName}
            requiredRole="WAITER"
            onAuthenticated={(s) => setSession(s)}
          />
        )}
      </div>

      <AgencyOnboardModal
        open={onboardOpen}
        onClose={() => setOnboardOpen(false)}
        onCreated={async (slug) => {
          await loadTenants();
          handleSelectTenant(slug);
          setWorkspace('customer');
        }}
      />
    </div>
  );
}
