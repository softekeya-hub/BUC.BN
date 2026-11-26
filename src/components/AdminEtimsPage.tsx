import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Code2,
  Download,
  KeyRound,
  LogOut,
  Printer,
  RefreshCw,
  Search,
  Send,
  Store,
  X,
} from 'lucide-react';
import { formatKes } from '../data/schools';
import { syncFiscalSaleToFirestore } from '../lib/firebase';
import type {
  DailyZReportRow,
  FiscalSaleRecord,
  ShopTaxConfig,
  TaxObligationMode,
} from '../types/uniform';
import { OwnerMobileNav, type OwnerSectionKey } from './OwnerMobileNav';
import type { StaffSession } from './StaffAuthGate';
import { ThermalReceipt } from './ThermalReceipt';

interface AdminEtimsPageProps {
  session: StaffSession;
  onLogout: () => void;
  onNavigateHome: () => void;
  onNavigatePos: (tab?: 'sale' | 'queue' | 'inventory') => void;
}

export function AdminEtimsPage({
  session,
  onLogout,
  onNavigateHome,
  onNavigatePos,
}: AdminEtimsPageProps) {
  const [sales, setSales] = useState<FiscalSaleRecord[]>([]);
  const [zReport, setZReport] = useState<DailyZReportRow[]>([]);
  const [taxConfig, setTaxConfig] = useState<ShopTaxConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingBatch, setSyncingBatch] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<'ALL' | 'POS_WALKIN' | 'ONLINE'>('ALL');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'SYNCED' | 'PENDING_ETIMS_SYNC' | 'FAILED'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<FiscalSaleRecord | null>(null);
  const [selectedPayloadSale, setSelectedPayloadSale] = useState<FiscalSaleRecord | null>(null);

  // Owner self-service Cashier PIN & Guide state
  const [guideOpen, setGuideOpen] = useState(false);
  const [pinLockedByEnv, setPinLockedByEnv] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [pinMessage, setPinMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
    }),
    [session.token]
  );

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [salesRes, zRes, authStatusRes] = await Promise.all([
        fetch('/api/etims/sales', { headers: authHeaders }),
        fetch('/api/etims/z-report', { headers: authHeaders }),
        fetch('/api/pos/auth/status'),
      ]);
      if (salesRes.status === 401 || zRes.status === 401) {
        onLogout();
        return;
      }
      if (salesRes.ok) {
        const sj = (await salesRes.json()) as {
          sales: FiscalSaleRecord[];
          taxConfig: ShopTaxConfig;
        };
        setSales(sj.sales || []);
        setTaxConfig(sj.taxConfig);
      }
      if (zRes.ok) {
        const zj = (await zRes.json()) as { zReport: DailyZReportRow[] };
        setZReport(zj.zReport || []);
      }
      if (authStatusRes.ok) {
        const st = (await authStatusRes.json()) as { hasEnvPasscode?: boolean };
        setPinLockedByEnv(Boolean(st.hasEnvPasscode));
      }
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onLogout]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleBatchSync = async () => {
    setSyncingBatch(true);
    setBannerMsg(null);
    try {
      const res = await fetch('/api/etims/sync-pending', {
        method: 'POST',
        headers: authHeaders,
      });
      const json = (await res.json()) as {
        attempted?: number;
        synced?: number;
        failed?: number;
      };
      setBannerMsg(
        `Sent ${json.synced ?? 0} of ${json.attempted ?? 0} waiting receipts to KRA.`
      );
      await loadDashboard();
    } finally {
      setSyncingBatch(false);
    }
  };

  const handleRetrySingle = async (saleId: string) => {
    setRetryingId(saleId);
    try {
      const res = await fetch('/api/etims/transmit', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ saleId }),
      });
      const json = (await res.json()) as { sale?: FiscalSaleRecord };
      if (json.sale) {
        await syncFiscalSaleToFirestore(json.sale).catch(() => false);
      }
      await loadDashboard();
    } finally {
      setRetryingId(null);
    }
  };

  const handleTaxObligationChange = async (mode: TaxObligationMode) => {
    const res = await fetch('/api/etims/tax-config', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ taxObligation: mode }),
    });
    if (res.ok) {
      const json = (await res.json()) as { taxConfig: ShopTaxConfig };
      setTaxConfig(json.taxConfig);
      setBannerMsg(
        `Saved: New receipts now use ${
          mode === 'VAT_16' ? '16% VAT (Standard)' : 'No VAT (Exempt)'
        }.`
      );
    }
  };

  const handleDownloadCsv = async () => {
    const res = await fetch('/api/etims/export.csv', { headers: authHeaders });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `banana-uniform-centre-sales-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleUpdatePin = async (e: FormEvent) => {
    e.preventDefault();
    setPinMessage(null);
    if (newPin.trim().length < 4) {
      setPinMessage({ ok: false, text: 'Enter at least 4 letters or numbers for the new PIN.' });
      return;
    }
    if (newPin !== confirmPin) {
      setPinMessage({ ok: false, text: 'The two PINs do not match.' });
      return;
    }
    setSavingPin(true);
    try {
      const res = await fetch('/api/pos/auth/change-passcode', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ newPasscode: newPin.trim() }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; message?: string };
      if (!res.ok) {
        setPinMessage({ ok: false, text: json.error || 'Could not update Shop PIN.' });
        return;
      }
      setNewPin('');
      setConfirmPin('');
      setPinMessage({
        ok: true,
        text: 'New Cashier Shop PIN saved! Your staff can use it right away to open the till.',
      });
    } catch {
      setPinMessage({ ok: false, text: 'Network error saving PIN. Please retry.' });
    } finally {
      setSavingPin(false);
    }
  };

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sales.filter((s) => {
      if (channelFilter !== 'ALL' && s.source !== channelFilter) return false;
      if (statusFilter !== 'ALL' && s.etimsStatus !== statusFilter) return false;
      if (q) {
        return (
          s.receiptNumber.toLowerCase().includes(q) ||
          s.customerName.toLowerCase().includes(q) ||
          (s.customerEmail || '').toLowerCase().includes(q) ||
          (s.customerKraPin || '').toLowerCase().includes(q) ||
          (s.kraControlUnitInvoiceNumber || '').toLowerCase().includes(q) ||
          s.paymentRef.toLowerCase().includes(q) ||
          s.itemsSummary.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sales, channelFilter, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    let gross = 0;
    let cashTotal = 0;
    let mpesaTotal = 0;
    let vat = 0;
    let synced = 0;
    let pendingOrFailed = 0;
    let unprintedOnline = 0;
    for (const s of sales) {
      gross += s.totalAmountKes;
      vat += s.vatAmountKes;
      if (s.paymentMethod === 'CASH') cashTotal += s.totalAmountKes;
      else if (s.paymentMethod === 'MPESA') mpesaTotal += s.totalAmountKes;
      else if (s.paymentMethod === 'SPLIT' && s.splitDetails) {
        cashTotal += s.splitDetails.cashKes;
        mpesaTotal += s.splitDetails.mpesaKes;
      }
      if (s.etimsStatus === 'SYNCED') synced += 1;
      else pendingOrFailed += 1;
      if (s.source === 'ONLINE' && s.printedCount === 0) unprintedOnline += 1;
    }
    return { gross, cashTotal, mpesaTotal, vat, synced, pendingOrFailed, unprintedOnline };
  }, [sales]);

  const handleMobileNav = (section: OwnerSectionKey) => {
    if (section === 'sell') onNavigatePos('sale');
    else if (section === 'orders') onNavigatePos('queue');
    else if (section === 'stock') onNavigatePos('inventory');
  };

  const isLiveKra = taxConfig?.etimsMode === 'live_oscu';

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-slate-900">
      {/* Compact Mobile-Friendly Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0B1B42] text-white print:hidden">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:h-auto sm:px-6 sm:py-3.5">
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
                Sales &amp; KRA eTIMS
              </h1>
              <p className="hidden text-[11px] text-slate-300 sm:block">
                {taxConfig?.shopName || 'BANANA UNIFORM CENTRE'} · KRA PIN{' '}
                <span className="font-mono text-amber-300">
                  {taxConfig?.taxpayerPin || 'P051234567X'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs sm:gap-2.5">
            <button
              type="button"
              onClick={() => onNavigatePos('sale')}
              className="hidden cursor-pointer items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 font-bold text-[#0B1B42] hover:bg-amber-300 md:inline-flex"
            >
              <Store className="h-3.5 w-3.5" />
              <span>Open Shop Till</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              aria-label="Download Excel Report"
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 text-white hover:bg-white/20 sm:min-h-9 sm:min-w-0 sm:px-3.5 sm:py-2"
            >
              <Download className="h-4 w-4 text-amber-300" />
              <span className="hidden sm:inline font-semibold">Excel (CSV)</span>
            </button>
            <button
              type="button"
              onClick={loadDashboard}
              aria-label="Refresh sales"
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-white/15 hover:bg-white/10 sm:min-h-9 sm:min-w-9"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/15 px-2.5 text-slate-300 hover:bg-white/10 hover:text-white sm:min-h-9 sm:min-w-0 sm:px-3 sm:py-2"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-5 p-3 pb-24 sm:space-y-6 sm:p-6 md:pb-8">
        {bannerMsg && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-950">
            <span>{bannerMsg}</span>
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              className="min-h-9 shrink-0 cursor-pointer px-2 font-semibold underline"
            >
              OK
            </button>
          </div>
        )}

        {/* Waiting KRA Receipts Alert (Big 1-Tap Fix) */}
        {kpis.pendingOrFailed > 0 && (
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:px-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <p className="font-display text-sm font-semibold text-amber-950">
                  {kpis.pendingOrFailed}{' '}
                  {kpis.pendingOrFailed === 1 ? 'receipt is' : 'receipts are'} waiting to be sent
                  to KRA
                </p>
                <p className="mt-0.5 text-xs text-amber-900">
                  When the shop is back online, tap the button below to send them to KRA together.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={syncingBatch}
              onClick={handleBatchSync}
              className="inline-flex min-h-11 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B1B42] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#162C63] disabled:opacity-50 sm:w-auto"
            >
              <Send className="h-4 w-4 text-amber-400" />
              <span>{syncingBatch ? 'Sending...' : 'Send All to KRA Now'}</span>
            </button>
          </div>
        )}

        {/* 4 Clean KPI Cards (2x2 on Phone, 4-col on Desktop) */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
            <p className="text-xs text-slate-500">Total Money Received</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#0B1B42] tabular-nums sm:text-xl">
              {formatKes(kpis.gross)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">{sales.length} total sales</p>
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
            <p className="text-xs text-slate-500">Cash vs M-Pesa</p>
            <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums sm:text-base">
              Cash {formatKes(kpis.cashTotal)}
            </p>
            <p className="mt-0.5 font-mono text-xs font-semibold text-emerald-700 tabular-nums">
              M-Pesa {formatKes(kpis.mpesaTotal)}
            </p>
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
            <p className="text-xs text-slate-500">VAT Tax Recorded</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums sm:text-xl">
              KES {kpis.vat.toLocaleString('en-KE', { minimumFractionDigits: 0 })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {taxConfig?.taxObligation === 'NON_VAT' ? 'No VAT mode' : '16% VAT included'}
            </p>
          </div>

          <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
            <p className="text-xs text-slate-500">KRA eTIMS Receipts</p>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums sm:text-xl">
              {kpis.synced} Sent
            </p>
            <p className="mt-1 text-[11px] text-amber-700">
              {kpis.pendingOrFailed} Waiting to send
            </p>
          </div>
        </div>

        {/* Simple KRA eTIMS & VAT Control Strip */}
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
          <div className="grid gap-4 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-6">
              <h2 className="font-display text-base font-semibold text-slate-900">
                KRA eTIMS Status:{' '}
                <span className={isLiveKra ? 'text-emerald-700' : 'text-[#1E3A8A]'}>
                  {isLiveKra ? 'Live KRA Connected' : 'Practice / Test Mode (Safe)'}
                </span>
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Every sale at the counter or on the website creates a KRA eTIMS receipt
                automatically. If shop internet goes off, receipts wait safely here until you tap{' '}
                <strong>Send All to KRA Now</strong>.
              </p>
            </div>

            <div className="lg:col-span-4">
              <p className="mb-1.5 text-xs font-semibold text-slate-700">
                Shop Tax Setting (for new receipts)
              </p>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => handleTaxObligationChange('VAT_16')}
                  className={`min-h-11 cursor-pointer rounded-lg px-2 text-xs font-bold transition-colors ${
                    taxConfig?.taxObligation !== 'NON_VAT'
                      ? 'bg-[#0B1B42] text-white'
                      : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  16% VAT
                </button>
                <button
                  type="button"
                  onClick={() => handleTaxObligationChange('NON_VAT')}
                  className={`min-h-11 cursor-pointer rounded-lg px-2 text-xs font-bold transition-colors ${
                    taxConfig?.taxObligation === 'NON_VAT'
                      ? 'bg-[#0B1B42] text-white'
                      : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  No VAT
                </button>
              </div>
            </div>

            <div className="lg:col-span-2">
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-[#0B1B42] hover:bg-slate-50"
              >
                <Download className="h-4 w-4 text-amber-600" />
                <span>Excel Report</span>
              </button>
            </div>
          </div>
        </section>

        {/* Daily Cash vs M-Pesa Summary (Mobile Cards + Desktop Table) */}
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
          <div className="mb-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Daily Money Summary (Cash vs M-Pesa)
            </h2>
            <p className="text-xs text-slate-500">
              Totals combined from both the shop counter and website orders.
            </p>
          </div>

          {zReport.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No sales yet. Once you sell at the counter or online, daily totals appear here.
            </p>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="space-y-3 md:hidden">
                {zReport.map((row) => (
                  <div
                    key={row.date}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                      <div>
                        <p className="font-mono font-bold text-slate-900">{row.date}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.totalSalesCount} sales · {row.walkInCount} Shop · {row.onlineCount}{' '}
                          Website
                        </p>
                      </div>
                      <p className="font-mono text-base font-bold text-[#0B1B42] tabular-nums">
                        {formatKes(row.grossTotalKes)}
                      </p>
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono tabular-nums">
                      <div>
                        <span className="block font-sans text-[10px] text-slate-500">Cash</span>
                        <span className="font-semibold text-slate-900">
                          {formatKes(row.cashTotalKes)}
                        </span>
                      </div>
                      <div>
                        <span className="block font-sans text-[10px] text-slate-500">M-Pesa</span>
                        <span className="font-semibold text-emerald-700">
                          {formatKes(row.mpesaTotalKes)}
                        </span>
                      </div>
                      <div>
                        <span className="block font-sans text-[10px] text-slate-500">VAT</span>
                        <span className="font-semibold text-slate-700">
                          KES {row.vatTotalKes.toFixed(0)}
                        </span>
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-600">
                      KRA: <span className="font-semibold text-emerald-700">{row.syncedCount} Sent</span>
                      {row.pendingCount + row.failedCount > 0 && (
                        <span className="ml-1.5 font-semibold text-amber-700">
                          · {row.pendingCount + row.failedCount} Waiting
                        </span>
                      )}
                    </p>
                  </div>
                ))}
              </div>

              {/* Desktop Table View */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Date</th>
                      <th className="px-3.5 py-2.5 font-semibold">Number of Sales</th>
                      <th className="px-3.5 py-2.5 font-semibold">Cash</th>
                      <th className="px-3.5 py-2.5 font-semibold">M-Pesa</th>
                      <th className="px-3.5 py-2.5 font-semibold">Card</th>
                      <th className="px-3.5 py-2.5 font-semibold">VAT Tax</th>
                      <th className="px-3.5 py-2.5 font-semibold">Total</th>
                      <th className="px-3.5 py-2.5 font-semibold">KRA Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {zReport.map((row) => (
                      <tr key={row.date} className="hover:bg-slate-50">
                        <td className="px-3.5 py-3 font-semibold text-slate-900">{row.date}</td>
                        <td className="px-3.5 py-3 font-sans text-slate-700">
                          {row.totalSalesCount} ({row.walkInCount} Shop · {row.onlineCount} Website)
                        </td>
                        <td className="px-3.5 py-3">{formatKes(row.cashTotalKes)}</td>
                        <td className="px-3.5 py-3 text-emerald-700">
                          {formatKes(row.mpesaTotalKes)}
                        </td>
                        <td className="px-3.5 py-3">{formatKes(row.cardTotalKes)}</td>
                        <td className="px-3.5 py-3">KES {row.vatTotalKes.toFixed(2)}</td>
                        <td className="px-3.5 py-3 font-bold text-[#0B1B42]">
                          {formatKes(row.grossTotalKes)}
                        </td>
                        <td className="px-3.5 py-3 font-sans">
                          <span className="text-emerald-700">{row.syncedCount} Sent</span>
                          {row.pendingCount + row.failedCount > 0 && (
                            <span className="ml-1.5 text-amber-700">
                              · {row.pendingCount + row.failedCount} Waiting
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* All Receipts (Mobile Cards + Desktop Table) */}
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              All Receipts (Shop Till + Website)
            </h2>

            <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400 sm:top-2.5 sm:h-3.5 sm:w-3.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, phone, or receipt..."
                  className="min-h-11 w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs focus:border-[#0B1B42] focus:outline-none sm:min-h-9 sm:w-60 sm:pl-8"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex">
                <select
                  value={channelFilter}
                  onChange={(e) =>
                    setChannelFilter(e.target.value as 'ALL' | 'POS_WALKIN' | 'ONLINE')
                  }
                  className="min-h-11 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium sm:min-h-9"
                >
                  <option value="ALL">All Sales</option>
                  <option value="POS_WALKIN">Shop Till</option>
                  <option value="ONLINE">Website</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(
                      e.target.value as 'ALL' | 'SYNCED' | 'PENDING_ETIMS_SYNC' | 'FAILED'
                    )
                  }
                  className="min-h-11 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium sm:min-h-9"
                >
                  <option value="ALL">All KRA</option>
                  <option value="SYNCED">Sent to KRA</option>
                  <option value="PENDING_ETIMS_SYNC">Waiting</option>
                  <option value="FAILED">Failed</option>
                </select>
              </div>
            </div>
          </div>

          {filteredSales.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No receipts match your search.
            </p>
          ) : (
            <>
              {/* Mobile Receipt Cards */}
              <div className="space-y-3 md:hidden">
                {filteredSales.map((s) => (
                  <div
                    key={s.saleId}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-[#0B1B42]">{s.receiptNumber}</p>
                        <p className="text-[11px] text-slate-500">
                          {s.source === 'POS_WALKIN' ? 'Shop Till' : 'Website'} ·{' '}
                          {new Date(s.createdAt).toLocaleString('en-KE')}
                        </p>
                      </div>
                      <p className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                        {formatKes(s.totalAmountKes)}
                      </p>
                    </div>

                    <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2.5 text-slate-700">
                      <p className="font-medium text-slate-900">
                        {s.customerName}
                        {s.customerPhone ? ` · ${s.customerPhone}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Paid by <span className="font-semibold text-slate-800">{s.paymentMethod}</span>{' '}
                        ({s.paymentRef})
                      </p>
                      <p className="text-[11px]">
                        KRA Status:{' '}
                        {s.etimsStatus === 'SYNCED' ? (
                          <span className="font-semibold text-emerald-700">
                            Sent ({s.kraControlUnitInvoiceNumber})
                          </span>
                        ) : (
                          <span className="font-semibold text-amber-700">
                            {s.etimsStatus === 'PENDING_ETIMS_SYNC' ? 'Waiting' : 'Failed'}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedReceipt(s)}
                        className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#0B1B42] px-3 text-xs font-semibold text-white hover:bg-[#162C63]"
                      >
                        <Printer className="h-3.5 w-3.5 text-amber-300" />
                        <span>View / Print Receipt</span>
                      </button>
                      {s.etimsStatus !== 'SYNCED' && (
                        <button
                          type="button"
                          disabled={retryingId === s.saleId}
                          onClick={() => handleRetrySingle(s.saleId)}
                          className="min-h-11 cursor-pointer rounded-lg bg-amber-400 px-3.5 text-xs font-bold text-[#0B1B42] hover:bg-amber-300"
                        >
                          {retryingId === s.saleId ? 'Sending...' : 'Send to KRA'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedPayloadSale(s)}
                        aria-label="Accountant KRA Data"
                        className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                      >
                        <Code2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table View */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Receipt &amp; Date</th>
                      <th className="px-3.5 py-2.5 font-semibold">Customer</th>
                      <th className="px-3.5 py-2.5 font-semibold">Paid By</th>
                      <th className="px-3.5 py-2.5 font-semibold">Total &amp; Tax</th>
                      <th className="px-3.5 py-2.5 font-semibold">KRA Status</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSales.map((s) => (
                      <tr key={s.saleId} className="hover:bg-slate-50">
                        <td className="px-3.5 py-3">
                          <span className="block font-mono font-bold text-[#0B1B42]">
                            {s.receiptNumber}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {s.source === 'POS_WALKIN' ? 'Shop Till' : 'Website'} ·{' '}
                            {new Date(s.createdAt).toLocaleString('en-KE')}
                          </span>
                        </td>
                        <td className="px-3.5 py-3">
                          <span className="block font-medium text-slate-900">{s.customerName}</span>
                          {s.customerEmail && (
                            <span className="block text-[11px] text-slate-500">
                              {s.customerEmail}
                            </span>
                          )}
                          <span className="font-mono text-[11px] text-slate-500">
                            {s.customerKraPin ? `PIN: ${s.customerKraPin}` : s.customerPhone || '—'}
                          </span>
                        </td>
                        <td className="px-3.5 py-3">
                          <span className="block font-semibold text-slate-900">
                            {s.paymentMethod}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">{s.paymentRef}</span>
                        </td>
                        <td className="px-3.5 py-3 font-mono tabular-nums">
                          <span className="block font-bold text-slate-900">
                            {formatKes(s.totalAmountKes)}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            VAT: KES {s.vatAmountKes.toFixed(2)}
                          </span>
                        </td>
                        <td className="px-3.5 py-3">
                          {s.etimsStatus === 'SYNCED' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Sent</span>
                              </span>
                              <span className="block font-mono text-[11px] text-slate-600">
                                {s.kraControlUnitInvoiceNumber}
                              </span>
                            </div>
                          ) : (
                            <div>
                              <span className="font-semibold text-amber-700">
                                {s.etimsStatus === 'PENDING_ETIMS_SYNC' ? 'Waiting' : 'Failed'}
                              </span>
                              <span className="block max-w-[180px] truncate text-[11px] text-slate-500">
                                {s.etimsError || 'Waiting for internet'}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {s.etimsStatus !== 'SYNCED' && (
                              <button
                                type="button"
                                disabled={retryingId === s.saleId}
                                onClick={() => handleRetrySingle(s.saleId)}
                                className="cursor-pointer rounded-md bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-[#0B1B42] hover:bg-amber-300"
                              >
                                {retryingId === s.saleId ? 'Sending...' : 'Send to KRA'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedPayloadSale(s)}
                              title="Accountant KRA Data"
                              className="cursor-pointer rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Code2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedReceipt(s)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#0B1B42] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#162C63]"
                            >
                              <Printer className="h-3 w-3 text-amber-300" />
                              <span>Receipt</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* Owner Self-Service: Shop Handbook & Cashier PIN Settings */}
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 sm:p-5">
          <button
            type="button"
            onClick={() => setGuideOpen((prev) => !prev)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-2.5">
              <BookOpen className="h-4 w-4 shrink-0 text-[#0B1B42]" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Owner Quick Guide &amp; Cashier PIN
                </h2>
                <p className="text-xs text-slate-500">
                  Step-by-step daily guide and how to change your staff PIN anytime.
                </p>
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                guideOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {guideOpen && (
            <div className="mt-4 grid gap-5 border-t border-slate-100 pt-4 lg:grid-cols-12">
              <div className="space-y-3 text-xs text-slate-700 lg:col-span-7">
                <p className="font-semibold text-slate-900">
                  How to run the shop every day (no developer needed):
                </p>
                <ol className="space-y-2.5">
                  <li>
                    <strong className="text-[#0B1B42]">1. Walk-in customer at the shop:</strong>{' '}
                    Tap <strong>Sell</strong>, pick the school and sizes, choose Cash or M-Pesa,
                    then tap <strong>Finish Sale &amp; Print Receipt</strong>.
                  </li>
                  <li>
                    <strong className="text-[#0B1B42]">2. Online order from the website:</strong>{' '}
                    Tap <strong>Orders</strong> to see paid website orders, print the packing slip,
                    and mark them <strong>Packed</strong> or <strong>Sent Out</strong>.
                  </li>
                  <li>
                    <strong className="text-[#0B1B42]">3. Checking or adding stock:</strong> Tap{' '}
                    <strong>Stock</strong>, filter by school or tap <strong>Low Stock Only</strong>,
                    and tap <strong>+5</strong> or <strong>Set Count</strong> to type the exact
                    number on your shelf.
                  </li>
                  <li>
                    <strong className="text-[#0B1B42]">4. End-of-day Cash, M-Pesa &amp; KRA:</strong>{' '}
                    Check <strong>Daily Money Summary</strong> above. If internet went down during
                    the day, tap <strong>Send All to KRA Now</strong> when connected.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#0B1B42]" />
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Cashier Shop PIN Settings
                  </h3>
                </div>

                {pinLockedByEnv ? (
                  <p className="mt-2 text-xs text-slate-600">
                    The Shop PIN is currently locked by server settings (`STAFF_POS_PASSCODE`).
                  </p>
                ) : session.staff.authMethod !== 'google_firebase' ? (
                  <p className="mt-2 text-xs text-slate-600">
                    Sign in using your Shop Owner Google account ({session.staff.email}) if you ever
                    need to change the Cashier PIN.
                  </p>
                ) : (
                  <form onSubmit={handleUpdatePin} className="mt-3 space-y-2.5 text-xs">
                    <p className="text-[11px] text-slate-600">
                      Set a new PIN for your counter staff so they can open the till without using
                      your Google account.
                    </p>
                    <input
                      type="password"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value)}
                      placeholder="New Shop PIN (4+ characters)"
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0B1B42] focus:outline-none"
                    />
                    <input
                      type="password"
                      value={confirmPin}
                      onChange={(e) => setConfirmPin(e.target.value)}
                      placeholder="Type new PIN again"
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0B1B42] focus:outline-none"
                    />
                    {pinMessage && (
                      <p
                        className={`rounded-lg px-3 py-2 text-[11px] font-medium ${
                          pinMessage.ok
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {pinMessage.text}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={savingPin}
                      className="min-h-11 w-full cursor-pointer rounded-xl bg-[#0B1B42] px-4 text-xs font-bold text-white hover:bg-[#162C63] disabled:opacity-60"
                    >
                      {savingPin ? 'Saving PIN...' : 'Save New Cashier PIN'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      <OwnerMobileNav
        active="sales"
        unprintedOrdersCount={kpis.unprintedOnline}
        onSelect={handleMobileNav}
      />

      {selectedReceipt && taxConfig && (
        <ThermalReceipt
          modal
          sale={selectedReceipt}
          taxConfig={taxConfig}
          onClose={() => setSelectedReceipt(null)}
        />
      )}

      {/* Accountant KRA JSON Data Modal */}
      {selectedPayloadSale && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          onClick={() => setSelectedPayloadSale(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Accountant KRA Data — {selectedPayloadSale.receiptNumber}
                </h3>
                <p className="text-xs text-slate-500">
                  Tax Type:{' '}
                  {selectedPayloadSale.taxObligation === 'VAT_16' ? 'B (16% VAT)' : 'D (Non-VAT)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayloadSale(null)}
                aria-label="Close KRA data"
                className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="max-h-[65vh] overflow-auto bg-slate-950 p-4 font-mono text-[11px] text-emerald-300">
              {JSON.stringify(selectedPayloadSale.etimsPayload, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
