import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeft, KeyRound, Lock, LogIn, ShieldCheck } from 'lucide-react';
import { signInWithGooglePopup } from '../lib/firebase';

export interface StaffSession {
  token: string;
  staff: {
    name: string;
    email: string;
    role: string;
    authMethod: string;
  };
}

interface StaffAuthGateProps {
  areaTitle: string;
  areaSubtitle: string;
  currentUser: User | null;
  onAuthenticated: (session: StaffSession) => void;
  onNavigateHome: () => void;
}

export function StaffAuthGate({
  areaTitle,
  areaSubtitle,
  currentUser,
  onAuthenticated,
  onNavigateHome,
}: StaffAuthGateProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [requiresFirstRunClaim, setRequiresFirstRunClaim] = useState(false);
  const [cashierName, setCashierName] = useState('Tom Njenga Mwangi');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/pos/auth/status')
      .then((res) => res.json())
      .then(
        (data: {
          requiresFirstRunClaim?: boolean;
        }) => {
          if (!active) return;
          setRequiresFirstRunClaim(Boolean(data.requiresFirstRunClaim));
        }
      )
      .catch(() => {
        // Fallback to normal login prompt
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleStaffLogin = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const user = await signInWithGooglePopup();
      const idToken = await user.getIdToken();
      const res = await fetch('/api/pos/auth/firebase', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const json = (await res.json()) as {
        ok?: boolean;
        token?: string;
        staff?: StaffSession['staff'];
        error?: string;
      };
      if (!res.ok || !json.token || !json.staff) {
        setErrorMsg(json.error || 'Google account is not authorized for shop staff access.');
        return;
      }
      onAuthenticated({ token: json.token, staff: json.staff });
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code.includes('popup-blocked')) {
        setErrorMsg(
          'Your phone browser blocked the Google window. Allow pop-ups for this site or enter your Shop PIN below.'
        );
      } else {
        setErrorMsg('Google sign-in was cancelled or failed. Try again or use your Shop PIN below.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasscodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (requiresFirstRunClaim) {
      if (passcode.trim().length < 4) {
        setErrorMsg('Choose a staff counter passcode of at least 4 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setErrorMsg('Passcodes do not match.');
        return;
      }
    } else if (!passcode.trim()) {
      setErrorMsg('Enter the shop staff counter passcode.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = requiresFirstRunClaim ? '/api/pos/auth/claim' : '/api/pos/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode,
          cashierName: cashierName.trim() || 'Banana Hill Cashier',
        }),
      });
      const json = (await res.json()) as {
        token?: string;
        staff?: StaffSession['staff'];
        error?: string;
      };
      if (!res.ok || !json.token || !json.staff) {
        setErrorMsg(json.error || 'Authentication failed.');
        return;
      }
      onAuthenticated({ token: json.token, staff: json.staff });
    } catch {
      setErrorMsg('Unable to reach Banana Hill server. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] px-4 py-6 sm:py-12">
      <div className="mx-auto max-w-md">
        <button
          type="button"
          onClick={onNavigateHome}
          className="mb-4 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0B1B42]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Main Website</span>
        </button>

        <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
          <div className="bg-[#0B1B42] px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400 text-[#0B1B42]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-semibold">{areaTitle}</h1>
                <p className="text-xs text-slate-300">{areaSubtitle}</p>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-6">
            {loadingStatus ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Loading shop login...
              </p>
            ) : (
              <>
                {currentUser && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                    You are signed in as <span className="font-semibold">{currentUser.email}</span>.
                    That is a customer email, not the shop owner email. Please sign in with the shop
                    owner Google email or enter the shop PIN below.
                  </div>
                )}

                {/* Method 1: Verified Shop Google Account */}
                <div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleGoogleStaffLogin}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B1B42] px-4 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#162C63] disabled:opacity-60"
                  >
                    <LogIn className="h-4 w-4 text-amber-400" />
                    <span>Tap Here to Sign In with Google</span>
                  </button>
                  <p className="mt-1.5 text-center text-[11px] text-slate-500">
                    For Shop Owner (one-tap login)
                  </p>
                </div>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="mx-3 text-[11px] font-medium text-slate-400">
                    OR use Shop PIN / Passcode
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                {/* Method 2: Staff Counter Passcode (with First-Run Claim if unconfigured) */}
                <form onSubmit={handlePasscodeSubmit} className="space-y-3.5">
                  {requiresFirstRunClaim && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                      <p className="font-semibold">First Time Setup: Choose a Shop PIN</p>
                      <p className="mt-0.5 text-[11px] text-amber-900">
                        Pick a PIN or password (4+ letters or numbers) that your cashiers will use
                        to open the shop till.
                      </p>
                    </div>
                  )}

                  <label className="block text-xs">
                    <span className="mb-1 block font-semibold text-slate-700">Your Name</span>
                    <input
                      type="text"
                      value={cashierName}
                      onChange={(e) => setCashierName(e.target.value)}
                      placeholder="e.g. Tom Njenga Mwangi"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs text-slate-900 focus:border-[#0B1B42] focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-semibold text-slate-700">
                      {requiresFirstRunClaim ? 'Create Shop PIN / Passcode' : 'Shop PIN / Passcode'}
                    </span>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3 top-3 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="password"
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        placeholder="Enter PIN or passcode"
                        className="min-h-11 w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B1B42] focus:outline-none"
                      />
                    </div>
                  </label>

                  {requiresFirstRunClaim && (
                    <label className="block text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">
                        Type PIN / Passcode Again
                      </span>
                      <input
                        type="password"
                        value={confirmPasscode}
                        onChange={(e) => setConfirmPasscode(e.target.value)}
                        placeholder="Repeat PIN or passcode"
                        className="min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs text-slate-900 focus:border-[#0B1B42] focus:outline-none"
                      />
                    </label>
                  )}

                  {errorMsg && (
                    <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-12 w-full cursor-pointer rounded-xl bg-amber-400 px-4 py-3 text-sm font-bold text-[#0B1B42] transition-colors hover:bg-amber-300 disabled:opacity-60"
                  >
                    {submitting
                      ? 'Opening...'
                      : requiresFirstRunClaim
                        ? 'Save PIN & Open Shop Page'
                        : 'Open Shop Page'}
                  </button>
                </form>

                <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span>
                    Stays signed in for 12 hours on this phone or computer.
                  </span>
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
