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
    } catch {
      setErrorMsg('Google sign-in failed or was cancelled.');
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
    <div className="min-h-screen bg-[#F7F8FA] px-4 py-12">
      <div className="mx-auto max-w-md">
        <button
          type="button"
          onClick={onNavigateHome}
          className="mb-6 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0B1B42]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Online Uniform Storefront</span>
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
                Checking Banana Hill staff terminal status...
              </p>
            ) : (
              <>
                {currentUser && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                    Signed in as <span className="font-semibold">{currentUser.email}</span>, which
                    does not have shop owner permissions. Sign in with the authorized owner Google
                    account or enter the staff counter passcode.
                  </div>
                )}

                {/* Method 1: Verified Shop Google Account */}
                <div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleGoogleStaffLogin}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B1B42] px-4 py-3 text-xs font-bold text-white transition-colors hover:bg-[#162C63] disabled:opacity-60"
                  >
                    <LogIn className="h-4 w-4 text-amber-400" />
                    <span>Sign In with Shop Owner Google Account</span>
                  </button>
                </div>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="mx-3 text-[11px] font-medium text-slate-400">
                    or Counter Passcode
                  </span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                {/* Method 2: Staff Counter Passcode (with First-Run Claim if unconfigured) */}
                <form onSubmit={handlePasscodeSubmit} className="space-y-3.5">
                  {requiresFirstRunClaim && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                      <p className="font-semibold">First-Run Staff Terminal Setup</p>
                      <p className="mt-0.5 text-[11px] text-amber-900">
                        Create your Banana Hill counter passcode below. It is hashed securely on
                        the server and locks setup once claimed.
                      </p>
                    </div>
                  )}

                  <label className="block text-xs">
                    <span className="mb-1 block font-semibold text-slate-700">Cashier Name</span>
                    <input
                      type="text"
                      value={cashierName}
                      onChange={(e) => setCashierName(e.target.value)}
                      placeholder="e.g. Tom Njenga Mwangi"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0B1B42] focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-semibold text-slate-700">
                      {requiresFirstRunClaim ? 'Set New Staff Passcode' : 'Staff Counter Passcode'}
                    </span>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="password"
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        placeholder="Enter passcode"
                        className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B1B42] focus:outline-none"
                      />
                    </div>
                  </label>

                  {requiresFirstRunClaim && (
                    <label className="block text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">
                        Confirm Passcode
                      </span>
                      <input
                        type="password"
                        value={confirmPasscode}
                        onChange={(e) => setConfirmPasscode(e.target.value)}
                        placeholder="Repeat passcode"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0B1B42] focus:outline-none"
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
                    className="w-full cursor-pointer rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-[#0B1B42] transition-colors hover:bg-amber-300 disabled:opacity-60"
                  >
                    {submitting
                      ? 'Verifying...'
                      : requiresFirstRunClaim
                        ? 'Save Passcode & Open Terminal'
                        : 'Unlock Staff Terminal'}
                  </button>
                </form>

                <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span>
                    Authorized Banana Hill staff sessions expire automatically after 12 hours.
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
