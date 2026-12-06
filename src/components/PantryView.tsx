import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Minus,
  Plus,
  ScanBarcode,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { GroceryItem } from '../types';

interface PantryViewProps {
  grocery: GroceryItem[];
  onUpsertGrocery: (item: Omit<GroceryItem, 'id' | 'updated_at'>) => void;
  onDeleteGrocery: (syncId: string) => void;
}

const CATEGORIES = [
  'All',
  'Meat & Poultry',
  'Fish & Seafood',
  'Dairy & Eggs',
  'Bakery & Grains',
  'Produce',
  'Pantry Protein',
  'Oils & Nuts',
];

export const PantryView: React.FC<PantryViewProps> = ({
  grocery,
  onUpsertGrocery,
  onDeleteGrocery,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);

  // Add item form
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Produce');
  const [newQty, setNewQty] = useState(1);
  const [newUnit, setNewUnit] = useState('kg');
  const [newThreshold, setNewThreshold] = useState(0.5);
  const [newExpiry, setNewExpiry] = useState('');
  const [newBarcode, setNewBarcode] = useState('');

  const lowStockList = useMemo(
    () => grocery.filter((g) => g.quantity <= g.low_stock_threshold),
    [grocery]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return grocery.filter((item) => {
      if (onlyLowStock && item.quantity > item.low_stock_threshold) return false;
      if (category !== 'All' && item.category !== category) return false;
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.barcode && item.barcode.includes(q))
        );
      }
      return true;
    });
  }, [grocery, search, category, onlyLowStock]);

  const adjustQuantity = (item: GroceryItem, delta: number) => {
    const step = item.unit === 'g' || item.unit === 'ml' ? 50 : item.unit === 'kg' ? 0.25 : 1;
    const nextQty = Math.max(0, Number((item.quantity + delta * step).toFixed(2)));
    onUpsertGrocery({
      name: item.name,
      category: item.category,
      quantity: nextQty,
      unit: item.unit,
      low_stock_threshold: item.low_stock_threshold,
      expiry_date: item.expiry_date,
      barcode: item.barcode,
      notes: item.notes,
      client_sync_id: item.client_sync_id,
    });
  };

  const handleBarcodeLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const match = grocery.find((g) => g.barcode === code);
    if (match) {
      adjustQuantity(match, 1);
      setBarcodeInput('');
      setSearch(match.name);
    } else {
      setNewBarcode(code);
      setShowAdd(true);
      setBarcodeInput('');
    }
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onUpsertGrocery({
      name: newName.trim(),
      category: newCategory,
      quantity: Math.max(0, newQty),
      unit: newUnit.trim() || 'pcs',
      low_stock_threshold: Math.max(0, newThreshold),
      expiry_date: newExpiry || null,
      barcode: newBarcode.trim() || null,
      notes: '',
      client_sync_id: crypto.randomUUID(),
    });
    setNewName('');
    setNewBarcode('');
    setNewExpiry('');
    setShowAdd(false);
  };

  const copyRestockList = () => {
    const text = lowStockList
      .map((item) => `- ${item.name} (current: ${item.quantity} ${item.unit}, min: ${item.low_stock_threshold} ${item.unit})`)
      .join('\n');
    navigator.clipboard?.writeText(text || 'All staples stocked.');
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Action & Barcode Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search grocery stock (e.g., Areesh, Chicken, Rice)..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
            />
          </div>

          <form onSubmit={handleBarcodeLookup} className="flex items-center gap-2">
            <div className="relative">
              <ScanBarcode className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
              <input
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Barcode (e.g. 622900100001)"
                className="min-h-[44px] w-48 pl-9 pr-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-xs font-medium rounded-xl whitespace-nowrap shrink-0"
            >
              Scan / Match
            </button>
          </form>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setOnlyLowStock(!onlyLowStock)}
            className={`min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
              onlyLowStock
                ? 'border-amber-600 bg-amber-50 text-amber-800'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Restock Needed ({lowStockList.length})
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add Item
          </button>
        </div>
      </div>

      {/* Add Item Drawer */}
      {showAdd && (
        <form
          onSubmit={handleAddItem}
          className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
        >
          <h3 className="text-base font-semibold text-slate-900">Add Grocery Stock Item</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Item name (e.g., Red Lentils)"
              className="min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
            >
              {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                step="0.1"
                min={0}
                value={newQty}
                onChange={(e) => setNewQty(Number(e.target.value))}
                placeholder="Qty"
                className="w-24 min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
              />
              <input
                type="text"
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                placeholder="Unit (kg/pcs)"
                className="flex-1 min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>
            <input
              type="number"
              step="0.1"
              min={0}
              value={newThreshold}
              onChange={(e) => setNewThreshold(Number(e.target.value))}
              placeholder="Low-stock threshold"
              className="min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <input
              type="date"
              value={newExpiry}
              onChange={(e) => setNewExpiry(e.target.value)}
              className="min-h-[44px] px-3 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl"
            />
            <input
              type="text"
              value={newBarcode}
              onChange={(e) => setNewBarcode(e.target.value)}
              placeholder="Barcode / SKU (optional)"
              className="min-h-[44px] px-3 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="min-h-[44px] px-4 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 bg-teal-700 text-white text-xs font-medium rounded-xl"
              >
                Save to Pantry
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-xl whitespace-nowrap shrink-0 transition-colors ${
              category === c
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Inventory List */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Egyptian Pantry Inventory</h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">{filtered.length} items</span>
          </div>

          <ul className="divide-y divide-slate-100">
            {filtered.map((item) => {
              const isLow = item.quantity <= item.low_stock_threshold;
              return (
                <li key={item.client_sync_id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                      {isLow && (
                        <span className="text-xs font-medium text-amber-700 flex items-center gap-1 shrink-0">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Low stock
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {item.category}
                      {item.expiry_date ? ` · Exp ${item.expiry_date}` : ''}
                      {item.barcode ? ` · SKU ${item.barcode}` : ''}
                    </p>
                    {item.notes && <p className="text-xs text-slate-500">{item.notes}</p>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => adjustQuantity(item, -1)}
                      aria-label={`Decrease ${item.name}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-slate-200 rounded-xl hover:bg-slate-50"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-20 text-center text-sm font-mono tabular-nums font-semibold text-slate-900">
                      {item.quantity} {item.unit}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustQuantity(item, 1)}
                      aria-label={`Increase ${item.name}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-slate-200 rounded-xl hover:bg-slate-50"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteGrocery(item.client_sync_id)}
                      aria-label={`Delete ${item.name}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Auto-Suggested Restock List */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">Auto-Restock List</h3>
            </div>
            <button
              type="button"
              onClick={copyRestockList}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-xl hover:bg-slate-50 flex items-center gap-1"
            >
              {copiedMsg ? <Check className="w-3.5 h-3.5 text-teal-700" /> : null}
              {copiedMsg ? 'Copied' : 'Copy List'}
            </button>
          </div>

          <p className="text-xs text-slate-600">
            Items automatically appear here whenever current stock drops to or below your threshold.
          </p>

          {lowStockList.length === 0 ? (
            <div className="p-4 bg-slate-50 rounded-xl text-xs text-slate-600">
              All Egyptian diet staples are well stocked for this week.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {lowStockList.map((item) => (
                <li key={item.client_sync_id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{item.name}</p>
                    <p className="font-mono tabular-nums text-amber-700">
                      {item.quantity} / min {item.low_stock_threshold} {item.unit}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => adjustQuantity(item, 2)}
                    className="min-h-[36px] px-2.5 py-1 bg-slate-900 text-white rounded-lg text-xs font-medium shrink-0"
                  >
                    Restock
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
};
