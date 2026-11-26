import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  Download,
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
import type { StaffSession } from './StaffAuthGate';
import { ThermalReceipt } from './ThermalReceipt';

interface AdminEtimsPageProps {
  session: StaffSession;
  onLogout: () => void;
  onNavigateHome: () => void;
  onNavigatePos: () => void;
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
      const [salesRes, zRes] = await Promise.all([
        fetch('/api/etims/sales', { headers: authHeaders }),
        fetch('/api/etims/z-report', { headers: authHeaders }),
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
        `KRA eTIMS Batch Sync complete: ${json.synced ?? 0} of ${json.attempted ?? 0} queued invoices transmitted.`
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
        `Tax obligation updated to ${
          mode === 'VAT_16' ? 'Standard 16% VAT (Tax Type B)' : 'Non-VAT / Exempt (Tax Type D)'
        } for new receipts.`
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
    a.download = `banana-uniform-centre-etims-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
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
    let taxable = 0;
    let vat = 0;
    let synced = 0;
    let pendingOrFailed = 0;
    for (const s of sales) {
      gross += s.totalAmountKes;
      taxable += s.taxableAmountKes;
      vat += s.vatAmountKes;
      if (s.etimsStatus === 'SYNCED') synced += 1;
      else pendingOrFailed += 1;
    }
    return { gross, taxable, vat, synced, pendingOrFailed };
  }, [sales]);

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-slate-900">
      {/* Top Admin Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0B1B42] text-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Storefront</span>
            </button>
            <div>
              <h1 className="font-display text-base font-semibold sm:text-lg">
                KRA eTIMS Compliance &amp; Daily Z-Report Console
              </h1>
              <p className="text-[11px] text-slate-300">
                {taxConfig?.shopName || 'BANANA UNIFORM CENTRE'} · PIN:{' '}
                <span className="font-mono text-amber-300">
                  {taxConfig?.taxpayerPin || 'P051234567X'}
                </span>{' '}
                · SCU: <span className="font-mono">{taxConfig?.deviceSerial}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={onNavigatePos}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 font-bold text-[#0B1B42] hover:bg-amber-300"
            >
              <Store className="h-3.5 w-3.5" />
              <span>Open Walk-In POS</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 font-semibold text-white hover:bg-white/20"
            >
              <Download className="h-3.5 w-3.5 text-amber-300" />
              <span>Export KRA CSV</span>
            </button>
            <button
              type="button"
              onClick={loadDashboard}
              aria-label="Refresh eTIMS dashboard"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 hover:bg-white/10"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 px-3 py-2 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-6 p-4 sm:p-6">
        {bannerMsg && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-950">
            <span>{bannerMsg}</span>
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              className="cursor-pointer font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Offline Queue Alert & Batch Transmit */}
        {kpis.pendingOrFailed > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <p className="font-display text-sm font-semibold text-amber-950">
                  {kpis.pendingOrFailed}{' '}
                  {kpis.pendingOrFailed === 1 ? 'invoice is' : 'invoices are'} queued in VSCU
                  Offline Mode or awaiting KRA retry
                </p>
                <p className="text-xs text-amber-900">
                  Click Batch Sync once internet connectivity is restored to obtain KRA Control
                  Unit invoice numbers and signatures.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={syncingBatch}
              onClick={handleBatchSync}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#0B1B42] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#162C63] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5 text-amber-400" />
              <span>{syncingBatch ? 'Syncing with KRA...' : 'Batch Sync Queued Invoices'}</span>
            </button>
          </div>
        )}

        {/* KPI & Tax Configuration Strip */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
            <p className="text-xs text-slate-500">Total Fiscalized Sales</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#0B1B42] tabular-nums">
              {formatKes(kpis.gross)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">{sales.length} total receipts</p>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
            <p className="text-xs text-slate-500">Taxable Net Sales</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              KES {kpis.taxable.toLocaleString('en-KE', { minimumFractionDigits: 2 })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Excl. VAT</p>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
            <p className="text-xs text-slate-500">Total Output VAT (16%)</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              KES {kpis.vat.toLocaleString('en-KE', { minimumFractionDigits: 2 })}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">KRA Tax Type B</p>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
            <p className="text-xs text-slate-500">KRA eTIMS Sync Health</p>
            <p className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
              {kpis.synced} Synced
            </p>
            <p className="mt-1 text-[11px] text-amber-700">
              {kpis.pendingOrFailed} Pending / Failed
            </p>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
            <p className="text-xs font-semibold text-slate-700">Shop KRA Tax Obligation</p>
            <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => handleTaxObligationChange('VAT_16')}
                className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-bold ${
                  taxConfig?.taxObligation !== 'NON_VAT'
                    ? 'bg-[#0B1B42] text-white'
                    : 'text-slate-600'
                }`}
              >
                16% VAT (B)
              </button>
              <button
                type="button"
                onClick={() => handleTaxObligationChange('NON_VAT')}
                className={`cursor-pointer rounded-lg py-1.5 text-[11px] font-bold ${
                  taxConfig?.taxObligation === 'NON_VAT'
                    ? 'bg-[#0B1B42] text-white'
                    : 'text-slate-600'
                }`}
              >
                Non-VAT (D)
              </button>
            </div>
          </div>
        </div>

        {/* Daily Z-Report Cash vs M-Pesa Reconciliation */}
        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Daily Z-Report &amp; Payment Reconciliation
              </h2>
              <p className="text-xs text-slate-500">
                End-of-day Cash drawer, M-Pesa Paybill/STK, Card, and VAT totals across Walk-In &amp;
                Online channels.
              </p>
            </div>
          </div>

          {zReport.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              Complete a walk-in POS sale or online M-Pesa/Card order to generate today&apos;s
              Z-Report.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Date</th>
                    <th className="px-3.5 py-2.5 font-semibold">Receipts</th>
                    <th className="px-3.5 py-2.5 font-semibold">Cash</th>
                    <th className="px-3.5 py-2.5 font-semibold">M-Pesa</th>
                    <th className="px-3.5 py-2.5 font-semibold">Card</th>
                    <th className="px-3.5 py-2.5 font-semibold">VAT 16%</th>
                    <th className="px-3.5 py-2.5 font-semibold">Gross Total</th>
                    <th className="px-3.5 py-2.5 font-semibold">eTIMS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {zReport.map((row) => (
                    <tr key={row.date} className="hover:bg-slate-50">
                      <td className="px-3.5 py-3 font-semibold text-slate-900">{row.date}</td>
                      <td className="px-3.5 py-3 font-sans text-slate-700">
                        {row.totalSalesCount} ({row.walkInCount} POS · {row.onlineCount} Web)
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
                        <span className="text-emerald-700">{row.syncedCount} OK</span>
                        {row.pendingCount + row.failedCount > 0 && (
                          <span className="ml-1.5 text-amber-700">
                            · {row.pendingCount + row.failedCount} Pending
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Full Unified eTIMS Sales & Receipt Ledger */}
        <section className="rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-200">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              All Fiscalized Invoices (Online + Walk-In POS)
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Receipt #, CU Inv, Buyer PIN..."
                  className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs focus:border-[#0B1B42] focus:outline-none"
                />
              </div>

              <select
                value={channelFilter}
                onChange={(e) =>
                  setChannelFilter(e.target.value as 'ALL' | 'POS_WALKIN' | 'ONLINE')
                }
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">All Channels</option>
                <option value="POS_WALKIN">Walk-In POS</option>
                <option value="ONLINE">Online Storefront</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'ALL' | 'SYNCED' | 'PENDING_ETIMS_SYNC' | 'FAILED'
                  )
                }
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">All eTIMS Status</option>
                <option value="SYNCED">Synced</option>
                <option value="PENDING_ETIMS_SYNC">Pending Offline Queue</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>
          </div>

          {filteredSales.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No fiscalized invoices match your current filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Receipt / Channel</th>
                    <th className="px-3.5 py-2.5 font-semibold">Buyer &amp; KRA PIN</th>
                    <th className="px-3.5 py-2.5 font-semibold">Payment</th>
                    <th className="px-3.5 py-2.5 font-semibold">Amount &amp; VAT</th>
                    <th className="px-3.5 py-2.5 font-semibold">KRA eTIMS Status</th>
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
                          {s.source === 'POS_WALKIN' ? 'Walk-In POS' : 'Online Web'} ·{' '}
                          {new Date(s.createdAt).toLocaleString('en-KE')}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <span className="block font-medium text-slate-900">{s.customerName}</span>
                        {s.customerEmail && (
                          <span className="block text-[11px] text-slate-500">{s.customerEmail}</span>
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
                              <span>SYNCED</span>
                            </span>
                            <span className="block font-mono text-[11px] text-slate-600">
                              CU: {s.kraControlUnitInvoiceNumber}
                            </span>
                          </div>
                        ) : (
                          <div>
                            <span className="font-semibold text-amber-700">{s.etimsStatus}</span>
                            <span className="block max-w-[180px] truncate text-[11px] text-slate-500">
                              {s.etimsError || 'Awaiting transmission'}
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
                              {retryingId === s.saleId ? 'Sending...' : 'Retry eTIMS'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedPayloadSale(s)}
                            title="Inspect KRA OSCU/VSCU JSON Payload"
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
          )}
        </section>
      </main>

      {selectedReceipt && taxConfig && (
        <ThermalReceipt
          modal
          sale={selectedReceipt}
          taxConfig={taxConfig}
          onClose={() => setSelectedReceipt(null)}
        />
      )}

      {/* OSCU / VSCU JSON Payload Inspector Modal */}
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
                  KRA eTIMS OSCU/VSCU Payload — {selectedPayloadSale.receiptNumber}
                </h3>
                <p className="text-xs text-slate-500">
                  Endpoint: /trnsSales/saveSales · Tax Type:{' '}
                  {selectedPayloadSale.taxObligation === 'VAT_16' ? 'B (16% VAT)' : 'D (Non-VAT)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayloadSale(null)}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600"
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
