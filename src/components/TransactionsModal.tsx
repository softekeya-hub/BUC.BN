import { useCallback, useEffect, useState } from 'react';
import {
  Database,
  FileSpreadsheet,
  LogIn,
  LogOut,
  MailCheck,
  Printer,
  RefreshCw,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { formatKes } from '../data/schools';
import {
  fetchUserFirestoreTransactions,
  refreshVerifiedUserState,
  sendClientEmailVerification,
  SHOP_ADMIN_EMAIL,
  signInWithGooglePopup,
  signOutUser,
} from '../lib/firebase';
import type { FiscalSaleRecord, MpesaTransactionRecord, ShopTaxConfig } from '../types/uniform';
import { ThermalReceipt } from './ThermalReceipt';

interface TransactionsModalProps {
  open: boolean;
  currentUser: User | null;
  onClose: () => void;
  onNavigatePortal?: (route: '/pos' | '/admin/etims') => void;
  onUserStateChanged?: () => void;
}

export function TransactionsModal({
  open,
  currentUser,
  onClose,
  onNavigatePortal,
  onUserStateChanged,
}: TransactionsModalProps) {
  const [serverRows, setServerRows] = useState<MpesaTransactionRecord[]>([]);
  const [cloudRows, setCloudRows] = useState<MpesaTransactionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [tab, setTab] = useState<'server' | 'firestore'>('server');
  const [receiptPreview, setReceiptPreview] = useState<{
    sale: FiscalSaleRecord;
    taxConfig: ShopTaxConfig;
  } | null>(null);
  const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);

  const isVerifiedUser = Boolean(currentUser && currentUser.emailVerified);
  const isVerifiedOwner = Boolean(
    currentUser && currentUser.emailVerified && currentUser.email === SHOP_ADMIN_EMAIL
  );

  const loadLedger = useCallback(async () => {
    if (!currentUser || !currentUser.emailVerified) {
      setServerRows([]);
      setCloudRows([]);
      return;
    }
    setLoading(true);
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/mpesa/transactions', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        const json = (await res.json()) as { transactions: MpesaTransactionRecord[] };
        setServerRows(json.transactions || []);
      } else {
        setServerRows([]);
      }
      const cloud = await fetchUserFirestoreTransactions();
      setCloudRows(cloud);
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (open) {
      loadLedger();
    }
  }, [open, loadLedger]);

  const handleOpenReceipt = async (orderId: string) => {
    if (!currentUser?.emailVerified) return;
    setLoadingOrderId(orderId);
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/receipts/order/${encodeURIComponent(orderId)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        sale: FiscalSaleRecord;
        taxConfig: ShopTaxConfig;
      };
      setReceiptPreview(json);
    } finally {
      setLoadingOrderId(null);
    }
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      const user = await signInWithGooglePopup();
      if (user && !user.emailVerified) {
        await sendClientEmailVerification(user).catch(() => {});
        setVerificationSent(true);
      }
      onUserStateChanged?.();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!currentUser) return;
    setAuthBusy(true);
    try {
      const refreshed = await refreshVerifiedUserState(currentUser);
      await refreshed.getIdToken(true);
      onUserStateChanged?.();
      if (refreshed.emailVerified) {
        await loadLedger();
      }
    } finally {
      setAuthBusy(false);
    }
  };

  if (!open) return null;

  const activeRows = tab === 'firestore' ? cloudRows : serverRows;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="M-Pesa Transaction Ledger and Order Database"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0B1B42] text-amber-400">
              <Database className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                My Orders, M-Pesa Ledger &amp; Receipts
              </h2>
              <p className="text-xs text-slate-500">
                Verified customer order history, M-Pesa STK confirmations, and KRA eTIMS receipts
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentUser ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                <span className="max-w-[160px] truncate font-medium text-slate-800">
                  {isVerifiedOwner ? 'Owner · ' : ''}
                  {currentUser.email}
                </span>
                <button
                  type="button"
                  onClick={() => signOutUser()}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold text-slate-600 hover:text-rose-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-900 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign in with Google</span>
              </button>
            )}

            <button
              type="button"
              onClick={loadLedger}
              aria-label="Refresh transaction ledger"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close transaction ledger"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Owner-Only Portal Bar (Visible ONLY when verified shop owner is signed in) */}
        {isVerifiedOwner && onNavigatePortal && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs">
            <span className="font-semibold text-amber-950">
              Shop Owner Session Active — Quick Terminal Access:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigatePortal('/pos');
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0B1B42] px-3 py-1.5 font-semibold text-white hover:bg-[#162C63]"
              >
                <Store className="h-3.5 w-3.5 text-amber-400" />
                <span>Open Walk-In POS</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigatePortal('/admin/etims');
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-[#0B1B42] hover:bg-amber-300"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Open eTIMS &amp; Z-Report Admin</span>
              </button>
            </div>
          </div>
        )}

        {/* Source Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setTab('server')}
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                tab === 'server' ? 'bg-[#0B1B42] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Shop Order Database ({serverRows.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('firestore')}
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                tab === 'firestore'
                  ? 'bg-[#0B1B42] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Cloud Firestore ({cloudRows.length})
            </button>
          </div>

          <span className="flex items-center gap-1.5 text-xs text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
            <span>Verified Email Receipt Logging Active</span>
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {!currentUser ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center">
              <p className="font-display text-sm font-bold text-slate-900">
                Sign in with Google to view your logged orders &amp; receipts
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Your M-Pesa transactions and KRA eTIMS receipts are securely linked to your verified
                email account.
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0B1B42] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#162C63] disabled:opacity-60"
              >
                <LogIn className="h-3.5 w-3.5 text-amber-400" />
                <span>Continue with Google</span>
              </button>
            </div>
          ) : !isVerifiedUser ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-center">
              <MailCheck className="mx-auto h-7 w-7 text-amber-700" />
              <p className="mt-2 font-display text-sm font-bold text-amber-950">
                Verify Your Email Address ({currentUser.email})
              </p>
              <p className="mt-1 text-xs text-amber-900">
                Click the verification link sent to your email inbox, then refresh below to unlock
                your order receipts.
              </p>
              {verificationSent && (
                <p className="mt-2 text-xs font-semibold text-emerald-800">
                  Verification link sent to {currentUser.email}.
                </p>
              )}
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={async () => {
                    await sendClientEmailVerification(currentUser).catch(() => {});
                    setVerificationSent(true);
                  }}
                  className="cursor-pointer rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-[#0B1B42] hover:bg-amber-300"
                >
                  Send Verification Email
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleRefreshVerification}
                  className="cursor-pointer rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100"
                >
                  I&apos;ve Verified — Refresh
                </button>
              </div>
            </div>
          ) : activeRows.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center">
              <p className="font-display text-sm font-bold text-slate-900">
                No orders logged under {currentUser.email} yet
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Add a uniform kit to your cart and complete checkout to see your verified order
                record and KRA eTIMS receipt here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Receipt / Ref</th>
                    <th className="px-3.5 py-2.5 font-semibold">Parent &amp; Phone</th>
                    <th className="px-3.5 py-2.5 font-semibold">Amount</th>
                    <th className="px-3.5 py-2.5 font-semibold">Status</th>
                    <th className="px-3.5 py-2.5 font-semibold">CheckoutRequestID</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">eTIMS Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeRows.map((tx) => (
                    <tr key={tx.transactionId} className="hover:bg-slate-50">
                      <td className="px-3.5 py-3">
                        <span className="block font-mono font-bold text-slate-900">
                          {tx.mpesaReceiptNumber || tx.orderId}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {new Date(tx.createdAt).toLocaleString('en-KE')}
                        </span>
                      </td>
                      <td className="px-3.5 py-3">
                        <span className="block font-medium text-slate-900">
                          {tx.customerName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600">
                          {tx.phoneNumber}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 font-mono font-semibold text-slate-900 tabular-nums">
                        {formatKes(tx.amountKes)}
                      </td>
                      <td className="px-3.5 py-3">
                        <span
                          className={`inline-block font-semibold ${
                            tx.status === 'COMPLETED'
                              ? 'text-emerald-700'
                              : tx.status === 'PENDING'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {tx.status}
                        </span>
                        <span className="block max-w-[200px] truncate text-[11px] text-slate-500">
                          {tx.resultDesc}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 font-mono text-[11px] text-slate-600">
                        {tx.checkoutRequestId}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        {tx.status === 'COMPLETED' ? (
                          <button
                            type="button"
                            disabled={loadingOrderId === tx.orderId}
                            onClick={() => handleOpenReceipt(tx.orderId)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#0B1B42] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#162C63] disabled:opacity-60"
                          >
                            <Printer className="h-3 w-3 text-amber-300" />
                            <span>
                              {loadingOrderId === tx.orderId ? 'Loading...' : 'Receipt'}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {receiptPreview && (
        <ThermalReceipt
          modal
          sale={receiptPreview.sale}
          taxConfig={receiptPreview.taxConfig}
          onClose={() => setReceiptPreview(null)}
        />
      )}
    </div>
  );
}
