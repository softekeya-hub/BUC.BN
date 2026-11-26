export type UniformAngle = 'front' | 'side' | 'back';

export type SchoolLevel = 'Primary & Junior School (CBC)' | 'Senior / High Schools';

export type RegionTag =
  | 'Banana Hill & Ruaka'
  | 'Muchatha & Ndenderu'
  | 'Kiambaa & Limuru Rd';

export type GenderType = 'Mixed' | 'Boys' | 'Girls';

export type StudentGender = 'Boys' | 'Girls';

export type SizeCategory = 'garment' | 'bottom' | 'shoe' | 'onesize';

export interface AngleDetails {
  front: string;
  side: string;
  back: string;
}

export interface UniformItem {
  id: string;
  name: string;
  category: 'Top' | 'Bottom' | 'Knitwear' | 'Blazer' | 'Tie' | 'Socks' | 'Shoes' | 'Games / PE';
  priceKes: number;
  sizeType: SizeCategory;
  defaultInclude: boolean;
  note?: string;
  angleNotes: AngleDetails;
}

export interface SchoolColors {
  primaryHex: string;
  primaryName: string;
  shirtHex: string;
  shirtName: string;
  bottomHex: string;
  bottomName: string;
  knitHex: string;
  knitName: string;
  tieHex: string;
  tieAccentHex: string;
  hasBlazer?: boolean;
}

export interface School {
  id: string;
  number: number;
  name: string;
  location: string;
  regionTag: RegionTag;
  level: SchoolLevel;
  genderType: GenderType;
  colors: SchoolColors;
  boysKit: UniformItem[];
  girlsKit: UniformItem[];
}

export interface CartItem {
  key: string; // schoolId + gender + itemId + size
  schoolId: string;
  schoolName: string;
  gender: StudentGender;
  itemId: string;
  itemName: string;
  category: UniformItem['category'];
  size: string;
  quantity: number;
  unitPriceKes: number;
  angleNotes: AngleDetails;
}

export type FulfilmentMethod = 'pickup' | 'boda';
export type PaymentMethod = 'mpesa' | 'card' | 'whatsapp';

export interface MpesaTransactionRecord {
  transactionId: string;
  orderId: string;
  userId: string;
  customerName: string;
  customerEmail?: string;
  merchantRequestId: string;
  checkoutRequestId: string;
  phoneNumber: string;
  amountKes: number;
  accountReference: string;
  transactionDesc: string;
  fulfilmentMethod: FulfilmentMethod;
  deliveryArea: string;
  paymentMethod: PaymentMethod;
  itemsSummary: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  resultCode: number;
  resultDesc: string;
  mpesaReceiptNumber?: string;
  transactionTimestamp?: string;
  mode: 'sandbox_daraja' | 'live_daraja';
  createdAt: string;
  updatedAt: string;
}

// ==========================================
// POS, Inventory & KRA eTIMS Fiscal Types
// ==========================================

export type SaleSource = 'ONLINE' | 'POS_WALKIN';
export type PosPaymentMethod = 'CASH' | 'MPESA' | 'CARD' | 'SPLIT' | 'WHATSAPP';
export type TaxObligationMode = 'VAT_16' | 'NON_VAT';
export type KraTaxRateType = 'B' | 'A' | 'D';
export type EtimsSyncStatus = 'SYNCED' | 'PENDING_ETIMS_SYNC' | 'FAILED';
export type PackingStatus = 'PENDING_PACK' | 'PACKED' | 'DISPATCHED';

export interface InventorySkuItem {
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
  stockQty: number;
  reorderLevel: number;
  updatedAt: string;
}

export interface FiscalSaleLine {
  sku: string;
  barcode: string;
  itemCode: string;
  itemClassCode: string;
  schoolId: string;
  schoolName: string;
  gender: StudentGender;
  itemId: string;
  itemName: string;
  category: UniformItem['category'];
  size: string;
  quantity: number;
  unitPriceKes: number;
  embroideryFeeKes: number;
  lineTotalKes: number;
  taxRateType: KraTaxRateType;
  taxableAmountKes: number;
  vatAmountKes: number;
}

export interface KraEtimsItemPayload {
  itemSeq: number;
  itemCd: string;
  itemClsCd: string;
  itemNm: string;
  bcd: string;
  pkgUnitCd: string;
  pkg: number;
  qtyUnitCd: string;
  qty: number;
  prc: number;
  splyAmt: number;
  dcRt: number;
  dcAmt: number;
  taxTyCd: KraTaxRateType;
  taxblAmt: number;
  taxAmt: number;
  totAmt: number;
}

export interface KraEtimsPayload {
  tin: string;
  bhfId: string;
  invcNo: number;
  orgInvcNo: number;
  custTin: string | null;
  custNm: string;
  salesTyCd: 'N';
  rcptTyCd: 'S';
  pmtTyCd: '01' | '02' | '05' | '06';
  salesSttsCd: '02';
  cfmDt: string;
  salesDt: string;
  totItemCnt: number;
  taxblAmtA: number;
  taxblAmtB: number;
  taxblAmtD: number;
  taxRtB: number;
  taxAmtB: number;
  totTaxblAmt: number;
  totTaxAmt: number;
  totAmt: number;
  remark: string;
  itemList: KraEtimsItemPayload[];
}

export interface FiscalSaleRecord {
  saleId: string;
  receiptNumber: string;
  fiscalInvoiceNumber: number;
  source: SaleSource;
  linkedOrderId?: string;
  userId: string;
  cashierName: string;
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
  customerKraPin?: string;
  fulfilmentMethod?: FulfilmentMethod;
  deliveryArea?: string;
  packingStatus?: PackingStatus;
  printedCount: number;
  paymentMethod: PosPaymentMethod;
  paymentRef: string;
  cashTenderedKes?: number;
  changeDueKes?: number;
  splitDetails?: {
    cashKes: number;
    mpesaKes: number;
    mpesaRef?: string;
  };
  discountKes: number;
  embroideryTotalKes: number;
  deliveryFeeKes: number;
  subtotalKes: number;
  taxableAmountKes: number;
  vatAmountKes: number;
  totalAmountKes: number;
  taxObligation: TaxObligationMode;
  itemsSummary: string;
  lines: FiscalSaleLine[];
  etimsStatus: EtimsSyncStatus;
  etimsMode: 'sandbox_vscu' | 'live_oscu';
  etimsError?: string;
  etimsPayload: KraEtimsPayload;
  kraControlUnitInvoiceNumber?: string;
  kraInternalData?: string;
  kraReceiptSignature?: string;
  kraScuId?: string;
  kraVerificationUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyZReportRow {
  date: string;
  totalSalesCount: number;
  walkInCount: number;
  onlineCount: number;
  cashTotalKes: number;
  mpesaTotalKes: number;
  cardTotalKes: number;
  splitTotalKes: number;
  whatsappTotalKes: number;
  taxableTotalKes: number;
  vatTotalKes: number;
  grossTotalKes: number;
  syncedCount: number;
  pendingCount: number;
  failedCount: number;
}

export interface ShopTaxConfig {
  taxpayerPin: string;
  shopName: string;
  branchId: string;
  branchName: string;
  address: string;
  phone: string;
  tillNumber: string;
  paybillNumber?: string;
  paybillAccount?: string;
  paybillBusinessName?: string;
  deviceSerial: string;
  taxObligation: TaxObligationMode;
  etimsMode?: 'sandbox_vscu' | 'live_oscu';
}
