import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  buildSkuCode,
  generateInitialInventorySeed,
} from '../data/inventoryUtils';
import type {
  DailyZReportRow,
  FiscalSaleLine,
  FiscalSaleRecord,
  InventorySkuItem,
  KraEtimsPayload,
  KraTaxRateType,
  PackingStatus,
  PosPaymentMethod,
  SaleSource,
  ShopTaxConfig,
  StudentGender,
  TaxObligationMode,
  UniformItem,
} from '../types/uniform';
import { SCHOOLS } from '../data/schools';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json');
const ETIMS_FILE = path.join(DATA_DIR, 'etims_ledger.json');
const POS_AUTH_FILE = path.join(DATA_DIR, 'pos_auth.json');

export const STAFF_ADMIN_EMAIL = 'softekeya@gmail.com';

// Ephemeral in-memory signing secret for staff Bearer tokens if POS_SESSION_SECRET env is unset
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);

function getSessionSigningKey(): Buffer {
  if (process.env.POS_SESSION_SECRET && process.env.POS_SESSION_SECRET.length >= 16) {
    return Buffer.from(process.env.POS_SESSION_SECRET, 'utf8');
  }
  return EPHEMERAL_SESSION_SECRET;
}

export interface StaffSessionClaims {
  sub: string;
  name: string;
  email: string;
  role: 'cashier' | 'admin';
  authMethod: 'google_firebase' | 'staff_passcode';
  iat: number;
  exp: number;
}

export function issueStaffSessionToken(
  claims: Omit<StaffSessionClaims, 'iat' | 'exp'>
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullClaims: StaffSessionClaims = {
    ...claims,
    iat: nowSec,
    exp: nowSec + 12 * 3600,
  };
  const payloadB64 = Buffer.from(JSON.stringify(fullClaims), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyStaffSessionToken(token: string): StaffSessionClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSessionSigningKey())
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const claims = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as StaffSessionClaims;
    if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

interface PosAuthStore {
  passcodeSalt?: string;
  passcodeHash?: string;
  claimedAt?: string;
  claimedBy?: string;
}

function readPosAuthStore(): PosAuthStore {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(POS_AUTH_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(POS_AUTH_FILE, 'utf8')) as PosAuthStore;
  } catch {
    return {};
  }
}

function writePosAuthStore(store: PosAuthStore): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${POS_AUTH_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, POS_AUTH_FILE);
}

export function getPosAuthStatus(): {
  hasEnvPasscode: boolean;
  hasClaimedPasscode: boolean;
  requiresFirstRunClaim: boolean;
} {
  const envPass = Boolean(process.env.STAFF_POS_PASSCODE && process.env.STAFF_POS_PASSCODE.trim());
  const store = readPosAuthStore();
  const hasClaimed = Boolean(store.passcodeHash && store.passcodeSalt);
  return {
    hasEnvPasscode: envPass,
    hasClaimedPasscode: hasClaimed,
    requiresFirstRunClaim: !envPass && !hasClaimed,
  };
}

export function claimFirstRunStaffPasscode(
  passcode: string,
  cashierName: string
): { ok: boolean; error?: string } {
  const status = getPosAuthStatus();
  if (status.hasEnvPasscode) {
    return {
      ok: false,
      error: 'Staff POS passcode is managed via server environment configuration.',
    };
  }
  if (status.hasClaimedPasscode) {
    return { ok: false, error: 'Staff passcode has already been claimed on this terminal.' };
  }
  const clean = passcode.trim();
  if (clean.length < 4 || clean.length > 32) {
    return { ok: false, error: 'Passcode must be between 4 and 32 characters.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(clean, salt, 64).toString('hex');
  writePosAuthStore({
    passcodeSalt: salt,
    passcodeHash: hash,
    claimedAt: new Date().toISOString(),
    claimedBy: cashierName.slice(0, 80) || 'Banana Hill Cashier',
  });
  return { ok: true };
}

export function updateStaffPasscodeByOwner(
  newPasscode: string,
  updatedBy: string
): { ok: boolean; error?: string } {
  const status = getPosAuthStatus();
  if (status.hasEnvPasscode) {
    return {
      ok: false,
      error: 'Shop PIN is locked by server configuration (STAFF_POS_PASSCODE).',
    };
  }
  const clean = newPasscode.trim();
  if (clean.length < 4 || clean.length > 32) {
    return { ok: false, error: 'Shop PIN must be between 4 and 32 characters.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(clean, salt, 64).toString('hex');
  writePosAuthStore({
    passcodeSalt: salt,
    passcodeHash: hash,
    claimedAt: new Date().toISOString(),
    claimedBy: updatedBy.slice(0, 80) || 'Shop Owner',
  });
  return { ok: true };
}

export function verifyStaffPasscode(passcode: string): boolean {
  const clean = passcode.trim();
  if (!clean) return false;

  const envPass = process.env.STAFF_POS_PASSCODE?.trim();
  if (envPass) {
    const a = Buffer.from(clean, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  const store = readPosAuthStore();
  if (!store.passcodeHash || !store.passcodeSalt) return false;
  const computed = crypto.scryptSync(clean, store.passcodeSalt, 64);
  const expected = Buffer.from(store.passcodeHash, 'hex');
  return computed.length === expected.length && crypto.timingSafeEqual(computed, expected);
}

// Cache Google's public Firebase x509 certs for RS256 ID token verification
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  try {
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) {
      if (cachedCerts) return cachedCerts.certs;
      throw new Error('Failed to fetch Firebase public signing certificates.');
    }
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
    const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
    cachedCerts = { certs, expiresAt: now + maxAgeMs };
    return certs;
  } catch (err) {
    if (cachedCerts) return cachedCerts.certs;
    throw err;
  }
}

export async function verifyFirebaseUserIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{ uid: string; email: string; name: string } | null> {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    let certs = await getFirebasePublicCerts();
    let cert = certs[header.kid];
    if (!cert) {
      certs = await getFirebasePublicCerts(true);
      cert = certs[header.kid];
    }
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const isValidSig = verifier.verify(cert, Buffer.from(sigB64, 'base64url'));
    if (!isValidSig) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== expectedProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
    if (!payload.sub || !payload.exp || payload.exp < nowSec) return null;
    if (!payload.email_verified || typeof payload.email !== 'string' || !payload.email.trim()) {
      return null;
    }

    return {
      uid: payload.sub,
      email: payload.email.trim(),
      name: payload.name || 'Verified Customer',
    };
  } catch {
    return null;
  }
}

export async function verifyFirebaseStaffIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{ uid: string; email: string; name: string } | null> {
  const verified = await verifyFirebaseUserIdToken(idToken, expectedProjectId);
  if (!verified || verified.email !== STAFF_ADMIN_EMAIL) return null;
  return {
    uid: verified.uid,
    email: verified.email,
    name: verified.name === 'Verified Customer' ? 'Banana Hill Shop Admin' : verified.name,
  };
}

// ==========================================
// Unified Inventory Persistence
// ==========================================

interface InventoryStore {
  items: InventorySkuItem[];
  updatedAt: string;
}

function readInventoryStore(): InventoryStore {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(INVENTORY_FILE)) {
    const seeded: InventoryStore = {
      items: generateInitialInventorySeed(),
      updatedAt: new Date().toISOString(),
    };
    writeInventoryStore(seeded);
    return seeded;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(INVENTORY_FILE, 'utf8')) as InventoryStore;
    if (!Array.isArray(raw.items) || raw.items.length === 0) {
      const seeded: InventoryStore = {
        items: generateInitialInventorySeed(),
        updatedAt: new Date().toISOString(),
      };
      writeInventoryStore(seeded);
      return seeded;
    }
    return raw;
  } catch {
    const seeded: InventoryStore = {
      items: generateInitialInventorySeed(),
      updatedAt: new Date().toISOString(),
    };
    writeInventoryStore(seeded);
    return seeded;
  }
}

function writeInventoryStore(store: InventoryStore): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${INVENTORY_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, INVENTORY_FILE);
}

export function getAllInventory(filters?: {
  schoolId?: string;
  gender?: string;
  category?: string;
  search?: string;
}): InventorySkuItem[] {
  const store = readInventoryStore();
  let items = store.items;
  if (filters?.schoolId) {
    items = items.filter((i) => i.schoolId === filters.schoolId);
  }
  if (filters?.gender === 'Boys' || filters?.gender === 'Girls') {
    items = items.filter((i) => i.gender === filters.gender);
  }
  if (filters?.category && filters.category !== 'All') {
    items = items.filter((i) => i.category === filters.category);
  }
  if (filters?.search) {
    const q = filters.search.trim().toLowerCase();
    items = items.filter(
      (i) =>
        i.sku.toLowerCase().includes(q) ||
        i.barcode.toLowerCase().includes(q) ||
        i.itemName.toLowerCase().includes(q) ||
        i.schoolName.toLowerCase().includes(q) ||
        i.size.toLowerCase().includes(q)
    );
  }
  return items;
}

export function findInventoryByBarcodeOrSku(code: string): InventorySkuItem | null {
  const clean = code.trim().toLowerCase();
  if (!clean) return null;
  const store = readInventoryStore();
  return (
    store.items.find(
      (i) => i.barcode.toLowerCase() === clean || i.sku.toLowerCase() === clean
    ) || null
  );
}

export function adjustInventoryStock(sku: string, delta: number): InventorySkuItem | null {
  const store = readInventoryStore();
  const idx = store.items.findIndex((i) => i.sku === sku);
  if (idx === -1) return null;
  const nextQty = Math.max(0, Math.min(9999, store.items[idx].stockQty + Math.round(delta)));
  store.items[idx] = {
    ...store.items[idx],
    stockQty: nextQty,
    updatedAt: new Date().toISOString(),
  };
  store.updatedAt = new Date().toISOString();
  writeInventoryStore(store);
  return store.items[idx];
}

export function setInventoryStock(sku: string, exactQty: number): InventorySkuItem | null {
  const store = readInventoryStore();
  const idx = store.items.findIndex((i) => i.sku === sku);
  if (idx === -1) return null;
  const nextQty = Math.max(0, Math.min(9999, Math.round(exactQty)));
  store.items[idx] = {
    ...store.items[idx],
    stockQty: nextQty,
    updatedAt: new Date().toISOString(),
  };
  store.updatedAt = new Date().toISOString();
  writeInventoryStore(store);
  return store.items[idx];
}

// ==========================================
// eTIMS Fiscalization Ledger & Engine
// ==========================================

interface EtimsLedgerStore {
  nextInvoiceNumber: number;
  taxObligation: TaxObligationMode;
  sales: FiscalSaleRecord[];
}

function readEtimsLedger(): EtimsLedgerStore {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const defaultObligation: TaxObligationMode =
    process.env.KRA_TAX_OBLIGATION === 'NON_VAT' ? 'NON_VAT' : 'VAT_16';
  if (!fs.existsSync(ETIMS_FILE)) {
    const init: EtimsLedgerStore = {
      nextInvoiceNumber: 1001,
      taxObligation: defaultObligation,
      sales: [],
    };
    writeEtimsLedger(init);
    return init;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(ETIMS_FILE, 'utf8')) as EtimsLedgerStore;
    return {
      nextInvoiceNumber: parsed.nextInvoiceNumber || 1001,
      taxObligation: parsed.taxObligation || defaultObligation,
      sales: Array.isArray(parsed.sales) ? parsed.sales : [],
    };
  } catch {
    return {
      nextInvoiceNumber: 1001,
      taxObligation: defaultObligation,
      sales: [],
    };
  }
}

function writeEtimsLedger(store: EtimsLedgerStore): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${ETIMS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, ETIMS_FILE);
}

export function getShopTaxConfig(): ShopTaxConfig {
  const ledger = readEtimsLedger();
  const paybillNumber = process.env.MPESA_PAYBILL_NUMBER || '222111';
  const paybillAccount = process.env.MPESA_PAYBILL_ACCOUNT || '446699';
  const paybillBusinessName =
    process.env.MPESA_PAYBILL_BUSINESS_NAME || 'BRIGHT FUTURES ATTIRE LTD';
  return {
    taxpayerPin: process.env.KRA_TAXPAYER_PIN || 'P051234567X',
    shopName: 'BANANA UNIFORM CENTRE',
    branchId: process.env.KRA_BRANCH_ID || '00',
    branchName: 'Banana Hill Flagship Shop',
    address: 'Banana Hill, along Ruaka–Limuru Rd, Kiambu',
    phone: '+254 703 919406 / 0721 476 461',
    tillNumber: process.env.MPESA_TILL_NUMBER || `${paybillNumber} (Acc ${paybillAccount})`,
    paybillNumber,
    paybillAccount,
    paybillBusinessName,
    deviceSerial: process.env.KRA_DEVICE_SERIAL || 'KRA-VSCU-BHC-001',
    taxObligation: ledger.taxObligation,
    etimsMode:
      process.env.KRA_ETIMS_MODE === 'live' &&
      Boolean(process.env.KRA_ETIMS_BASE_URL?.trim()) &&
      Boolean(process.env.KRA_CMC_KEY?.trim())
        ? 'live_oscu'
        : 'sandbox_vscu',
  };
}

export function updateShopTaxObligation(mode: TaxObligationMode): ShopTaxConfig {
  const ledger = readEtimsLedger();
  ledger.taxObligation = mode === 'NON_VAT' ? 'NON_VAT' : 'VAT_16';
  writeEtimsLedger(ledger);
  return getShopTaxConfig();
}

export function isValidKraPin(pin: string): boolean {
  return /^[AP]\d{9}[A-Z]$/.test(pin.trim().toUpperCase());
}

function formatKraDateTime(date = new Date()): { cfmDt: string; salesDt: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return {
    cfmDt: `${y}${m}${d}${hh}${mm}${ss}`,
    salesDt: `${y}${m}${d}`,
  };
}

function mapKraPaymentCode(method: PosPaymentMethod): '01' | '02' | '05' | '06' {
  switch (method) {
    case 'CASH':
      return '01';
    case 'CARD':
      return '02';
    case 'MPESA':
    case 'WHATSAPP':
      return '05';
    case 'SPLIT':
      return '06';
  }
}

function getItemClassCode(category: UniformItem['category']): string {
  switch (category) {
    case 'Shoes':
      return '53111600'; // Leather footwear
    case 'Socks':
      return '53102402'; // Hosiery & socks
    case 'Tie':
      return '53102502'; // Ties & accessories
    case 'Games / PE':
      return '53102900'; // Sportswear
    default:
      return '53102700'; // School uniforms
  }
}

export interface SaleLineInput {
  sku?: string;
  schoolId: string;
  schoolName?: string;
  gender: StudentGender;
  itemId: string;
  itemName?: string;
  category?: UniformItem['category'];
  size: string;
  quantity: number;
  unitPriceKes?: number;
  embroidery?: boolean;
}

export interface CreateFiscalizedSaleInput {
  source: SaleSource;
  linkedOrderId?: string;
  userId?: string;
  cashierName: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerKraPin?: string;
  fulfilmentMethod?: 'pickup' | 'boda';
  deliveryArea?: string;
  paymentMethod: PosPaymentMethod;
  paymentRef?: string;
  cashTenderedKes?: number;
  splitDetails?: {
    cashKes: number;
    mpesaKes: number;
    mpesaRef?: string;
  };
  discountKes?: number;
  deliveryFeeKes?: number;
  itemsSummaryFallback?: string;
  fallbackTotalKes?: number;
  lines: SaleLineInput[];
  simulateOffline?: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function generateKraReceiptSignature(payload: KraEtimsPayload): {
  cuInvoiceNumber: string;
  internalData: string;
  receiptSignature: string;
  scuId: string;
  verificationUrl: string;
} {
  const scuId = process.env.KRA_DEVICE_SERIAL || 'KRA-VSCU-BHC-001';
  const cuInvoiceNumber = `01000${String(payload.invcNo).padStart(7, '0')}`;
  const digest = crypto
    .createHash('sha256')
    .update(`${payload.tin}|${payload.bhfId}|${cuInvoiceNumber}|${payload.totAmt}|${payload.cfmDt}`)
    .digest('hex')
    .toUpperCase();
  const internalData = `${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}`;
  const receiptSignature = `${digest.slice(16, 20)}-${digest.slice(20, 24)}-${digest.slice(24, 28)}-${digest.slice(28, 32)}`;
  const qrData = `${payload.tin}${payload.bhfId}${cuInvoiceNumber}`;
  const verificationUrl = `https://etims.kra.go.ke/common/link/etims/receipt/indexEtimsReceiptData?Data=${qrData}`;
  return {
    cuInvoiceNumber,
    internalData,
    receiptSignature,
    scuId,
    verificationUrl,
  };
}

async function dispatchToKraEtimsApi(
  payload: KraEtimsPayload,
  simulateOffline = false
): Promise<{
  ok: boolean;
  mode: 'sandbox_vscu' | 'live_oscu';
  error?: string;
  metadata?: ReturnType<typeof generateKraReceiptSignature>;
}> {
  if (simulateOffline) {
    return {
      ok: false,
      mode: 'sandbox_vscu',
      error: 'Terminal offline (VSCU Queue Mode) — invoice queued for automatic batch sync.',
    };
  }

  const baseUrl = process.env.KRA_ETIMS_BASE_URL?.trim();
  const cmcKey = process.env.KRA_CMC_KEY?.trim();

  if (process.env.KRA_ETIMS_MODE === 'live' && baseUrl && cmcKey) {
    try {
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/trnsSales/saveSales`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          tin: payload.tin,
          bhfId: payload.bhfId,
          cmcKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        return {
          ok: false,
          mode: 'live_oscu',
          error: `KRA OSCU returned HTTP ${response.status}. Queued for retry.`,
        };
      }
      const data = (await response.json()) as {
        resultCd?: string;
        resultMsg?: string;
        data?: {
          rcptNo?: number;
          intrlData?: string;
          rcptSign?: string;
          sdcId?: string;
        };
      };
      if (data.resultCd && data.resultCd !== '000') {
        return {
          ok: false,
          mode: 'live_oscu',
          error: data.resultMsg || `KRA OSCU resultCd ${data.resultCd}`,
        };
      }
      const fallback = generateKraReceiptSignature(payload);
      return {
        ok: true,
        mode: 'live_oscu',
        metadata: {
          cuInvoiceNumber: data.data?.rcptNo
            ? String(data.data.rcptNo)
            : fallback.cuInvoiceNumber,
          internalData: data.data?.intrlData || fallback.internalData,
          receiptSignature: data.data?.rcptSign || fallback.receiptSignature,
          scuId: data.data?.sdcId || fallback.scuId,
          verificationUrl: fallback.verificationUrl,
        },
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'live_oscu',
        error:
          err instanceof Error
            ? `Connectivity drop (${err.message}) — queued in VSCU.`
            : 'KRA OSCU unreachable — queued in VSCU.',
      };
    }
  }

  // Faithful KRA VSCU/OSCU Sandbox Fiscalization
  return {
    ok: true,
    mode: 'sandbox_vscu',
    metadata: generateKraReceiptSignature(payload),
  };
}

export async function createFiscalizedSale(
  input: CreateFiscalizedSaleInput
): Promise<FiscalSaleRecord> {
  const inventoryStore = readInventoryStore();
  const ledger = readEtimsLedger();
  const taxConfig = getShopTaxConfig();

  const taxRateType: KraTaxRateType = ledger.taxObligation === 'VAT_16' ? 'B' : 'D';
  const vatDivisor = taxRateType === 'B' ? 1.16 : 1;

  // Idempotency guard if linkedOrderId already fiscalized
  if (input.linkedOrderId) {
    const existing = ledger.sales.find((s) => s.linkedOrderId === input.linkedOrderId);
    if (existing) return existing;
  }

  const normalizedLines: FiscalSaleLine[] = [];
  let rawLinesSubtotal = 0;
  let embroideryTotal = 0;

  for (const rawLine of input.lines) {
    const qty = Math.max(1, Math.min(50, Math.round(Number(rawLine.quantity) || 1)));
    const sku =
      rawLine.sku ||
      buildSkuCode(rawLine.schoolId, rawLine.gender, rawLine.itemId, rawLine.size);

    const invIdx = inventoryStore.items.findIndex(
      (it) =>
        it.sku === sku ||
        (it.schoolId === rawLine.schoolId &&
          it.gender === rawLine.gender &&
          it.itemId === rawLine.itemId &&
          it.size === rawLine.size)
    );

    const school = SCHOOLS.find((s) => s.id === rawLine.schoolId);
    const catalogKit = school
      ? rawLine.gender === 'Boys'
        ? school.boysKit
        : school.girlsKit
      : [];
    const catalogItem = catalogKit.find((k) => k.id === rawLine.itemId);

    const invItem = invIdx !== -1 ? inventoryStore.items[invIdx] : undefined;
    const unitPrice = Math.max(
      1,
      Math.round(invItem?.unitPriceKes ?? catalogItem?.priceKes ?? rawLine.unitPriceKes ?? 500)
    );
    const embroideryPerUnit = rawLine.embroidery ? 150 : 0;
    const lineGross = (unitPrice + embroideryPerUnit) * qty;
    const lineTaxable = round2(lineGross / vatDivisor);
    const lineVat = round2(lineGross - lineTaxable);

    if (invIdx !== -1) {
      inventoryStore.items[invIdx] = {
        ...inventoryStore.items[invIdx],
        stockQty: Math.max(0, inventoryStore.items[invIdx].stockQty - qty),
        updatedAt: new Date().toISOString(),
      };
    }

    rawLinesSubtotal += unitPrice * qty;
    embroideryTotal += embroideryPerUnit * qty;

    normalizedLines.push({
      sku: invItem?.sku || sku,
      barcode: invItem?.barcode || `6160000000000`,
      itemCode: `KE2NTXU${String(normalizedLines.length + 1).padStart(4, '0')}`,
      itemClassCode: getItemClassCode(
        invItem?.category || catalogItem?.category || rawLine.category || 'Top'
      ),
      schoolId: rawLine.schoolId,
      schoolName: invItem?.schoolName || school?.name || rawLine.schoolName || 'School Uniform',
      gender: rawLine.gender,
      itemId: rawLine.itemId,
      itemName: invItem?.itemName || catalogItem?.name || rawLine.itemName || 'Uniform Item',
      category: invItem?.category || catalogItem?.category || rawLine.category || 'Top',
      size: rawLine.size || 'Standard',
      quantity: qty,
      unitPriceKes: unitPrice,
      embroideryFeeKes: embroideryPerUnit,
      lineTotalKes: lineGross,
      taxRateType,
      taxableAmountKes: lineTaxable,
      vatAmountKes: lineVat,
    });
  }

  // Fallback synthetic line when legacy online payload has summary text only
  if (normalizedLines.length === 0) {
    const gross = Math.max(1, Math.round(Number(input.fallbackTotalKes || 0)));
    const taxable = round2(gross / vatDivisor);
    const vat = round2(gross - taxable);
    rawLinesSubtotal = gross;
    normalizedLines.push({
      sku: 'BUC-KIT-BUNDLE',
      barcode: '6160000000017',
      itemCode: 'KE2NTXU0001',
      itemClassCode: '53102700',
      schoolId: 'karuri-high',
      schoolName: 'School Uniform Bundle',
      gender: 'Boys',
      itemId: 'bundle',
      itemName: (input.itemsSummaryFallback || 'Uniform Kit Bundle').slice(0, 120),
      category: 'Top',
      size: 'Assorted',
      quantity: 1,
      unitPriceKes: gross,
      embroideryFeeKes: 0,
      lineTotalKes: gross,
      taxRateType,
      taxableAmountKes: taxable,
      vatAmountKes: vat,
    });
  }

  // Persist inventory deduction atomically
  inventoryStore.updatedAt = new Date().toISOString();
  writeInventoryStore(inventoryStore);

  const deliveryFeeKes = Math.max(0, Math.round(Number(input.deliveryFeeKes || 0)));
  const grossBeforeDiscount = rawLinesSubtotal + embroideryTotal + deliveryFeeKes;
  const discountKes = Math.min(
    Math.max(0, Math.round(Number(input.discountKes || 0))),
    Math.max(0, grossBeforeDiscount - 1)
  );
  const totalAmountKes = Math.max(1, grossBeforeDiscount - discountKes);

  // Add Boda delivery as a line item on KRA invoice if applicable
  if (deliveryFeeKes > 0) {
    const delTaxable = round2(deliveryFeeKes / vatDivisor);
    const delVat = round2(deliveryFeeKes - delTaxable);
    normalizedLines.push({
      sku: 'BUC-DELIV-BODA',
      barcode: '6160000000994',
      itemCode: `KE2NTXU${String(normalizedLines.length + 1).padStart(4, '0')}`,
      itemClassCode: '78102200',
      schoolId: 'delivery',
      schoolName: 'Banana Hill Dispatch',
      gender: 'Boys',
      itemId: 'boda-delivery',
      itemName: `Same-Day Boda Rider (${input.deliveryArea || 'Kiambu'})`,
      category: 'Games / PE',
      size: 'Standard',
      quantity: 1,
      unitPriceKes: deliveryFeeKes,
      embroideryFeeKes: 0,
      lineTotalKes: deliveryFeeKes,
      taxRateType,
      taxableAmountKes: delTaxable,
      vatAmountKes: delVat,
    });
  }

  const taxableAmountKes = round2(totalAmountKes / vatDivisor);
  const vatAmountKes = round2(totalAmountKes - taxableAmountKes);

  const invoiceNumber = ledger.nextInvoiceNumber++;
  const receiptNumber = `BUC-${new Date().getFullYear()}-${String(invoiceNumber).padStart(5, '0')}`;
  const cleanKraPin =
    input.customerKraPin && isValidKraPin(input.customerKraPin)
      ? input.customerKraPin.trim().toUpperCase()
      : undefined;

  const { cfmDt, salesDt } = formatKraDateTime();
  const etimsPayload: KraEtimsPayload = {
    tin: taxConfig.taxpayerPin,
    bhfId: taxConfig.branchId,
    invcNo: invoiceNumber,
    orgInvcNo: 0,
    custTin: cleanKraPin || null,
    custNm: (input.customerName || 'Walk-In Parent').slice(0, 60),
    salesTyCd: 'N',
    rcptTyCd: 'S',
    pmtTyCd: mapKraPaymentCode(input.paymentMethod),
    salesSttsCd: '02',
    cfmDt,
    salesDt,
    totItemCnt: normalizedLines.length,
    taxblAmtA: 0,
    taxblAmtB: taxRateType === 'B' ? taxableAmountKes : 0,
    taxblAmtD: taxRateType === 'D' ? taxableAmountKes : 0,
    taxRtB: taxRateType === 'B' ? 16 : 0,
    taxAmtB: taxRateType === 'B' ? vatAmountKes : 0,
    totTaxblAmt: taxableAmountKes,
    totTaxAmt: vatAmountKes,
    totAmt: totalAmountKes,
    remark: `${input.source} | ${input.paymentMethod}${discountKes > 0 ? ` | Discount KES ${discountKes}` : ''}`,
    itemList: normalizedLines.map((ln, idx) => ({
      itemSeq: idx + 1,
      itemCd: ln.itemCode,
      itemClsCd: ln.itemClassCode,
      itemNm: `${ln.schoolName} - ${ln.itemName} (${ln.gender}, ${ln.size})`.slice(0, 140),
      bcd: ln.barcode,
      pkgUnitCd: 'NT',
      pkg: ln.quantity,
      qtyUnitCd: 'U',
      qty: ln.quantity,
      prc: ln.unitPriceKes + ln.embroideryFeeKes,
      splyAmt: ln.lineTotalKes,
      dcRt: 0,
      dcAmt: 0,
      taxTyCd: ln.taxRateType,
      taxblAmt: ln.taxableAmountKes,
      taxAmt: ln.vatAmountKes,
      totAmt: ln.lineTotalKes,
    })),
  };

  const transmission = await dispatchToKraEtimsApi(etimsPayload, input.simulateOffline);
  const nowIso = new Date().toISOString();

  const itemsSummary =
    normalizedLines
      .map(
        (l) =>
          `${l.schoolName} (${l.gender}) - ${l.itemName} [${l.size}] x${l.quantity}${
            l.embroideryFeeKes > 0 ? ' +Embroidery' : ''
          }`
      )
      .join(', ')
      .slice(0, 1900) ||
    input.itemsSummaryFallback ||
    'Uniform Kit';

  const cashTenderedKes =
    input.paymentMethod === 'CASH' && input.cashTenderedKes
      ? Math.round(Number(input.cashTenderedKes))
      : undefined;
  const changeDueKes =
    cashTenderedKes !== undefined ? Math.max(0, cashTenderedKes - totalAmountKes) : undefined;

  const saleRecord: FiscalSaleRecord = {
    saleId: `sale_${crypto.randomBytes(6).toString('hex')}`,
    receiptNumber,
    fiscalInvoiceNumber: invoiceNumber,
    source: input.source,
    linkedOrderId: input.linkedOrderId,
    userId: input.userId || (input.source === 'POS_WALKIN' ? 'pos_counter' : 'guest_parent'),
    cashierName: input.cashierName.slice(0, 100),
    customerName: (input.customerName || 'Walk-In Customer').slice(0, 120),
    customerEmail: input.customerEmail?.trim().slice(0, 160) || undefined,
    customerPhone: (input.customerPhone || '').slice(0, 20),
    customerKraPin: cleanKraPin,
    fulfilmentMethod: input.fulfilmentMethod,
    deliveryArea: input.deliveryArea,
    packingStatus: input.source === 'ONLINE' ? 'PENDING_PACK' : undefined,
    printedCount: input.source === 'POS_WALKIN' ? 1 : 0,
    paymentMethod: input.paymentMethod,
    paymentRef:
      input.paymentRef ||
      (input.paymentMethod === 'CASH'
        ? `CASH-${invoiceNumber}`
        : input.paymentMethod === 'SPLIT'
          ? input.splitDetails?.mpesaRef || `SPLIT-${invoiceNumber}`
          : `REF-${invoiceNumber}`),
    cashTenderedKes,
    changeDueKes,
    splitDetails: input.splitDetails,
    discountKes,
    embroideryTotalKes: embroideryTotal,
    deliveryFeeKes,
    subtotalKes: rawLinesSubtotal,
    taxableAmountKes,
    vatAmountKes,
    totalAmountKes,
    taxObligation: ledger.taxObligation,
    itemsSummary,
    lines: normalizedLines,
    etimsStatus: transmission.ok
      ? 'SYNCED'
      : input.simulateOffline
        ? 'PENDING_ETIMS_SYNC'
        : 'FAILED',
    etimsMode: transmission.mode,
    etimsError: transmission.error,
    etimsPayload,
    kraControlUnitInvoiceNumber: transmission.metadata?.cuInvoiceNumber,
    kraInternalData: transmission.metadata?.internalData,
    kraReceiptSignature: transmission.metadata?.receiptSignature,
    kraScuId: transmission.metadata?.scuId,
    kraVerificationUrl: transmission.metadata?.verificationUrl,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  ledger.sales.unshift(saleRecord);
  writeEtimsLedger(ledger);
  return saleRecord;
}

export async function retryEtimsSale(saleId: string): Promise<FiscalSaleRecord | null> {
  const ledger = readEtimsLedger();
  const idx = ledger.sales.findIndex((s) => s.saleId === saleId);
  if (idx === -1) return null;
  const current = ledger.sales[idx];
  const transmission = await dispatchToKraEtimsApi(current.etimsPayload, false);

  const updated: FiscalSaleRecord = {
    ...current,
    etimsStatus: transmission.ok ? 'SYNCED' : 'FAILED',
    etimsMode: transmission.mode,
    etimsError: transmission.ok ? undefined : transmission.error,
    kraControlUnitInvoiceNumber:
      transmission.metadata?.cuInvoiceNumber || current.kraControlUnitInvoiceNumber,
    kraInternalData: transmission.metadata?.internalData || current.kraInternalData,
    kraReceiptSignature:
      transmission.metadata?.receiptSignature || current.kraReceiptSignature,
    kraScuId: transmission.metadata?.scuId || current.kraScuId,
    kraVerificationUrl:
      transmission.metadata?.verificationUrl || current.kraVerificationUrl,
    updatedAt: new Date().toISOString(),
  };

  ledger.sales[idx] = updated;
  writeEtimsLedger(ledger);
  return updated;
}

export async function syncAllPendingEtimsSales(): Promise<{
  attempted: number;
  synced: number;
  failed: number;
}> {
  const ledger = readEtimsLedger();
  const pendingIds = ledger.sales
    .filter((s) => s.etimsStatus === 'PENDING_ETIMS_SYNC' || s.etimsStatus === 'FAILED')
    .map((s) => s.saleId);

  let synced = 0;
  let failed = 0;
  for (const id of pendingIds) {
    const res = await retryEtimsSale(id);
    if (res?.etimsStatus === 'SYNCED') synced++;
    else failed++;
  }
  return { attempted: pendingIds.length, synced, failed };
}

export function getFiscalSales(filters?: {
  source?: SaleSource;
  etimsStatus?: string;
  search?: string;
}): FiscalSaleRecord[] {
  const ledger = readEtimsLedger();
  let list = ledger.sales;
  if (filters?.source) {
    list = list.filter((s) => s.source === filters.source);
  }
  if (filters?.etimsStatus && filters.etimsStatus !== 'ALL') {
    list = list.filter((s) => s.etimsStatus === filters.etimsStatus);
  }
  if (filters?.search) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter(
      (s) =>
        s.receiptNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.customerEmail || '').toLowerCase().includes(q) ||
        s.customerPhone.toLowerCase().includes(q) ||
        (s.customerKraPin || '').toLowerCase().includes(q) ||
        (s.kraControlUnitInvoiceNumber || '').toLowerCase().includes(q) ||
        s.paymentRef.toLowerCase().includes(q) ||
        s.itemsSummary.toLowerCase().includes(q)
    );
  }
  return list;
}

export function getFiscalSaleByOrderOrId(idOrOrderId: string): FiscalSaleRecord | null {
  const ledger = readEtimsLedger();
  return (
    ledger.sales.find((s) => s.saleId === idOrOrderId || s.linkedOrderId === idOrOrderId) ||
    null
  );
}

export function updateOnlinePackingAndPrint(
  saleId: string,
  updates: { packingStatus?: PackingStatus; incrementPrint?: boolean }
): FiscalSaleRecord | null {
  const ledger = readEtimsLedger();
  const idx = ledger.sales.findIndex((s) => s.saleId === saleId);
  if (idx === -1) return null;
  const cur = ledger.sales[idx];
  ledger.sales[idx] = {
    ...cur,
    packingStatus: updates.packingStatus ?? cur.packingStatus,
    printedCount: updates.incrementPrint ? cur.printedCount + 1 : cur.printedCount,
    updatedAt: new Date().toISOString(),
  };
  writeEtimsLedger(ledger);
  return ledger.sales[idx];
}

export function computeDailyZReport(): DailyZReportRow[] {
  const ledger = readEtimsLedger();
  const byDate = new Map<string, DailyZReportRow>();

  for (const s of ledger.sales) {
    const dateKey = s.createdAt.slice(0, 10);
    let row = byDate.get(dateKey);
    if (!row) {
      row = {
        date: dateKey,
        totalSalesCount: 0,
        walkInCount: 0,
        onlineCount: 0,
        cashTotalKes: 0,
        mpesaTotalKes: 0,
        cardTotalKes: 0,
        splitTotalKes: 0,
        whatsappTotalKes: 0,
        taxableTotalKes: 0,
        vatTotalKes: 0,
        grossTotalKes: 0,
        syncedCount: 0,
        pendingCount: 0,
        failedCount: 0,
      };
      byDate.set(dateKey, row);
    }

    row.totalSalesCount += 1;
    if (s.source === 'POS_WALKIN') row.walkInCount += 1;
    else row.onlineCount += 1;

    if (s.paymentMethod === 'CASH') row.cashTotalKes += s.totalAmountKes;
    else if (s.paymentMethod === 'MPESA') row.mpesaTotalKes += s.totalAmountKes;
    else if (s.paymentMethod === 'CARD') row.cardTotalKes += s.totalAmountKes;
    else if (s.paymentMethod === 'WHATSAPP') row.whatsappTotalKes += s.totalAmountKes;
    else if (s.paymentMethod === 'SPLIT') {
      row.splitTotalKes += s.totalAmountKes;
      if (s.splitDetails) {
        row.cashTotalKes += s.splitDetails.cashKes;
        row.mpesaTotalKes += s.splitDetails.mpesaKes;
      }
    }

    row.taxableTotalKes = round2(row.taxableTotalKes + s.taxableAmountKes);
    row.vatTotalKes = round2(row.vatTotalKes + s.vatAmountKes);
    row.grossTotalKes = round2(row.grossTotalKes + s.totalAmountKes);

    if (s.etimsStatus === 'SYNCED') row.syncedCount += 1;
    else if (s.etimsStatus === 'PENDING_ETIMS_SYNC') row.pendingCount += 1;
    else row.failedCount += 1;
  }

  return Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
}

export function buildKraCsvExport(): string {
  const sales = getFiscalSales();
  const headers = [
    'Date',
    'Receipt Number',
    'KRA CU Invoice No',
    'Channel',
    'Cashier',
    'Customer Name',
    'Customer Email',
    'Customer KRA PIN',
    'Payment Method',
    'Payment Ref',
    'Tax Obligation',
    'Taxable Amount (KES)',
    'VAT 16% (KES)',
    'Total Paid (KES)',
    'eTIMS Status',
    'Items Summary',
  ];

  const escapeCsv = (val: string | number | undefined) => {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = sales.map((s) =>
    [
      s.createdAt,
      s.receiptNumber,
      s.kraControlUnitInvoiceNumber || 'PENDING',
      s.source,
      s.cashierName,
      s.customerName,
      s.customerEmail || '',
      s.customerKraPin || '',
      s.paymentMethod,
      s.paymentRef,
      s.taxObligation,
      s.taxableAmountKes.toFixed(2),
      s.vatAmountKes.toFixed(2),
      s.totalAmountKes.toFixed(2),
      s.etimsStatus,
      s.itemsSummary,
    ]
      .map(escapeCsv)
      .join(',')
  );

  return [headers.map(escapeCsv).join(','), ...rows].join('\n');
}
