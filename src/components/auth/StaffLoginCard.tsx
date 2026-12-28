import React, { useState } from 'react';
import { Lock, ArrowRight } from 'lucide-react';
import type { RoleCode, StaffSession } from '../../shared/types.ts';
import { api, ApiError } from '../../lib/api.ts';

interface StaffLoginCardProps {
  tenantSlug: string;
  cafeName: string;
  requiredRole?: RoleCode;
  onAuthenticated: (session: StaffSession) => void;
}

const DEMO_ACCOUNTS: Record<string, Array<{ role: RoleCode; label: string; email: string }>> = {
  'roast-ember': [
    { role: 'OWNER', label: 'Owner (Elena Vance)', email: 'owner@roastember.com' },
    { role: 'CHEF', label: 'Chef 1 (Marco Rossi)', email: 'chef1@roastember.com' },
    { role: 'CHEF', label: 'Chef 2 (Sora Takahashi)', email: 'chef2@roastember.com' },
    { role: 'WAITER', label: 'Waiter 1 (Liam Brooks)', email: 'waiter1@roastember.com' },
    { role: 'WAITER', label: 'Waiter 2 (Maya Chen)', email: 'waiter2@roastember.com' },
  ],
  'juniper-matcha': [
    { role: 'OWNER', label: 'Owner (Kenji Sato)', email: 'owner@junipermatcha.com' },
    { role: 'CHEF', label: 'Chef 1 (Aoi Nakamura)', email: 'chef1@junipermatcha.com' },
    { role: 'WAITER', label: 'Waiter 1 (Theo Morales)', email: 'waiter1@junipermatcha.com' },
  ],
};

export function StaffLoginCard({
  tenantSlug,
  cafeName,
  requiredRole,
  onAuthenticated,
}: StaffLoginCardProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const demoList = (DEMO_ACCOUNTS[tenantSlug] || []).filter(
    (a) => !requiredRole || a.role === requiredRole || a.role === 'OWNER'
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await api.loginStaff({ tenantSlug, email, password });
      if (requiredRole && session.role !== requiredRole && session.role !== 'OWNER') {
        setError(`This workspace requires ${requiredRole} or OWNER access (signed in as ${session.role}).`);
        return;
      }
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto my-12 bg-white border border-stone-200 rounded-2xl p-8">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-xl bg-stone-900 text-white flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-display text-xl font-semibold text-stone-900">
            {requiredRole ? `${requiredRole.charAt(0) + requiredRole.slice(1).toLowerCase()} Sign In` : 'Staff Sign In'}
          </h2>
          <p className="text-sm text-stone-500">{cafeName}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-stone-700 mb-1.5">Staff Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@roastember.com"
            className="w-full px-3.5 py-2.5 text-sm border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-stone-900"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-stone-700 mb-1.5">Password</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            className="w-full px-3.5 py-2.5 text-sm border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-stone-900"
          />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 px-4 bg-stone-900 text-white text-sm font-medium rounded-xl hover:bg-stone-800 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <span>{loading ? 'Verifying...' : 'Sign In to Workspace'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>

      {demoList.length > 0 && (
        <div className="mt-6 pt-6 border-t border-stone-100">
          <p className="text-xs font-medium text-stone-500 mb-2.5">
            Demo Staff Accounts (password: <span className="font-mono-tabular text-stone-700">CafeOS!2026</span>)
          </p>
          <div className="space-y-1.5">
            {demoList.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setEmail(acc.email);
                  setPassword('CafeOS!2026');
                  setError('');
                }}
                className="w-full text-left px-3 py-2 rounded-lg border border-stone-200 hover:bg-stone-50 transition-colors flex items-center justify-between text-xs"
              >
                <span className="font-medium text-stone-800">{acc.label}</span>
                <span className="font-mono-tabular text-stone-500">{acc.email}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
