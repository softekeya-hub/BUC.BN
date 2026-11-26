import { useState } from 'react';
import { Menu, ShoppingBag, X } from 'lucide-react';
import { formatKes } from '../data/schools';

export type AppRoute = '/' | '/pos' | '/admin/etims';

interface HeaderProps {
  cartCount: number;
  cartTotalKes: number;
  onOpenCart: () => void;
  onOpenSizeGuide: () => void;
  onOpenLedger: () => void;
  onNavigateRoute: (route: AppRoute, hash?: string) => void;
}

export function Header({
  cartCount,
  cartTotalKes,
  onOpenCart,
  onOpenSizeGuide,
  onOpenLedger,
  onNavigateRoute,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <>
      {/* Slim non-sticky store hours strip (<= 32px) */}
      <div className="hidden bg-[#0B1B42] text-slate-200 sm:block">
        <div className="mx-auto flex h-8 max-w-7xl items-center justify-between px-4 text-xs sm:px-6 lg:px-8">
          <p className="truncate">
            Banana Hill Shopping Centre, Ruaka–Limuru Road <span aria-hidden="true">·</span> Mon–Sat
            8:00 AM – 6:30 PM
          </p>
          <p className="font-mono text-[11px] text-amber-300 tabular-nums whitespace-nowrap">
            M-Pesa Paybill 222111 · Acc 446699 · +254 703 919406
          </p>
        </div>
      </div>

      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-8 sm:px-6 lg:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onNavigateRoute('/', '#top');
            }}
            className="flex min-w-0 items-center gap-2.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0B1B42]"
          >
            <img
              src="/assets/aistudio/image_89c10cc6.png"
              alt="Banana Uniform Centre crest"
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-lg bg-[#0B1B42] object-contain p-1 shadow-xs sm:h-9 sm:w-9"
            />
            <span className="truncate font-display text-base font-semibold tracking-tight text-slate-900 sm:text-xl">
              Banana Uniform Centre
            </span>
          </a>

          {/* Zone 2: 5 Single-Line Text Navigation Links (Buyers Only) */}
          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 lg:flex">
            <a
              href="#schools"
              onClick={(e) => {
                e.preventDefault();
                onNavigateRoute('/', '#schools');
              }}
              className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[#0B1B42] hover:underline hover:underline-offset-4"
            >
              Schools
            </a>
            <a
              href="#uniform-angles"
              onClick={(e) => {
                e.preventDefault();
                onNavigateRoute('/', '#uniform-angles');
              }}
              className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[#0B1B42] hover:underline hover:underline-offset-4"
            >
              Uniform Photos
            </a>
            <button
              type="button"
              onClick={onOpenSizeGuide}
              className="whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 hover:text-[#0B1B42] hover:underline hover:underline-offset-4"
            >
              Size Help
            </button>
            <button
              type="button"
              onClick={onOpenLedger}
              className="whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 hover:text-[#0B1B42] hover:underline hover:underline-offset-4"
            >
              My Orders
            </button>
            <a
              href="#visit-store"
              onClick={(e) => {
                e.preventDefault();
                onNavigateRoute('/', '#visit-store');
              }}
              className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[#0B1B42] hover:underline hover:underline-offset-4"
            >
              Shop Location
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenCart}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0B1B42] px-3 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-[#162C63] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B1B42] whitespace-nowrap shrink-0 sm:px-4 sm:text-sm"
            >
              <ShoppingBag className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Bag ({cartCount})</span>
              {cartCount > 0 && (
                <span className="hidden font-mono text-xs text-amber-300 tabular-nums sm:inline">
                  · {formatKes(cartTotalKes)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-700 transition-colors hover:bg-slate-50 lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
            <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              <a
                href="#schools"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  onNavigateRoute('/', '#schools');
                }}
                className="flex min-h-11 items-center rounded-lg px-3 py-2.5 hover:bg-slate-50"
              >
                All 30 Schools
              </a>
              <a
                href="#uniform-angles"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  onNavigateRoute('/', '#uniform-angles');
                }}
                className="flex min-h-11 items-center rounded-lg px-3 py-2.5 hover:bg-slate-50"
              >
                Uniform Photos (Front, Side, Back)
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenSizeGuide();
                }}
                className="flex min-h-11 items-center rounded-lg px-3 py-2.5 text-left hover:bg-slate-50"
              >
                Size Help
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenLedger();
                }}
                className="flex min-h-11 items-center rounded-lg px-3 py-2.5 text-left hover:bg-slate-50"
              >
                My Orders &amp; Receipts
              </button>
              <a
                href="#visit-store"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  onNavigateRoute('/', '#visit-store');
                }}
                className="flex min-h-11 items-center rounded-lg px-3 py-2.5 hover:bg-slate-50"
              >
                Shop Location (Banana Hill)
              </a>
            </div>
          </div>
        )}
      </header>
    </>
  );
}
