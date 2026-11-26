import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, Receipt, X } from 'lucide-react';
import { formatKes } from '../data/schools';
import type { FiscalSaleRecord, ShopTaxConfig } from '../types/uniform';

interface ThermalReceiptProps {
  sale: FiscalSaleRecord;
  taxConfig: ShopTaxConfig;
  paperWidth?: '80mm' | '58mm';
  onWidthChange?: (width: '80mm' | '58mm') => void;
  autoPrint?: boolean;
  onClose?: () => void;
  modal?: boolean;
}

export function triggerThermalPrint() {
  document.body.classList.add('printing-thermal');
  const cleanup = () => {
    document.body.classList.remove('printing-thermal');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => {
    window.print();
    setTimeout(cleanup, 1200);
  }, 120);
}

export function ThermalReceipt({
  sale,
  taxConfig,
  paperWidth: controlledWidth,
  onWidthChange,
  autoPrint = false,
  onClose,
  modal = false,
}: ThermalReceiptProps) {
  const [internalWidth, setInternalWidth] = useState<'80mm' | '58mm'>('80mm');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const width = controlledWidth ?? internalWidth;
  const setWidth = (w: '80mm' | '58mm') => {
    if (onWidthChange) onWidthChange(w);
    else setInternalWidth(w);
  };

  useEffect(() => {
    const targetUrl =
      sale.kraVerificationUrl ||
      `https://etims.kra.go.ke/common/link/etims/receipt/indexEtimsReceiptData?Data=${taxConfig.taxpayerPin}${taxConfig.branchId}PENDING${sale.fiscalInvoiceNumber}`;
    QRCode.toDataURL(targetUrl, {
      width: 148,
      margin: 1,
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [sale, taxConfig]);

  useEffect(() => {
    if (autoPrint && qrDataUrl) {
      triggerThermalPrint();
    }
  }, [autoPrint, qrDataUrl]);

  const receiptBody = (
    <div className="flex flex-col items-center">
      {/* Receipt Controls (hidden during thermal print) */}
      <div className="mb-4 flex w-full flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 print:hidden">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          {(['80mm', '58mm'] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWidth(w)}
              className={`min-h-9 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                width === w ? 'bg-[#0B1B42] text-white' : 'text-slate-600 hover:bg-white'
              }`}
            >
              {w} Roll
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={triggerThermalPrint}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0B1B42] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C63]"
          >
            <Printer className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>Print / PDF ({width})</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt preview"
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Thermal Paper Frame (80mm ~ 302px, 58mm ~ 224px) */}
      <div className="w-full overflow-x-auto flex justify-center">
        <div
          id="thermal-print-area"
          style={{ width: width === '80mm' ? '302px' : '226px' }}
          className="shrink-0 border border-slate-300 bg-white p-3.5 font-mono text-[11px] leading-snug text-black shadow-sm"
        >
        {/* Shop Header */}
        <div className="text-center">
          <p className="text-[13px] font-bold tracking-tight">{taxConfig.shopName}</p>
          <p className="text-[10px]">Dressing To Inspire Success</p>
          <p className="mt-1 text-[10px]">{taxConfig.address}</p>
          <p className="text-[10px]">Tel: {taxConfig.phone}</p>
          <p className="text-[10px]">
            M-Pesa Paybill: {taxConfig.paybillNumber || '222111'} · Acc:{' '}
            {taxConfig.paybillAccount || '446699'}
          </p>
          <p className="text-[9.5px] font-semibold">
            {taxConfig.paybillBusinessName || 'BRIGHT FUTURES ATTIRE LTD'}
          </p>
          <p className="mt-0.5 text-[10px] font-bold">KRA PIN: {taxConfig.taxpayerPin}</p>
          <p className="text-[10px]">Branch: {taxConfig.branchId} (Banana Hill)</p>
        </div>

        <div className="my-2 border-t border-dashed border-black" />

        {/* Receipt Metadata */}
        <div className="space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span>RCPT #:</span>
            <span className="font-bold">{sale.receiptNumber}</span>
          </div>
          <div className="flex justify-between">
            <span>DATE:</span>
            <span>{new Date(sale.createdAt).toLocaleString('en-KE')}</span>
          </div>
          <div className="flex justify-between">
            <span>CHANNEL:</span>
            <span className="font-bold">
              {sale.source === 'POS_WALKIN' ? 'WALK-IN POS' : 'ONLINE ORDER'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>CASHIER:</span>
            <span className="truncate max-w-[140px] text-right">{sale.cashierName}</span>
          </div>
          <div className="flex justify-between">
            <span>BUYER:</span>
            <span className="truncate max-w-[140px] text-right">{sale.customerName}</span>
          </div>
          {sale.customerPhone && (
            <div className="flex justify-between">
              <span>PHONE:</span>
              <span>{sale.customerPhone}</span>
            </div>
          )}
          {sale.customerKraPin && (
            <div className="flex justify-between font-bold">
              <span>BUYER PIN:</span>
              <span>{sale.customerKraPin}</span>
            </div>
          )}
          {sale.source === 'ONLINE' && sale.deliveryArea && (
            <div className="flex justify-between">
              <span>FULFIL:</span>
              <span className="truncate max-w-[145px] text-right">{sale.deliveryArea}</span>
            </div>
          )}
        </div>

        <div className="my-2 border-t border-dashed border-black" />

        {/* Itemized Lines */}
        <div className="space-y-1.5 text-[10px]">
          <div className="flex justify-between font-bold">
            <span>ITEM / SCHOOL / SIZE</span>
            <span>TOTAL</span>
          </div>
          {sale.lines.map((line, idx) => (
            <div key={`${line.sku}-${idx}`} className="border-b border-dotted border-slate-300 pb-1">
              <p className="font-semibold">
                {line.schoolName} ({line.gender})
              </p>
              <p>
                {line.itemName} [{line.size}]
                {line.embroideryFeeKes > 0 ? ' +Embroidery' : ''}
              </p>
              <div className="flex justify-between">
                <span>
                  {line.quantity} x {formatKes(line.unitPriceKes + line.embroideryFeeKes)} (
                  {line.taxRateType})
                </span>
                <span className="font-bold tabular-nums">{formatKes(line.lineTotalKes)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="my-2 border-t border-dashed border-black" />

        {/* Totals & Tax Breakdown */}
        <div className="space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span>SUBTOTAL:</span>
            <span className="tabular-nums">{formatKes(sale.subtotalKes)}</span>
          </div>
          {sale.embroideryTotalKes > 0 && (
            <div className="flex justify-between">
              <span>EMBROIDERY ADD-ON:</span>
              <span className="tabular-nums">{formatKes(sale.embroideryTotalKes)}</span>
            </div>
          )}
          {sale.deliveryFeeKes > 0 && (
            <div className="flex justify-between">
              <span>BODA DELIVERY:</span>
              <span className="tabular-nums">{formatKes(sale.deliveryFeeKes)}</span>
            </div>
          )}
          {sale.discountKes > 0 && (
            <div className="flex justify-between">
              <span>DISCOUNT:</span>
              <span className="tabular-nums">-{formatKes(sale.discountKes)}</span>
            </div>
          )}

          {sale.taxObligation === 'VAT_16' ? (
            <>
              <div className="flex justify-between">
                <span>TAXABLE AMT (B 16%):</span>
                <span className="tabular-nums">KES {sale.taxableAmountKes.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>VAT 16%:</span>
                <span className="tabular-nums">KES {sale.vatAmountKes.toFixed(2)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between">
              <span>TAX CATEGORY (D):</span>
              <span>NON-VAT / EXEMPT</span>
            </div>
          )}

          <div className="my-1 border-t border-black pt-1 flex justify-between text-[12px] font-bold">
            <span>TOTAL PAID:</span>
            <span className="tabular-nums">{formatKes(sale.totalAmountKes)}</span>
          </div>

          <div className="flex justify-between">
            <span>PAYMENT MODE:</span>
            <span className="font-bold">{sale.paymentMethod}</span>
          </div>
          <div className="flex justify-between">
            <span>REF / CODE:</span>
            <span className="truncate max-w-[140px] text-right">{sale.paymentRef}</span>
          </div>
          {sale.paymentMethod === 'CASH' && sale.cashTenderedKes !== undefined && (
            <>
              <div className="flex justify-between">
                <span>TENDERED:</span>
                <span className="tabular-nums">{formatKes(sale.cashTenderedKes)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>CHANGE DUE:</span>
                <span className="tabular-nums">{formatKes(sale.changeDueKes || 0)}</span>
              </div>
            </>
          )}
          {sale.paymentMethod === 'SPLIT' && sale.splitDetails && (
            <div className="flex justify-between">
              <span>SPLIT:</span>
              <span>
                Cash {formatKes(sale.splitDetails.cashKes)} + M-Pesa{' '}
                {formatKes(sale.splitDetails.mpesaKes)}
              </span>
            </div>
          )}
        </div>

        <div className="my-2 border-t border-dashed border-black" />

        {/* KRA eTIMS Control Unit Metadata & QR */}
        <div className="space-y-1 text-center text-[9.5px]">
          <p className="font-bold">KRA eTIMS FISCAL RECEIPT</p>
          {sale.etimsStatus === 'SYNCED' ? (
            <>
              <p>CU Invoice No: {sale.kraControlUnitInvoiceNumber}</p>
              <p>SCU ID: {sale.kraScuId || taxConfig.deviceSerial}</p>
              <p className="break-all">Intrl Data: {sale.kraInternalData}</p>
              <p className="break-all">Sign: {sale.kraReceiptSignature}</p>
            </>
          ) : (
            <p className="border border-black p-1 font-bold">
              PROVISIONAL RECEIPT — PENDING KRA eTIMS SYNC (VSCU QUEUED)
            </p>
          )}

          {qrDataUrl && (
            <div className="my-2 flex flex-col items-center">
              <img
                src={qrDataUrl}
                alt="KRA eTIMS Verification QR Code"
                className="h-24 w-24 border border-slate-200 p-0.5"
              />
              <span className="mt-0.5 text-[8.5px]">Scan to verify on KRA eTIMS</span>
            </div>
          )}

          <p className="mt-1.5 border-t border-dashed border-black pt-1.5 text-[9px] leading-tight">
            Unworn items with original tags exchangeable within 7 days at Banana Hill shop with
            this receipt. Thank you for dressing to inspire success!
          </p>
        </div>
        </div>
      </div>
    </div>
  );

  if (!modal) {
    return receiptBody;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Thermal Receipt ${sale.receiptNumber}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2 print:hidden">
          <Receipt className="h-4 w-4 text-[#0B1B42]" />
          <span className="font-display text-base font-semibold text-slate-900">
            Fiscal Receipt {sale.receiptNumber}
          </span>
        </div>
        {receiptBody}
      </div>
    </div>
  );
}
