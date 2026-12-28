import React, { useState } from 'react';
import { X } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';

interface AgencyOnboardModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (slug: string) => void;
}

export function AgencyOnboardModal({ open, onClose, onCreated }: AgencyOnboardModalProps) {
  const [cafeName, setCafeName] = useState('');
  const [city, setCity] = useState('');
  const [tagline, setTagline] = useState('Specialty Coffee & Fresh Pastries');
  const [primaryColor, setPrimaryColor] = useState('#1E293B');
  const [secondaryColor, setSecondaryColor] = useState('#B45309');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.onboardTenant({
        cafeName,
        city,
        tagline,
        primaryColor,
        secondaryColor,
        ownerName,
        ownerEmail,
        ownerPassword,
      });
      setCafeName('');
      setCity('');
      setOwnerName('');
      setOwnerEmail('');
      setOwnerPassword('');
      onCreated(res.slug);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to onboard cafe');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-stone-200 rounded-2xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-stone-100 pb-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-stone-900">
              Onboard New White-Label Cafe
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Provisions isolated tenant database scope, 5 tables, default menu, and owner account.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-stone-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-stone-700 mb-1">Cafe Brand Name</label>
              <input
                type="text"
                required
                value={cafeName}
                onChange={(e) => setCafeName(e.target.value)}
                placeholder="e.g., Bluebird Espresso"
                className="w-full px-3 py-2 border border-stone-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-stone-700 mb-1">City, State</label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g., Austin, TX"
                className="w-full px-3 py-2 border border-stone-200 rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-stone-700 mb-1">Tagline</label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full px-3 py-2 border border-stone-200 rounded-xl"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-stone-700 mb-1">Primary Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="w-9 h-8 rounded border border-stone-200"
                />
                <input
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 font-mono-tabular border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-stone-700 mb-1">Accent Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="w-9 h-8 rounded border border-stone-200"
                />
                <input
                  type="text"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 font-mono-tabular border border-stone-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-stone-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-stone-700 mb-1">Owner Name</label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Jordan Taylor"
                className="w-full px-3 py-2 border border-stone-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-stone-700 mb-1">Owner Email</label>
              <input
                type="email"
                required
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="owner@bluebird.com"
                className="w-full px-3 py-2 border border-stone-200 rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-stone-700 mb-1">Owner Password (6+ chars)</label>
            <input
              type="password"
              required
              minLength={6}
              value={ownerPassword}
              onChange={(e) => setOwnerPassword(e.target.value)}
              placeholder="Create secure password"
              className="w-full px-3 py-2 border border-stone-200 rounded-xl"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700">{error}</div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-stone-200 text-stone-700 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-xl bg-stone-900 text-white font-semibold disabled:opacity-50"
            >
              {loading ? 'Provisioning...' : 'Launch Branded Cafe'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
