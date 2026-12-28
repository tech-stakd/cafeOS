import React, { useEffect, useState } from 'react';
import { Coffee, Minus, Plus, X } from 'lucide-react';
import type { MenuItem, MenuItemAddon, MenuItemVariant } from '../../shared/types.ts';
import { formatCents } from '../../lib/format.ts';

export interface CartItemDraft {
  cartKey: string;
  menuItem: MenuItem;
  quantity: number;
  selectedVariants: MenuItemVariant[];
  selectedAddons: MenuItemAddon[];
  notes: string;
  unitPriceCents: number;
}

interface ItemDetailModalProps {
  item: MenuItem | null;
  currency: string;
  primaryColor: string;
  onClose: () => void;
  onAddToCart: (draft: CartItemDraft) => void;
}

export function ItemDetailModal({
  item,
  currency,
  primaryColor,
  onClose,
  onAddToCart,
}: ItemDetailModalProps) {
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string>>({});
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (!item) return;
    const defaults: Record<string, string> = {};
    const groups = Array.from(new Set(item.variants.map((v) => v.groupName)));
    for (const g of groups) {
      const groupVars = item.variants.filter((v) => v.groupName === g);
      const def = groupVars.find((v) => v.isDefault) || groupVars[0];
      if (def) defaults[g] = def.id;
    }
    setSelectedByGroup(defaults);
    setSelectedAddonIds([]);
    setQuantity(1);
    setNotes('');
    setImgFailed(false);
  }, [item]);

  if (!item) return null;

  const isUnavailable = !item.isAvailable || item.isSoldOut;
  const groups = Array.from(new Set(item.variants.map((v) => v.groupName)));
  const selectedVariants = item.variants.filter((v) => selectedByGroup[v.groupName] === v.id);
  const selectedAddons = item.addons.filter((a) => selectedAddonIds.includes(a.id));

  const unitPriceCents =
    item.basePriceCents +
    selectedVariants.reduce((sum, v) => sum + v.priceDeltaCents, 0) +
    selectedAddons.reduce((sum, a) => sum + a.priceCents, 0);

  const toggleAddon = (id: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAdd = () => {
    if (isUnavailable) return;
    const variantKey = selectedVariants.map((v) => v.id).sort().join(',');
    const addonKey = selectedAddons.map((a) => a.id).sort().join(',');
    const cartKey = `${item.id}|${variantKey}|${addonKey}|${notes.trim()}`;
    onAddToCart({
      cartKey,
      menuItem: item,
      quantity,
      selectedVariants,
      selectedAddons,
      notes: notes.trim(),
      unitPriceCents,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[90vh] flex flex-col border border-stone-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative h-52 bg-stone-100 shrink-0">
          {item.imageUrl && !imgFailed ? (
            <img
              src={item.imageUrl}
              alt={item.name}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-stone-100 text-stone-500">
              <Coffee className="w-10 h-10 mb-2 opacity-60" />
              <span className="font-display text-lg text-stone-700">{item.name}</span>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close item details"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/90 text-stone-900 flex items-center justify-center hover:bg-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          <div>
            <div className="flex items-start justify-between gap-4">
              <h3 className="font-display text-2xl font-semibold text-stone-900">{item.name}</h3>
              <span className="font-mono-tabular text-lg font-semibold text-stone-900 shrink-0">
                {formatCents(item.basePriceCents, currency)}
              </span>
            </div>
            <p className="mt-2 text-sm text-stone-600 leading-relaxed">{item.description}</p>
            {isUnavailable && (
              <p className="mt-2 text-xs font-medium text-red-700">
                Sold out for today — check back tomorrow morning.
              </p>
            )}
          </div>

          {groups.map((group) => {
            const opts = item.variants.filter((v) => v.groupName === group);
            return (
              <div key={group} className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
                  <span>{group}</span>
                  <span className="text-stone-400 font-normal">Select one</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {opts.map((opt) => {
                    const active = selectedByGroup[group] === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedByGroup((p) => ({ ...p, [group]: opt.id }))}
                        className={`px-3.5 py-2.5 rounded-xl border text-left text-sm transition-colors flex items-center justify-between ${
                          active
                            ? 'border-stone-900 bg-stone-900 text-white'
                            : 'border-stone-200 bg-white text-stone-800 hover:bg-stone-50'
                        }`}
                        style={active ? { backgroundColor: primaryColor, borderColor: primaryColor } : undefined}
                      >
                        <span className="truncate">{opt.name}</span>
                        <span className="font-mono-tabular text-xs opacity-80 ml-2 shrink-0">
                          {opt.priceDeltaCents > 0 ? `+${formatCents(opt.priceDeltaCents, currency)}` : 'Included'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {item.addons.filter((a) => a.isAvailable).length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
                <span>Extras & Toppings</span>
                <span className="text-stone-400 font-normal">Optional</span>
              </div>
              <div className="space-y-2">
                {item.addons
                  .filter((a) => a.isAvailable)
                  .map((addon) => {
                    const checked = selectedAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() => toggleAddon(addon.id)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-sm flex items-center justify-between transition-colors ${
                          checked
                            ? 'border-stone-900 bg-stone-50 text-stone-900 font-medium'
                            : 'border-stone-200 text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        <span>{addon.name}</span>
                        <span className="font-mono-tabular text-xs text-stone-600">
                          {addon.priceCents > 0 ? `+${formatCents(addon.priceCents, currency)}` : 'Free'}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1.5">
              Preparation Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Extra hot, light ice, allergy note..."
              className="w-full px-3.5 py-2.5 text-sm border border-stone-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-stone-900"
            />
          </div>
        </div>

        <div className="p-4 sm:p-5 border-t border-stone-200 bg-stone-50 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 bg-white border border-stone-200 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-stone-700 hover:bg-stone-100"
              aria-label="Decrease quantity"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="font-mono-tabular text-sm font-semibold w-7 text-center">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-stone-700 hover:bg-stone-100"
              aria-label="Increase quantity"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={isUnavailable}
            onClick={handleAdd}
            className="flex-1 py-3 px-5 rounded-xl text-white text-sm font-semibold transition-opacity disabled:opacity-40 flex items-center justify-between"
            style={{ backgroundColor: primaryColor }}
          >
            <span>{isUnavailable ? 'Sold Out' : 'Add to Order'}</span>
            <span className="font-mono-tabular">{formatCents(unitPriceCents * quantity, currency)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
