import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  Banknote,
  Barcode,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  LogOut,
  Minus,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  Smartphone,
  Split,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { formatKes, SCHOOLS } from '../data/schools';
import { syncFiscalSaleToFirestore } from '../lib/firebase';
import type {
  FiscalSaleRecord,
  InventorySkuItem,
  ShopTaxConfig,
  StudentGender,
  UniformItem,
} from '../types/uniform';
import { OwnerMobileNav, type OwnerSectionKey } from './OwnerMobileNav';
import type { StaffSession } from './StaffAuthGate';
import { ThermalReceipt } from './ThermalReceipt';

interface PosCartLine {
  sku: string;
  barcode: string;
  schoolId: string;
  schoolName: string;
  gender: StudentGender;
  itemId: string;
  itemName: string;
  category: UniformItem['category'];
  size: string;
  unitPriceKes: number;
  quantity: number;
  embroidery: boolean;
  availableStock: number;
}

interface PosTerminalPageProps {
  session: StaffSession;
  initialTab?: 'sale' | 'queue' | 'inventory';
  onLogout: () => void;
  onNavigateHome: () => void;
  onNavigateEtimsAdmin: () => void;
}

const CATEGORY_FILTERS: Array<'All' | UniformItem['category']> = [
  'All',
  'Top',
  'Knitwear',
  'Bottom',
  'Blazer',
  'Tie',
  'Socks',
  'Shoes',
  'Games / PE',
];

export function PosTerminalPage({
  session,
  initialTab = 'sale',
  onLogout,
  onNavigateHome,
  onNavigateEtimsAdmin,
}: PosTerminalPageProps) {
  const [activeTab, setActiveTab] = useState<'sale' | 'queue' | 'inventory'>(initialTab);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(SCHOOLS[0].id);
  const [selectedGender, setSelectedGender] = useState<StudentGender>('Boys');
  const [selectedCategory, setSelectedCategory] = useState<'All' | UniformItem['category']>('All');
  const [inventory, setInventory] = useState<InventorySkuItem[]>([]);
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventorySchoolFilter, setInventorySchoolFilter] = useState<string>('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [editingSku, setEditingSku] = useState<string | null>(null);
  const [editingQtyInput, setEditingQtyInput] = useState<string>('');
  const [stockBusySku, setStockBusySku] = useState<string | null>(null);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);

  const [posCart, setPosCart] = useState<PosCartLine[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerKraPin, setCustomerKraPin] = useState('');
  const [discountKes, setDiscountKes] = useState<number>(0);

  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'MPESA' | 'CARD' | 'SPLIT'>('CASH');
  const [paymentRef, setPaymentRef] = useState('');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [splitCash, setSplitCash] = useState<string>('');
  const [splitMpesaRef, setSplitMpesaRef] = useState('');

  const [simulateOffline, setSimulateOffline] = useState(false);
  const [autoPrint, setAutoPrint] = useState(true);
  const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');
  const [submittingSale, setSubmittingSale] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [onlineQueue, setOnlineQueue] = useState<FiscalSaleRecord[]>([]);
  const [taxConfig, setTaxConfig] = useState<ShopTaxConfig | null>(null);
  const [receiptModalSale, setReceiptModalSale] = useState<{
    sale: FiscalSaleRecord;
    autoPrintNow: boolean;
  } | null>(null);

  const [stkPhoneSending, setStkPhoneSending] = useState(false);
  const [stkPendingCheckoutId, setStkPendingCheckoutId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
    }),
    [session.token]
  );

  const loadInventory = useCallback(async () => {
    try {
      const res = await fetch('/api/pos/inventory', { headers: authHeaders });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as { items: InventorySkuItem[] };
        setInventory(json.items || []);
      }
    } catch {
      // ignore transient network errors
    }
  }, [authHeaders, onLogout]);

  const loadOnlineQueue = useCallback(async () => {
    try {
      const res = await fetch('/api/pos/online-queue', { headers: authHeaders });
      if (res.ok) {
        const json = (await res.json()) as {
          orders: FiscalSaleRecord[];
          taxConfig: ShopTaxConfig;
        };
        setOnlineQueue(json.orders || []);
        setTaxConfig(json.taxConfig);
      }
    } catch {
      // ignore transient network errors
    }
  }, [authHeaders]);

  useEffect(() => {
    loadInventory();
    loadOnlineQueue();
  }, [loadInventory, loadOnlineQueue]);

  // Keep selected gender valid when switching single-gender schools
  const currentSchool = useMemo(
    () => SCHOOLS.find((s) => s.id === selectedSchoolId) || SCHOOLS[0],
    [selectedSchoolId]
  );

  useEffect(() => {
    if (currentSchool.genderType === 'Girls' && selectedGender !== 'Girls') {
      setSelectedGender('Girls');
    } else if (currentSchool.genderType === 'Boys' && selectedGender !== 'Boys') {
      setSelectedGender('Boys');
    }
  }, [currentSchool, selectedGender]);

  const schoolInventoryItems = useMemo(() => {
    return inventory.filter(
      (it) =>
        it.schoolId === selectedSchoolId &&
        it.gender === selectedGender &&
        (selectedCategory === 'All' || it.category === selectedCategory)
    );
  }, [inventory, selectedSchoolId, selectedGender, selectedCategory]);

  // Group school items by itemId -> sizes
  const groupedSchoolItems = useMemo(() => {
    const map = new Map<
      string,
      {
        itemId: string;
        itemName: string;
        category: UniformItem['category'];
        unitPriceKes: number;
        sizes: InventorySkuItem[];
      }
    >();
    for (const row of schoolInventoryItems) {
      const existing = map.get(row.itemId);
      if (existing) {
        existing.sizes.push(row);
      } else {
        map.set(row.itemId, {
          itemId: row.itemId,
          itemName: row.itemName,
          category: row.category,
          unitPriceKes: row.unitPriceKes,
          sizes: [row],
        });
      }
    }
    return Array.from(map.values());
  }, [schoolInventoryItems]);

  const addSkuToPosCart = (skuItem: InventorySkuItem) => {
    setErrorMsg(null);
    setPosCart((prev) => {
      const idx = prev.findIndex((p) => p.sku === skuItem.sku);
      if (idx !== -1) {
        const copy = [...prev];
        copy[idx] = {
          ...copy[idx],
          quantity: Math.min(50, copy[idx].quantity + 1),
        };
        return copy;
      }
      return [
        ...prev,
        {
          sku: skuItem.sku,
          barcode: skuItem.barcode,
          schoolId: skuItem.schoolId,
          schoolName: skuItem.schoolName,
          gender: skuItem.gender,
          itemId: skuItem.itemId,
          itemName: skuItem.itemName,
          category: skuItem.category,
          size: skuItem.size,
          unitPriceKes: skuItem.unitPriceKes,
          quantity: 1,
          embroidery: false,
          availableStock: skuItem.stockQty,
        },
      ];
    });
  };

  const handleBarcodeScan = async (e: FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    setScanFeedback(null);

    try {
      const res = await fetch(`/api/pos/inventory/scan/${encodeURIComponent(code)}`, {
        headers: authHeaders,
      });
      if (!res.ok) {
        const match = inventory.find(
          (i) =>
            i.barcode.toLowerCase() === code.toLowerCase() ||
            i.sku.toLowerCase() === code.toLowerCase()
        );
        if (!match) {
          setScanFeedback(`No item matched "${code}".`);
          return;
        }
        addSkuToPosCart(match);
        setScanFeedback(`Added: ${match.schoolName} — ${match.itemName} (${match.size})`);
        setBarcodeInput('');
        return;
      }
      const json = (await res.json()) as { item: InventorySkuItem };
      addSkuToPosCart(json.item);
      setScanFeedback(
        `Added: ${json.item.schoolName} — ${json.item.itemName} (${json.item.size})`
      );
      setBarcodeInput('');
    } catch {
      setScanFeedback('Could not look up that code.');
    }
  };

  const cartTotals = useMemo(() => {
    const subtotal = posCart.reduce((s, l) => s + l.unitPriceKes * l.quantity, 0);
    const embroidery = posCart.reduce(
      (s, l) => s + (l.embroidery ? 150 * l.quantity : 0),
      0
    );
    const grossBeforeDisc = subtotal + embroidery;
    const cleanDiscount = Math.min(Math.max(0, discountKes), Math.max(0, grossBeforeDisc - 1));
    const total = Math.max(0, grossBeforeDisc - cleanDiscount);
    const isVat = (taxConfig?.taxObligation || 'VAT_16') === 'VAT_16';
    const taxable = isVat ? Math.round((total / 1.16) * 100) / 100 : total;
    const vat = isVat ? Math.round((total - taxable) * 100) / 100 : 0;
    return { subtotal, embroidery, discount: cleanDiscount, total, taxable, vat, isVat };
  }, [posCart, discountKes, taxConfig]);

  const cashTenderedNum = Number(cashTendered || 0);
  const cashChangeDue =
    paymentMethod === 'CASH' && cashTendered !== ''
      ? Math.max(0, cashTenderedNum - cartTotals.total)
      : 0;

  const splitCashNum = Math.min(cartTotals.total, Math.max(0, Number(splitCash || 0)));
  const splitMpesaNum = Math.max(0, cartTotals.total - splitCashNum);

  const kraPinClean = customerKraPin.trim().toUpperCase();
  const kraPinValid = !kraPinClean || /^[AP]\d{9}[A-Z]$/.test(kraPinClean);

  const handleTriggerPosStkPush = async () => {
    setErrorMsg(null);
    if (!customerPhone.trim()) {
      setErrorMsg('Enter the customer Safaricom phone number first.');
      return;
    }
    if (cartTotals.total < 1) return;
    setStkPhoneSending(true);
    try {
      const res = await fetch('/api/mpesa/stkpush', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          phone: customerPhone,
          amountKes: paymentMethod === 'SPLIT' ? splitMpesaNum : cartTotals.total,
          orderId: `POS_${Date.now()}`,
          userId: session.staff.email,
          customerName: customerName || 'Walk-In Customer',
          fulfilmentMethod: 'pickup',
          deliveryArea: 'Banana Hill POS Counter',
          itemsSummary: posCart.map((i) => `${i.itemName} (${i.size}) x${i.quantity}`).join(', '),
          accountReference: 'BUC POS',
        }),
      });
      const json = (await res.json()) as {
        CheckoutRequestID?: string;
        error?: string;
      };
      if (!res.ok || !json.CheckoutRequestID) {
        setErrorMsg(json.error || 'Could not send M-Pesa prompt.');
        return;
      }
      setStkPendingCheckoutId(json.CheckoutRequestID);
    } catch {
      setErrorMsg('M-Pesa request failed. Try entering the M-Pesa code instead.');
    } finally {
      setStkPhoneSending(false);
    }
  };

  const handleConfirmPosSandboxStk = async () => {
    if (!stkPendingCheckoutId) return;
    setStkPhoneSending(true);
    try {
      const res = await fetch('/api/mpesa/simulate-confirm', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          checkoutRequestId: stkPendingCheckoutId,
          action: 'confirm',
        }),
      });
      const json = (await res.json()) as {
        transaction?: { mpesaReceiptNumber?: string };
      };
      const code = json.transaction?.mpesaReceiptNumber || '';
      if (paymentMethod === 'SPLIT') setSplitMpesaRef(code);
      else setPaymentRef(code);
      setStkPendingCheckoutId(null);
    } finally {
      setStkPhoneSending(false);
    }
  };

  const handleCompleteWalkInSale = async () => {
    setErrorMsg(null);
    if (posCart.length === 0) {
      setErrorMsg('Tap at least one uniform size first.');
      return;
    }
    if (!kraPinValid) {
      setErrorMsg('Buyer KRA PIN must look like P051234567X or A001234567B.');
      return;
    }
    if (
      paymentMethod === 'CASH' &&
      cashTendered !== '' &&
      cashTenderedNum < cartTotals.total
    ) {
      setErrorMsg('Cash given is less than the total bill.');
      return;
    }

    setSubmittingSale(true);
    try {
      const res = await fetch('/api/pos/sale', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          customerName: customerName.trim() || 'Walk-In Parent',
          customerPhone: customerPhone.trim(),
          customerKraPin: kraPinClean || undefined,
          paymentMethod,
          paymentRef:
            paymentMethod === 'SPLIT'
              ? splitMpesaRef.trim() || undefined
              : paymentRef.trim() || undefined,
          cashTenderedKes:
            paymentMethod === 'CASH' && cashTendered !== '' ? cashTenderedNum : undefined,
          splitDetails:
            paymentMethod === 'SPLIT'
              ? {
                  cashKes: splitCashNum,
                  mpesaKes: splitMpesaNum,
                  mpesaRef: splitMpesaRef.trim() || undefined,
                }
              : undefined,
          discountKes: cartTotals.discount,
          simulateOffline,
          lines: posCart.map((l) => ({
            sku: l.sku,
            schoolId: l.schoolId,
            schoolName: l.schoolName,
            gender: l.gender,
            itemId: l.itemId,
            itemName: l.itemName,
            category: l.category,
            size: l.size,
            quantity: l.quantity,
            unitPriceKes: l.unitPriceKes,
            embroidery: l.embroidery,
          })),
        }),
      });
      const json = (await res.json()) as {
        sale?: FiscalSaleRecord;
        taxConfig?: ShopTaxConfig;
        error?: string;
      };
      if (!res.ok || !json.sale) {
        setErrorMsg(json.error || 'Could not save sale. Please retry.');
        return;
      }

      if (json.taxConfig) setTaxConfig(json.taxConfig);
      await syncFiscalSaleToFirestore(json.sale).catch(() => false);
      await loadInventory();

      setPosCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerKraPin('');
      setDiscountKes(0);
      setPaymentRef('');
      setCashTendered('');
      setSplitCash('');
      setSplitMpesaRef('');

      setReceiptModalSale({
        sale: json.sale,
        autoPrintNow: autoPrint,
      });
    } catch {
      setErrorMsg('Server connection error. Please retry.');
    } finally {
      setSubmittingSale(false);
    }
  };

  const handlePrintOnlineOrder = async (sale: FiscalSaleRecord) => {
    try {
      const res = await fetch(`/api/pos/online-queue/${sale.saleId}/status`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          packingStatus: sale.packingStatus === 'PENDING_PACK' ? 'PACKED' : sale.packingStatus,
          incrementPrint: true,
        }),
      });
      const json = (await res.json()) as { sale?: FiscalSaleRecord };
      const updated = json.sale || sale;
      await loadOnlineQueue();
      setReceiptModalSale({ sale: updated, autoPrintNow: true });
    } catch {
      setReceiptModalSale({ sale, autoPrintNow: true });
    }
  };

  const handleUpdateOnlinePacking = async (
    saleId: string,
    packingStatus: 'PACKED' | 'DISPATCHED'
  ) => {
    await fetch(`/api/pos/online-queue/${saleId}/status`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ packingStatus }),
    });
    await loadOnlineQueue();
  };

  const handleAdjustStock = async (sku: string, delta: number) => {
    setStockBusySku(sku);
    try {
      await fetch('/api/pos/inventory/adjust', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ sku, delta }),
      });
      await loadInventory();
    } finally {
      setStockBusySku(null);
    }
  };

  const handleSetExactStock = async (sku: string) => {
    const parsed = Number(editingQtyInput);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    setStockBusySku(sku);
    try {
      await fetch('/api/pos/inventory/adjust', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ sku, exactQty: Math.round(parsed) }),
      });
      setEditingSku(null);
      setEditingQtyInput('');
      await loadInventory();
    } finally {
      setStockBusySku(null);
    }
  };

  const lowStockCount = useMemo(
    () => inventory.filter((i) => i.stockQty <= i.reorderLevel).length,
    [inventory]
  );

  const filteredInventoryAll = useMemo(() => {
    const q = inventorySearch.trim().toLowerCase();
    return inventory
      .filter((i) => {
        if (inventorySchoolFilter !== 'ALL' && i.schoolId !== inventorySchoolFilter) return false;
        if (lowStockOnly && i.stockQty > i.reorderLevel) return false;
        if (q) {
          return (
            i.sku.toLowerCase().includes(q) ||
            i.barcode.toLowerCase().includes(q) ||
            i.schoolName.toLowerCase().includes(q) ||
            i.itemName.toLowerCase().includes(q) ||
            i.size.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice(0, 100);
  }, [inventory, inventorySearch, inventorySchoolFilter, lowStockOnly]);

  const unprintedOnlineCount = onlineQueue.filter((o) => o.printedCount === 0).length;
  const totalCartQty = posCart.reduce((s, i) => s + i.quantity, 0);

  const activeMobileSection: OwnerSectionKey =
    activeTab === 'queue' ? 'orders' : activeTab === 'inventory' ? 'stock' : 'sell';

  const handleMobileNav = (section: OwnerSectionKey) => {
    if (section === 'sell') {
      setActiveTab('sale');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (section === 'orders') {
      setActiveTab('queue');
      loadOnlineQueue();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (section === 'stock') {
      setActiveTab('inventory');
      loadInventory();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (section === 'sales') {
      onNavigateEtimsAdmin();
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-slate-900">
      {/* Compact Mobile-Friendly Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0B1B42] text-white print:hidden">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:h-auto sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onNavigateHome}
              aria-label="Back to Main Website"
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/15 px-2.5 text-xs font-medium text-slate-200 hover:bg-white/10 sm:min-h-9 sm:min-w-0 sm:px-3"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Main Website</span>
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-base font-semibold sm:text-lg">
                {activeTab === 'queue'
                  ? 'Website Orders'
                  : activeTab === 'inventory'
                    ? 'Shop Stock'
                    : 'Shop Till'}
              </h1>
              <p className="hidden text-[11px] text-slate-300 sm:block">
                Cashier: {session.staff.name} · KRA PIN{' '}
                <span className="font-mono text-amber-300">
                  {taxConfig?.taxpayerPin || 'P051234567X'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs sm:gap-2.5">
            <button
              type="button"
              onClick={() => setSimulateOffline((prev) => !prev)}
              title="Turn Offline Mode on when internet is down"
              className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-semibold transition-colors sm:min-h-9 sm:px-3 ${
                simulateOffline
                  ? 'bg-amber-400 text-[#0B1B42]'
                  : 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              {simulateOffline ? (
                <>
                  <WifiOff className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Internet: Offline (Save Later)</span>
                  <span className="sm:hidden">Offline</span>
                </>
              ) : (
                <>
                  <Wifi className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">Internet: Online</span>
                  <span className="sm:hidden">Online</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setPaperWidth((w) => (w === '80mm' ? '58mm' : '80mm'))}
              className="hidden cursor-pointer rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 font-mono text-[11px] font-semibold hover:bg-white/20 md:inline-flex"
            >
              Paper: {paperWidth}
            </button>

            <button
              type="button"
              onClick={() => setAutoPrint((p) => !p)}
              className={`hidden cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] font-semibold md:inline-flex ${
                autoPrint
                  ? 'bg-white text-[#0B1B42]'
                  : 'border border-white/15 text-slate-300'
              }`}
            >
              Auto Print: {autoPrint ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={onNavigateEtimsAdmin}
              className="hidden cursor-pointer items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-[#0B1B42] hover:bg-amber-300 md:inline-flex"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Daily Sales &amp; KRA</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Lock Shop Till"
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/15 px-2.5 text-slate-300 hover:bg-white/10 hover:text-white sm:min-h-9 sm:min-w-0 sm:px-2.5"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </div>

        {/* Desktop Sub-navigation Tabs (Hidden on Mobile — replaced by OwnerMobileNav) */}
        <div className="hidden border-t border-white/10 bg-[#07122D] px-6 md:block">
          <div className="mx-auto flex max-w-[1440px] gap-2 py-2">
            <button
              type="button"
              onClick={() => setActiveTab('sale')}
              className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'sale'
                  ? 'bg-white text-[#0B1B42]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              1. New Counter Sale
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('queue');
                loadOnlineQueue();
              }}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'queue'
                  ? 'bg-white text-[#0B1B42]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <span>2. Website Orders to Pack ({onlineQueue.length})</span>
              {unprintedOnlineCount > 0 && (
                <span className="rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0B1B42]">
                  {unprintedOnlineCount} NEW
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('inventory');
                loadInventory();
              }}
              className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'inventory'
                  ? 'bg-white text-[#0B1B42]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              3. Check &amp; Update Stock
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] p-3 pb-32 sm:p-6 md:pb-8">
        {activeTab === 'sale' && (
          <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
            {/* LEFT PANE: Scanner, School Selector, Category Tabs & Size Grid */}
            <div className="space-y-4 lg:col-span-7">
              {/* Barcode Scanner Input */}
              <form
                onSubmit={handleBarcodeScan}
                className="flex flex-col gap-2 rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-200 sm:flex-row sm:items-center sm:p-4"
              >
                <div className="relative flex-1">
                  <Barcode className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[#0B1B42]" />
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="Scan barcode or type item code..."
                    className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-3 font-mono text-xs text-slate-900 focus:border-[#0B1B42] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-11 cursor-pointer rounded-xl bg-[#0B1B42] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#162C63] whitespace-nowrap"
                >
                  Find / Add
                </button>
              </form>

              {scanFeedback && (
                <p className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-950">
                  {scanFeedback}
                </p>
              )}

              {/* School & Gender Selector */}
              <div className="rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-200 sm:p-4">
                <div className="grid gap-3 sm:grid-cols-12 sm:items-center">
                  <label className="block text-xs sm:col-span-8">
                    <span className="mb-1 block font-semibold text-slate-700">Pick School</span>
                    <select
                      value={selectedSchoolId}
                      onChange={(e) => setSelectedSchoolId(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#0B1B42] focus:outline-none"
                    >
                      {SCHOOLS.map((s) => (
                        <option key={s.id} value={s.id}>
                          #{String(s.number).padStart(2, '0')} · {s.name} ({s.location})
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="sm:col-span-4">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">
                      Boy or Girl
                    </span>
                    <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
                      {(['Boys', 'Girls'] as StudentGender[]).map((g) => {
                        const disabled =
                          (g === 'Boys' && currentSchool.genderType === 'Girls') ||
                          (g === 'Girls' && currentSchool.genderType === 'Boys');
                        return (
                          <button
                            key={g}
                            type="button"
                            disabled={disabled}
                            onClick={() => setSelectedGender(g)}
                            className={`min-h-10 cursor-pointer rounded-lg py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                              selectedGender === g
                                ? 'bg-[#0B1B42] text-white'
                                : 'text-slate-600 hover:bg-white'
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Category Tabs (Horizontal scroll on mobile, wrap on desktop) */}
                <div className="mt-3.5 flex gap-1.5 overflow-x-auto border-t border-slate-100 pt-3 pb-1 sm:flex-wrap sm:pb-0">
                  {CATEGORY_FILTERS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`min-h-10 shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        selectedCategory === cat
                          ? 'bg-amber-400 text-[#0B1B42]'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {cat === 'Top'
                        ? 'Shirts / Blouses'
                        : cat === 'Knitwear'
                          ? 'Sweaters'
                          : cat === 'Bottom'
                            ? 'Trousers / Skirts'
                            : cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Touch Size Grid with Live Shared Stock */}
              <div className="space-y-3">
                {groupedSchoolItems.length === 0 ? (
                  <div className="rounded-2xl bg-white p-8 text-center text-xs text-slate-500 ring-1 ring-slate-200">
                    No uniform items in this category for {currentSchool.name} ({selectedGender}).
                  </div>
                ) : (
                  groupedSchoolItems.map((group) => (
                    <div
                      key={`${selectedSchoolId}-${selectedGender}-${group.itemId}`}
                      className="rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-200 sm:p-4"
                    >
                      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
                        <div>
                          <h2 className="font-display text-sm font-semibold text-slate-900">
                            {group.itemName}
                          </h2>
                          <p className="text-[11px] text-slate-500">
                            {currentSchool.name} · {selectedGender} · {group.category}
                          </p>
                        </div>
                        <span className="font-mono text-sm font-bold text-[#0B1B42] tabular-nums">
                          {formatKes(group.unitPriceKes)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                        {group.sizes.map((skuRow) => {
                          const lowStock = skuRow.stockQty <= skuRow.reorderLevel;
                          const outOfStock = skuRow.stockQty <= 0;
                          return (
                            <button
                              key={skuRow.sku}
                              type="button"
                              disabled={outOfStock}
                              onClick={() => addSkuToPosCart(skuRow)}
                              className={`flex min-h-14 cursor-pointer flex-col justify-between rounded-xl border p-2.5 text-left transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${
                                lowStock
                                  ? 'border-amber-300 bg-amber-50/50 hover:border-amber-500'
                                  : 'border-slate-200 bg-slate-50/60 hover:border-[#0B1B42] hover:bg-white'
                              }`}
                            >
                              <span className="text-xs font-semibold text-slate-900">
                                {skuRow.size}
                              </span>
                              <div className="mt-1.5 flex items-center justify-between text-[10px]">
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    outOfStock
                                      ? 'text-rose-700'
                                      : lowStock
                                        ? 'text-amber-700'
                                        : 'text-emerald-700'
                                  }`}
                                >
                                  {outOfStock ? 'OUT' : `${skuRow.stockQty} left`}
                                </span>
                                <span className="font-mono text-slate-400">
                                  {skuRow.barcode.slice(-5)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* RIGHT PANE: Live POS Cart, Customer Details & Payment */}
            <div id="pos-checkout-bill" className="lg:col-span-5">
              <div className="sticky top-28 space-y-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="h-4 w-4 text-[#0B1B42]" />
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Customer Bill ({totalCartQty} {totalCartQty === 1 ? 'item' : 'items'})
                    </h2>
                  </div>
                  {posCart.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPosCart([])}
                      className="min-h-9 cursor-pointer px-2 text-xs font-semibold text-rose-700 hover:underline"
                    >
                      Clear Bill
                    </button>
                  )}
                </div>

                {/* POS Line Items */}
                {posCart.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
                    Tap any uniform size to add it to the customer bill.
                  </div>
                ) : (
                  <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                    {posCart.map((line) => (
                      <div
                        key={line.sku}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">
                              {line.itemName} ({line.size})
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {line.schoolName} · {line.gender}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setPosCart((prev) => prev.filter((p) => p.sku !== line.sku))
                            }
                            aria-label="Remove item"
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                            <button
                              type="button"
                              aria-label="Decrease quantity"
                              onClick={() =>
                                setPosCart((prev) =>
                                  prev
                                    .map((p) =>
                                      p.sku === line.sku
                                        ? { ...p, quantity: p.quantity - 1 }
                                        : p
                                    )
                                    .filter((p) => p.quantity > 0)
                                )
                              }
                              className="flex h-10 w-10 cursor-pointer items-center justify-center hover:bg-slate-50 sm:h-8 sm:w-8"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-8 text-center font-mono font-semibold tabular-nums">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label="Increase quantity"
                              onClick={() =>
                                setPosCart((prev) =>
                                  prev.map((p) =>
                                    p.sku === line.sku
                                      ? { ...p, quantity: Math.min(50, p.quantity + 1) }
                                      : p
                                  )
                                )
                              }
                              className="flex h-10 w-10 cursor-pointer items-center justify-center hover:bg-slate-50 sm:h-8 sm:w-8"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={line.embroidery}
                              onChange={() =>
                                setPosCart((prev) =>
                                  prev.map((p) =>
                                    p.sku === line.sku
                                      ? { ...p, embroidery: !p.embroidery }
                                      : p
                                  )
                                )
                              }
                              className="h-4 w-4 accent-[#0B1B42]"
                            />
                            <span>+Name Tag / Badge (KES 150)</span>
                          </label>

                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatKes(
                              (line.unitPriceKes + (line.embroidery ? 150 : 0)) * line.quantity
                            )}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Customer & Discount */}
                <div className="grid gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2">
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-slate-600">
                      Customer Name (optional)
                    </span>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Walk-In Parent"
                      className="min-h-11 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0B1B42] focus:outline-none sm:min-h-9"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-slate-600">
                      Phone Number (optional)
                    </span>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="07XX XXX XXX"
                      className="min-h-11 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-[#0B1B42] focus:outline-none sm:min-h-9"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-slate-600">
                      Buyer KRA PIN (optional)
                    </span>
                    <input
                      type="text"
                      value={customerKraPin}
                      onChange={(e) => setCustomerKraPin(e.target.value.toUpperCase())}
                      placeholder="e.g. P051234567X"
                      className={`min-h-11 w-full rounded-lg border px-3 py-2 font-mono text-xs uppercase focus:outline-none sm:min-h-9 ${
                        kraPinValid
                          ? 'border-slate-200 focus:border-[#0B1B42]'
                          : 'border-rose-400 bg-rose-50'
                      }`}
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-slate-600">
                      Discount (KES)
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={discountKes || ''}
                      onChange={(e) => setDiscountKes(Math.max(0, Number(e.target.value || 0)))}
                      placeholder="0"
                      className="min-h-11 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-[#0B1B42] focus:outline-none sm:min-h-9"
                    />
                  </label>
                </div>

                {/* Payment Mode Selector */}
                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  <span className="block text-xs font-semibold text-slate-800">
                    How is the Customer Paying?
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'CASH', label: 'Cash', icon: Banknote },
                        { id: 'MPESA', label: 'M-Pesa', icon: Smartphone },
                        { id: 'CARD', label: 'Card', icon: CreditCard },
                        { id: 'SPLIT', label: 'Split', icon: Split },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPaymentMethod(m.id)}
                          className={`flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border py-2 text-[11px] font-semibold transition-colors ${
                            paymentMethod === m.id
                              ? 'border-[#0B1B42] bg-[#0B1B42] text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {paymentMethod === 'CASH' && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-700">Cash Given (KES):</span>
                        <input
                          type="number"
                          min={0}
                          value={cashTendered}
                          onChange={(e) => setCashTendered(e.target.value)}
                          placeholder={String(cartTotals.total)}
                          className="min-h-11 w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right font-mono font-semibold sm:min-h-9"
                        />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {[cartTotals.total, 1000, 2000, 5000, 10000].map((amt, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setCashTendered(String(amt))}
                            className="min-h-9 cursor-pointer rounded border border-slate-200 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold hover:border-[#0B1B42]"
                          >
                            {i === 0 ? 'Exact' : formatKes(amt)}
                          </button>
                        ))}
                      </div>
                      {cashTendered !== '' && (
                        <p className="mt-2 flex justify-between font-mono font-bold text-emerald-700 tabular-nums">
                          <span>Change to Return:</span>
                          <span>{formatKes(cashChangeDue)}</span>
                        </p>
                      )}
                    </div>
                  )}

                  {(paymentMethod === 'MPESA' || paymentMethod === 'CARD') && (
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                      <input
                        type="text"
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value.toUpperCase())}
                        placeholder={
                          paymentMethod === 'MPESA'
                            ? 'M-Pesa Code (Paybill 222111 · Acc 446699)'
                            : 'Card PDQ Auth Code'
                        }
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase sm:min-h-9"
                      />
                      {paymentMethod === 'MPESA' && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={stkPhoneSending || cartTotals.total < 1}
                            onClick={handleTriggerPosStkPush}
                            className="min-h-11 cursor-pointer rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {stkPhoneSending ? 'Sending...' : 'Send M-Pesa Prompt to Customer'}
                          </button>
                          {stkPendingCheckoutId && (
                            <button
                              type="button"
                              onClick={handleConfirmPosSandboxStk}
                              className="min-h-11 cursor-pointer rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-[#0B1B42]"
                            >
                              Confirm Test Payment
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {paymentMethod === 'SPLIT' && (
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-medium text-slate-600">
                            Cash Part (KES)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={cartTotals.total}
                            value={splitCash}
                            onChange={(e) => setSplitCash(e.target.value)}
                            placeholder="0"
                            className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono sm:min-h-9"
                          />
                        </label>
                        <div className="block">
                          <span className="mb-1 block text-[11px] font-medium text-slate-600">
                            M-Pesa Balance
                          </span>
                          <div className="flex min-h-11 items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono font-semibold text-[#0B1B42] sm:min-h-9">
                            {formatKes(splitMpesaNum)}
                          </div>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={splitMpesaRef}
                        onChange={(e) => setSplitMpesaRef(e.target.value.toUpperCase())}
                        placeholder="M-Pesa Code for balance (optional)"
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase sm:min-h-9"
                      />
                    </div>
                  )}
                </div>

                {/* Receipt Paper Settings on Mobile (Compact) */}
                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600 md:hidden">
                  <button
                    type="button"
                    onClick={() => setPaperWidth((w) => (w === '80mm' ? '58mm' : '80mm'))}
                    className="min-h-9 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono font-semibold"
                  >
                    Receipt Size: {paperWidth}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoPrint((p) => !p)}
                    className="min-h-9 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-semibold"
                  >
                    Auto Print: {autoPrint ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* Summary & Complete Button */}
                <div className="space-y-1.5 border-t border-slate-200 pt-3 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">
                      {formatKes(cartTotals.subtotal)}
                    </span>
                  </div>
                  {cartTotals.embroidery > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Name Tag / Badge</span>
                      <span className="font-mono tabular-nums">
                        {formatKes(cartTotals.embroidery)}
                      </span>
                    </div>
                  )}
                  {cartTotals.discount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount</span>
                      <span className="font-mono tabular-nums">
                        -{formatKes(cartTotals.discount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-500">
                    <span>{cartTotals.isVat ? 'Incl. 16% VAT' : 'No VAT (Exempt)'}</span>
                    <span className="font-mono tabular-nums">
                      KES {cartTotals.vat.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-950">
                    <span>Total Payable</span>
                    <span className="font-mono text-[#0B1B42] tabular-nums">
                      {formatKes(cartTotals.total)}
                    </span>
                  </div>
                </div>

                {errorMsg && (
                  <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="button"
                  disabled={submittingSale || posCart.length === 0}
                  onClick={handleCompleteWalkInSale}
                  className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-bold text-[#0B1B42] shadow-xs transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" />
                  <span>
                    {submittingSale
                      ? 'Saving & Printing...'
                      : simulateOffline
                        ? 'Save Offline & Print Receipt'
                        : 'Finish Sale & Print Receipt'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Floating Bill Jump Button on Sale Screen */}
        {activeTab === 'sale' && posCart.length > 0 && (
          <div className="fixed inset-x-3 bottom-[4.5rem] z-30 lg:hidden print:hidden">
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById('pos-checkout-bill')
                  ?.scrollIntoView({ behavior: 'smooth' })
              }
              className="flex min-h-12 w-full cursor-pointer items-center justify-between rounded-xl bg-[#0B1B42] px-4 text-xs font-bold text-white shadow-xl ring-1 ring-amber-400/50"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-amber-400" />
                <span>
                  See Bill &amp; Pay ({totalCartQty} {totalCartQty === 1 ? 'item' : 'items'})
                </span>
              </span>
              <span className="flex items-center gap-1.5 font-mono text-amber-300 tabular-nums">
                {formatKes(cartTotals.total)}
                <ArrowDown className="h-3.5 w-3.5" />
              </span>
            </button>
          </div>
        )}

        {/* TAB 2: Website Orders Ready to Pack */}
        {activeTab === 'queue' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Website Orders Ready to Pack
                </h2>
                <p className="text-xs text-slate-600">
                  Paid orders from parents on the website show up here so you can pack them and
                  print receipts.
                </p>
              </div>
              <button
                type="button"
                onClick={loadOnlineQueue}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh List</span>
              </button>
            </div>

            {onlineQueue.length === 0 ? (
              <div className="rounded-2xl bg-white p-10 text-center shadow-xs ring-1 ring-slate-200">
                <Package className="mx-auto mb-3 h-8 w-8 text-slate-400" />
                <p className="font-display text-base font-semibold text-slate-900">
                  No new website orders yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  When a parent pays online with M-Pesa or Card, their order appears right here.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {onlineQueue.map((order) => (
                  <div
                    key={order.saleId}
                    className="flex flex-col justify-between rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                        <div>
                          <p className="font-mono text-sm font-bold text-[#0B1B42]">
                            {order.receiptNumber}
                          </p>
                          <p className="text-xs font-semibold text-slate-900">
                            {order.customerName} ·{' '}
                            <span className="font-mono text-slate-600">{order.customerPhone}</span>
                          </p>
                        </div>
                        <span
                          className={`text-xs font-bold ${
                            order.packingStatus === 'DISPATCHED'
                              ? 'text-emerald-700'
                              : order.packingStatus === 'PACKED'
                                ? 'text-[#1E3A8A]'
                                : 'text-amber-700'
                          }`}
                        >
                          {order.packingStatus === 'DISPATCHED'
                            ? 'Sent Out'
                            : order.packingStatus === 'PACKED'
                              ? 'Packed'
                              : 'Needs Packing'}
                        </span>
                      </div>

                      <div className="mt-3 space-y-1.5 text-xs text-slate-700">
                        <p>
                          <strong className="text-slate-900">Pickup / Delivery:</strong>{' '}
                          {order.fulfilmentMethod === 'boda' ? 'Boda Delivery' : 'Shop Pickup'} (
                          {order.deliveryArea || 'Banana Hill'})
                        </p>
                        <p>
                          <strong className="text-slate-900">Uniforms:</strong> {order.itemsSummary}
                        </p>
                        <p className="font-mono tabular-nums">
                          <strong className="font-sans text-slate-900">Paid:</strong>{' '}
                          {formatKes(order.totalAmountKes)} ({order.paymentMethod} ·{' '}
                          {order.paymentRef})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          KRA Receipt: {order.etimsStatus === 'SYNCED' ? 'Sent' : 'Waiting'} ·
                          Printed {order.printedCount}x
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => handlePrintOnlineOrder(order)}
                        className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#0B1B42] px-4 py-2 text-xs font-bold text-white hover:bg-[#162C63] whitespace-nowrap"
                      >
                        <Printer className="h-4 w-4 text-amber-400" />
                        <span>Print Order Receipt</span>
                      </button>
                      {order.packingStatus !== 'DISPATCHED' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateOnlinePacking(
                              order.saleId,
                              order.packingStatus === 'PACKED' ? 'DISPATCHED' : 'PACKED'
                            )
                          }
                          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                          <span>
                            {order.packingStatus === 'PACKED' ? 'Mark Sent Out' : 'Mark Packed'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Shared Stock Manager (Mobile Cards + Desktop Table + Set Count) */}
        {activeTab === 'inventory' && (
          <div className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Shop Stock Count
                </h2>
                <p className="text-xs text-slate-600">
                  Every sale at the counter or on the website updates stock here. Tap{' '}
                  <strong>Set Count</strong> to type the exact number on your shelf.
                </p>
              </div>
              <p className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                {inventory.length} items ·{' '}
                <span className={lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                  {lowStockCount} low on stock
                </span>
              </p>
            </div>

            {/* Stock Filters (School, Low Stock Only, Search) */}
            <div className="grid gap-2.5 rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-200 sm:grid-cols-12 sm:p-4">
              <div className="relative sm:col-span-5">
                <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={inventorySearch}
                  onChange={(e) => setInventorySearch(e.target.value)}
                  placeholder="Search item, size, or barcode..."
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-xs focus:border-[#0B1B42] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <select
                  value={inventorySchoolFilter}
                  onChange={(e) => setInventorySchoolFilter(e.target.value)}
                  aria-label="Filter stock by school"
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#0B1B42] focus:outline-none"
                >
                  <option value="ALL">All 30 Schools</option>
                  {SCHOOLS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <button
                  type="button"
                  onClick={() => setLowStockOnly((prev) => !prev)}
                  className={`inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                    lowStockOnly
                      ? 'border-amber-400 bg-amber-400 text-[#0B1B42]'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>Low Stock Only ({lowStockCount})</span>
                </button>
              </div>
            </div>

            {filteredInventoryAll.length === 0 ? (
              <div className="rounded-2xl bg-white p-10 text-center text-xs text-slate-500 ring-1 ring-slate-200">
                No stock items match your filter.
              </div>
            ) : (
              <>
                {/* Mobile Stock Cards */}
                <div className="space-y-3 md:hidden">
                  {filteredInventoryAll.map((item) => {
                    const isLow = item.stockQty <= item.reorderLevel;
                    const isOut = item.stockQty <= 0;
                    const isEditing = editingSku === item.sku;
                    const busy = stockBusySku === item.sku;

                    return (
                      <div
                        key={item.sku}
                        className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#1E3A8A]">
                              {item.schoolName} · {item.gender}
                            </p>
                            <h3 className="mt-0.5 font-display text-sm font-semibold text-slate-900">
                              {item.itemName} — {item.size}
                            </h3>
                            <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                              {formatKes(item.unitPriceKes)} · Code {item.barcode.slice(-6)}
                            </p>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="block text-[10px] font-medium text-slate-500">
                              In Stock
                            </span>
                            <span
                              className={`font-mono text-xl font-bold tabular-nums ${
                                isOut
                                  ? 'text-rose-700'
                                  : isLow
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {item.stockQty}
                            </span>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3">
                            <input
                              type="number"
                              min={0}
                              max={9999}
                              value={editingQtyInput}
                              onChange={(e) => setEditingQtyInput(e.target.value)}
                              aria-label="Exact stock count"
                              className="min-h-11 w-24 rounded-lg border border-slate-300 px-3 font-mono text-sm font-bold text-slate-900 focus:border-[#0B1B42] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSetExactStock(item.sku)}
                              className="min-h-11 flex-1 cursor-pointer rounded-lg bg-[#0B1B42] px-3 text-xs font-bold text-white"
                            >
                              Save Count
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSku(null)}
                              className="min-h-11 cursor-pointer rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-100 pt-3">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAdjustStock(item.sku, -1)}
                              className="min-h-11 cursor-pointer rounded-xl border border-slate-200 font-mono text-xs font-bold text-slate-800 hover:bg-slate-50"
                            >
                              -1
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAdjustStock(item.sku, 1)}
                              className="min-h-11 cursor-pointer rounded-xl border border-slate-200 font-mono text-xs font-bold text-slate-800 hover:bg-slate-50"
                            >
                              +1
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAdjustStock(item.sku, 5)}
                              className="min-h-11 cursor-pointer rounded-xl bg-[#0B1B42] font-mono text-xs font-bold text-white hover:bg-[#162C63]"
                            >
                              +5
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSku(item.sku);
                                setEditingQtyInput(String(item.stockQty));
                              }}
                              className="min-h-11 cursor-pointer rounded-xl bg-amber-400 text-xs font-bold text-[#0B1B42] hover:bg-amber-300"
                            >
                              Set
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table View */}
                <div className="hidden overflow-x-auto rounded-2xl bg-white shadow-xs ring-1 ring-slate-200 md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">School &amp; Uniform</th>
                        <th className="px-4 py-3 font-semibold">Size</th>
                        <th className="px-4 py-3 font-semibold">Price</th>
                        <th className="px-4 py-3 font-semibold">In Stock</th>
                        <th className="px-4 py-3 font-semibold">Item Code</th>
                        <th className="px-4 py-3 font-semibold text-right">Update Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredInventoryAll.map((item) => {
                        const isEditing = editingSku === item.sku;
                        const busy = stockBusySku === item.sku;
                        return (
                          <tr key={item.sku} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5">
                              <span className="block font-semibold text-slate-900">
                                {item.schoolName} ({item.gender})
                              </span>
                              <span className="text-slate-600">{item.itemName}</span>
                            </td>
                            <td className="px-4 py-2.5 font-medium text-slate-800">{item.size}</td>
                            <td className="px-4 py-2.5 font-mono font-semibold tabular-nums">
                              {formatKes(item.unitPriceKes)}
                            </td>
                            <td className="px-4 py-2.5 font-mono font-bold tabular-nums">
                              <span
                                className={
                                  item.stockQty <= 0
                                    ? 'text-rose-700'
                                    : item.stockQty <= item.reorderLevel
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                }
                              >
                                {item.stockQty}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                              {item.barcode}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {isEditing ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    max={9999}
                                    value={editingQtyInput}
                                    onChange={(e) => setEditingQtyInput(e.target.value)}
                                    className="w-16 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleSetExactStock(item.sku)}
                                    className="cursor-pointer rounded bg-[#0B1B42] px-2.5 py-1 text-[11px] font-bold text-white"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingSku(null)}
                                    className="cursor-pointer rounded border border-slate-200 px-2 py-1 text-[11px]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleAdjustStock(item.sku, -1)}
                                    className="cursor-pointer rounded border border-slate-200 px-2.5 py-1 font-mono text-[11px] hover:bg-slate-100"
                                  >
                                    -1
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleAdjustStock(item.sku, 5)}
                                    className="cursor-pointer rounded bg-[#0B1B42] px-2.5 py-1 font-mono text-[11px] text-white hover:bg-[#162C63]"
                                  >
                                    +5
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSku(item.sku);
                                      setEditingQtyInput(String(item.stockQty));
                                    }}
                                    className="cursor-pointer rounded bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-[#0B1B42] hover:bg-amber-300"
                                  >
                                    Set Count
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      <OwnerMobileNav
        active={activeMobileSection}
        unprintedOrdersCount={unprintedOnlineCount}
        onSelect={handleMobileNav}
      />

      {receiptModalSale && taxConfig && (
        <ThermalReceipt
          modal
          sale={receiptModalSale.sale}
          taxConfig={taxConfig}
          paperWidth={paperWidth}
          onWidthChange={setPaperWidth}
          autoPrint={receiptModalSale.autoPrintNow}
          onClose={() => setReceiptModalSale(null)}
        />
      )}
    </div>
  );
}
