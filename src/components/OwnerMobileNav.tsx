import { Boxes, FileSpreadsheet, Package, ShoppingBag } from 'lucide-react';

export type OwnerSectionKey = 'sell' | 'orders' | 'stock' | 'sales';

interface OwnerMobileNavProps {
  active: OwnerSectionKey;
  unprintedOrdersCount?: number;
  onSelect: (section: OwnerSectionKey) => void;
}

export function OwnerMobileNav({
  active,
  unprintedOrdersCount = 0,
  onSelect,
}: OwnerMobileNavProps) {
  const items: Array<{
    key: OwnerSectionKey;
    label: string;
    icon: typeof ShoppingBag;
    badge?: number;
  }> = [
    { key: 'sell', label: 'Sell', icon: ShoppingBag },
    {
      key: 'orders',
      label: 'Orders',
      icon: Package,
      badge: unprintedOrdersCount > 0 ? unprintedOrdersCount : undefined,
    },
    { key: 'stock', label: 'Stock', icon: Boxes },
    { key: 'sales', label: 'Sales & KRA', icon: FileSpreadsheet },
  ];

  return (
    <nav
      aria-label="Shop owner mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      <div className="grid h-16 grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex min-h-11 cursor-pointer flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold transition-colors ${
                isActive ? 'text-[#0B1B42]' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-amber-400"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <Icon
                  className={`h-5 w-5 ${isActive ? 'text-[#0B1B42]' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                {item.badge !== undefined && (
                  <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-amber-400 px-1 text-center font-mono text-[10px] font-bold leading-4 text-[#0B1B42] tabular-nums">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
