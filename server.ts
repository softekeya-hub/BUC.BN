import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  adjustInventoryStock,
  buildKraCsvExport,
  claimFirstRunStaffPasscode,
  computeDailyZReport,
  createFiscalizedSale,
  findInventoryByBarcodeOrSku,
  getAllInventory,
  getFiscalSaleByOrderOrId,
  getFiscalSales,
  getPosAuthStatus,
  getShopTaxConfig,
  issueStaffSessionToken,
  retryEtimsSale,
  setInventoryStock,
  STAFF_ADMIN_EMAIL,
  syncAllPendingEtimsSales,
  updateOnlinePackingAndPrint,
  updateShopTaxObligation,
  updateStaffPasscodeByOwner,
  verifyFirebaseStaffIdToken,
  verifyFirebaseUserIdToken,
  verifyStaffPasscode,
  verifyStaffSessionToken,
  type SaleLineInput,
  type StaffSessionClaims,
} from './src/server/etimsService';

dotenv.config();

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const LEDGER_FILE = path.join(DATA_DIR, 'mpesa_ledger.json');
const FIREBASE_CONFIG_FILE = path.resolve(process.cwd(), 'firebase-applet-config.json');

function getFirebaseProjectId(): string {
  try {
    const raw = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf8')) as {
      projectId?: string;
    };
    return raw.projectId || 'pure-temple-7kpm1';
  } catch {
    return 'pure-temple-7kpm1';
  }
}

export interface ServerTransactionRecord {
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
  fulfilmentMethod: 'pickup' | 'boda';
  deliveryArea: string;
  paymentMethod: 'mpesa' | 'card' | 'whatsapp';
  itemsSummary: string;
  lines?: SaleLineInput[];
  deliveryFeeKes?: number;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  resultCode: number;
  resultDesc: string;
  mpesaReceiptNumber: string;
  transactionTimestamp: string;
  mode: 'sandbox_daraja' | 'live_daraja';
  fiscalSaleId?: string;
  createdAt: string;
  updatedAt: string;
}

interface LedgerStore {
  transactions: ServerTransactionRecord[];
}

function ensureStore(): LedgerStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(LEDGER_FILE)) {
    const initial: LedgerStore = { transactions: [] };
    fs.writeFileSync(LEDGER_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(LEDGER_FILE, 'utf8');
    const parsed = JSON.parse(raw) as LedgerStore;
    if (!Array.isArray(parsed.transactions)) {
      return { transactions: [] };
    }
    return parsed;
  } catch {
    return { transactions: [] };
  }
}

function writeStore(store: LedgerStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${LEDGER_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, LEDGER_FILE);
}

function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[^\d]/g, '');
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

function formatDarajaTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function generateMpesaReceipt(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += chars[crypto.randomInt(0, chars.length)];
  }
  return `UB${suffix}`;
}

function hasLiveDarajaConfig(): boolean {
  return Boolean(
    process.env.MPESA_CONSUMER_KEY &&
      process.env.MPESA_CONSUMER_SECRET &&
      process.env.MPESA_SHORTCODE &&
      process.env.MPESA_PASSKEY
  );
}

async function getDarajaAccessToken(): Promise<string> {
  const baseUrl =
    process.env.MPESA_ENV === 'production'
      ? 'https://api.safaricom.co.ke'
      : 'https://sandbox.safaricom.co.ke';
  const auth = Buffer.from(
    `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`
  ).toString('base64');

  const response = await fetch(
    `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
    {
      method: 'GET',
      headers: { Authorization: `Basic ${auth}` },
    }
  );
  if (!response.ok) {
    throw new Error(`Daraja OAuth failed with status ${response.status}`);
  }
  const data = (await response.json()) as { access_token: string };
  return data.access_token;
}

interface StaffRequest extends Request {
  staff?: StaffSessionClaims;
}

function requireStaffAuth(req: StaffRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Staff authentication required.' });
    return;
  }
  const claims = verifyStaffSessionToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Staff session expired or invalid. Please sign in again.' });
    return;
  }
  req.staff = claims;
  next();
}

interface AuthenticatedCaller {
  kind: 'staff' | 'client';
  uid: string;
  email: string;
  name: string;
}

async function authenticateOrderOrStaffCaller(req: Request): Promise<AuthenticatedCaller | null> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  const staff = verifyStaffSessionToken(token);
  if (staff) {
    return {
      kind: 'staff',
      uid: staff.sub,
      email: staff.email,
      name: staff.name,
    };
  }

  const verifiedUser = await verifyFirebaseUserIdToken(token, getFirebaseProjectId());
  if (verifiedUser) {
    return {
      kind: 'client',
      uid: verifiedUser.uid,
      email: verifiedUser.email,
      name: verifiedUser.name,
    };
  }

  return null;
}

async function finalizeOnlineSaleFiscalization(tx: ServerTransactionRecord) {
  const fiscalSale = await createFiscalizedSale({
    source: 'ONLINE',
    linkedOrderId: tx.orderId,
    userId: tx.userId,
    cashierName: 'Online Web Storefront',
    customerName: tx.customerName,
    customerEmail: tx.customerEmail,
    customerPhone: tx.phoneNumber,
    fulfilmentMethod: tx.fulfilmentMethod,
    deliveryArea: tx.deliveryArea,
    paymentMethod:
      tx.paymentMethod === 'card'
        ? 'CARD'
        : tx.paymentMethod === 'whatsapp'
          ? 'WHATSAPP'
          : 'MPESA',
    paymentRef: tx.mpesaReceiptNumber || tx.checkoutRequestId,
    deliveryFeeKes: tx.deliveryFeeKes || (tx.fulfilmentMethod === 'boda' ? 250 : 0),
    itemsSummaryFallback: tx.itemsSummary,
    fallbackTotalKes: tx.amountKes,
    lines: Array.isArray(tx.lines) ? tx.lines : [],
  });
  return fiscalSale;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'Banana Uniform Centre API',
      darajaMode: hasLiveDarajaConfig() ? 'live_daraja' : 'sandbox_daraja',
      etimsMode:
        process.env.KRA_ETIMS_MODE === 'live' && process.env.KRA_CMC_KEY
          ? 'live_oscu'
          : 'sandbox_vscu',
    });
  });

  // ==========================================
  // Authenticated Buyer & Storefront M-Pesa / Order Endpoints
  // ==========================================

  app.post('/api/mpesa/stkpush', async (req, res) => {
    try {
      const caller = await authenticateOrderOrStaffCaller(req);
      if (!caller) {
        res.status(401).json({
          error: 'Please sign in and verify your email address before placing an order.',
        });
        return;
      }

      const {
        phone,
        amountKes,
        orderId,
        userId,
        customerName,
        fulfilmentMethod,
        deliveryArea,
        itemsSummary,
        accountReference,
        lines,
        deliveryFeeKes,
      } = req.body as {
        phone?: string;
        amountKes?: number;
        orderId?: string;
        userId?: string;
        customerName?: string;
        fulfilmentMethod?: 'pickup' | 'boda';
        deliveryArea?: string;
        itemsSummary?: string;
        accountReference?: string;
        lines?: SaleLineInput[];
        deliveryFeeKes?: number;
      };

      const normalizedPhone = normalizeKenyanPhone(String(phone || ''));
      if (!normalizedPhone) {
        res.status(400).json({
          error: 'Enter a valid Kenyan mobile number (e.g. 0712 345 678 or 254712345678).',
        });
        return;
      }

      const amount = Math.round(Number(amountKes || 0));
      if (!Number.isFinite(amount) || amount < 1) {
        res.status(400).json({ error: 'Order amount must be at least KES 1.' });
        return;
      }

      const cleanOrderId = String(orderId || `BUC_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
      const cleanRef = String(accountReference || cleanOrderId).slice(0, 24);
      const timestamp = formatDarajaTimestamp();
      const nowIso = new Date().toISOString();

      let merchantRequestId = `BUC-MR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      let checkoutRequestId = `ws_CO_${timestamp}${crypto.randomInt(100000, 999999)}`;
      let mode: 'sandbox_daraja' | 'live_daraja' = 'sandbox_daraja';
      let customerMessage = 'Success. Request accepted for processing';

      if (hasLiveDarajaConfig()) {
        mode = 'live_daraja';
        const baseUrl =
          process.env.MPESA_ENV === 'production'
            ? 'https://api.safaricom.co.ke'
            : 'https://sandbox.safaricom.co.ke';
        const shortcode = process.env.MPESA_SHORTCODE!;
        const passkey = process.env.MPESA_PASSKEY!;
        const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
        const callbackBase =
          process.env.MPESA_CALLBACK_URL || process.env.APP_URL || `http://localhost:${PORT}`;
        const callbackUrl = callbackBase.endsWith('/api/mpesa/callback')
          ? callbackBase
          : `${callbackBase.replace(/\/$/, '')}/api/mpesa/callback`;

        const token = await getDarajaAccessToken();
        const stkRes = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            BusinessShortCode: shortcode,
            Password: password,
            Timestamp: timestamp,
            TransactionType: 'CustomerPayBillOnline',
            Amount: amount,
            PartyA: normalizedPhone,
            PartyB: shortcode,
            PhoneNumber: normalizedPhone,
            CallBackURL: callbackUrl,
            AccountReference: cleanRef,
            TransactionDesc: 'Banana Uniform Centre Order',
          }),
        });

        const stkJson = (await stkRes.json()) as {
          MerchantRequestID?: string;
          CheckoutRequestID?: string;
          ResponseCode?: string;
          CustomerMessage?: string;
          errorMessage?: string;
        };

        if (!stkRes.ok || stkJson.ResponseCode !== '0') {
          res.status(502).json({
            error: stkJson.errorMessage || 'Safaricom Daraja STK Push request failed.',
          });
          return;
        }

        merchantRequestId = stkJson.MerchantRequestID || merchantRequestId;
        checkoutRequestId = stkJson.CheckoutRequestID || checkoutRequestId;
        customerMessage = stkJson.CustomerMessage || customerMessage;
      }

      const transactionId = `tx_${crypto.randomBytes(6).toString('hex')}`;
      const record: ServerTransactionRecord = {
        transactionId,
        orderId: cleanOrderId,
        userId:
          caller.kind === 'client'
            ? caller.uid
            : String(userId || caller.uid).replace(/[^a-zA-Z0-9_-]/g, ''),
        customerName: String(customerName || caller.name || 'Parent / Guardian').slice(0, 120),
        customerEmail: caller.kind === 'client' ? caller.email.slice(0, 160) : undefined,
        merchantRequestId,
        checkoutRequestId,
        phoneNumber: normalizedPhone,
        amountKes: amount,
        accountReference: cleanRef,
        transactionDesc: 'Banana Uniform Centre Uniform Kit',
        fulfilmentMethod: fulfilmentMethod === 'boda' ? 'boda' : 'pickup',
        deliveryArea: String(deliveryArea || 'Banana Hill Shop').slice(0, 120),
        paymentMethod: 'mpesa',
        itemsSummary: String(itemsSummary || 'School Uniform Bundle').slice(0, 1800),
        lines: Array.isArray(lines) ? lines : undefined,
        deliveryFeeKes:
          typeof deliveryFeeKes === 'number'
            ? deliveryFeeKes
            : fulfilmentMethod === 'boda'
              ? 250
              : 0,
        status: 'PENDING',
        resultCode: 1037,
        resultDesc: 'STK Push sent to customer handset. Awaiting M-Pesa PIN.',
        mpesaReceiptNumber: '',
        transactionTimestamp: timestamp,
        mode,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const store = ensureStore();
      store.transactions.unshift(record);
      writeStore(store);

      res.json({
        success: true,
        CustomerMessage: customerMessage,
        MerchantRequestID: merchantRequestId,
        CheckoutRequestID: checkoutRequestId,
        transaction: record,
      });
    } catch (err) {
      console.error('STK Push Error:', err);
      res.status(500).json({ error: 'Unable to initiate M-Pesa STK Push right now.' });
    }
  });

  // Safaricom Daraja STK Callback Webhook -> also routes completed online orders through createFiscalizedSale()
  app.post('/api/mpesa/callback', async (req, res) => {
    try {
      const stkCallback = req.body?.Body?.stkCallback as
        | {
            MerchantRequestID?: string;
            CheckoutRequestID?: string;
            ResultCode?: number;
            ResultDesc?: string;
            CallbackMetadata?: { Item?: Array<{ Name: string; Value?: string | number }> };
          }
        | undefined;

      if (!stkCallback?.CheckoutRequestID) {
        res.status(400).json({ ResultCode: 1, ResultDesc: 'Invalid callback payload' });
        return;
      }

      const store = ensureStore();
      const idx = store.transactions.findIndex(
        (t) => t.checkoutRequestId === stkCallback.CheckoutRequestID
      );

      if (idx !== -1) {
        const current = store.transactions[idx];
        const code = Number(stkCallback.ResultCode ?? 1);
        const items = stkCallback.CallbackMetadata?.Item || [];
        const receiptItem = items.find((i) => i.Name === 'MpesaReceiptNumber');
        const dateItem = items.find((i) => i.Name === 'TransactionDate');

        const updated: ServerTransactionRecord = {
          ...current,
          status: code === 0 ? 'COMPLETED' : code === 1032 ? 'CANCELLED' : 'FAILED',
          resultCode: code,
          resultDesc: String(
            stkCallback.ResultDesc ||
              (code === 0 ? 'The service request is processed successfully.' : 'Transaction failed')
          ),
          mpesaReceiptNumber: receiptItem?.Value
            ? String(receiptItem.Value)
            : current.mpesaReceiptNumber,
          transactionTimestamp: dateItem?.Value
            ? String(dateItem.Value)
            : current.transactionTimestamp,
          updatedAt: new Date().toISOString(),
        };

        if (code === 0 && !updated.fiscalSaleId) {
          const fiscalSale = await finalizeOnlineSaleFiscalization(updated);
          updated.fiscalSaleId = fiscalSale.saleId;
        }

        store.transactions[idx] = updated;
        writeStore(store);
      }

      res.json({ ResultCode: 0, ResultDesc: 'Callback received successfully' });
    } catch (err) {
      console.error('Daraja Callback Error:', err);
      res.status(500).json({ ResultCode: 1, ResultDesc: 'Server error' });
    }
  });

  // Sandbox confirmation / cancellation endpoint
  app.post('/api/mpesa/simulate-confirm', async (req, res) => {
    try {
      const caller = await authenticateOrderOrStaffCaller(req);
      if (!caller) {
        res.status(401).json({ error: 'Authentication required to confirm transaction.' });
        return;
      }

      const { checkoutRequestId, action } = req.body as {
        checkoutRequestId?: string;
        action?: 'confirm' | 'cancel';
      };

      if (!checkoutRequestId) {
        res.status(400).json({ error: 'checkoutRequestId is required.' });
        return;
      }

      const store = ensureStore();
      const idx = store.transactions.findIndex((t) => t.checkoutRequestId === checkoutRequestId);
      if (idx === -1) {
        res.status(404).json({ error: 'Transaction not found.' });
        return;
      }

      const tx = store.transactions[idx];
      if (
        caller.kind === 'client' &&
        caller.email !== STAFF_ADMIN_EMAIL &&
        tx.userId !== caller.uid
      ) {
        res.status(403).json({ error: 'Access denied for this transaction.' });
        return;
      }

      if (tx.mode === 'live_daraja') {
        res.status(400).json({ error: 'Cannot simulate confirmation for live Daraja transactions.' });
        return;
      }

      const isConfirm = action !== 'cancel';
      const receipt = isConfirm ? generateMpesaReceipt() : '';
      const updated: ServerTransactionRecord = {
        ...tx,
        status: isConfirm ? 'COMPLETED' : 'CANCELLED',
        resultCode: isConfirm ? 0 : 1032,
        resultDesc: isConfirm
          ? 'The service request is processed successfully.'
          : 'Request cancelled by user on M-Pesa handset prompt.',
        mpesaReceiptNumber: receipt,
        transactionTimestamp: formatDarajaTimestamp(),
        updatedAt: new Date().toISOString(),
      };

      let fiscalSale = null;
      if (isConfirm) {
        fiscalSale = await finalizeOnlineSaleFiscalization(updated);
        updated.fiscalSaleId = fiscalSale.saleId;
      }

      store.transactions[idx] = updated;
      writeStore(store);

      res.json({ ok: true, transaction: updated, fiscalSale });
    } catch (err) {
      console.error('Simulate confirm error:', err);
      res.status(500).json({ error: 'Failed to process M-Pesa confirmation.' });
    }
  });

  // Query transaction status by CheckoutRequestID
  app.get('/api/mpesa/query/:checkoutRequestId', async (req, res) => {
    const caller = await authenticateOrderOrStaffCaller(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const store = ensureStore();
    const tx = store.transactions.find(
      (t) => t.checkoutRequestId === req.params.checkoutRequestId
    );
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    if (
      caller.kind === 'client' &&
      caller.email !== STAFF_ADMIN_EMAIL &&
      tx.userId !== caller.uid
    ) {
      res.status(403).json({ error: 'Access denied for this transaction.' });
      return;
    }
    const fiscalSale = tx.fiscalSaleId
      ? getFiscalSaleByOrderOrId(tx.fiscalSaleId)
      : getFiscalSaleByOrderOrId(tx.orderId);
    res.json({ transaction: tx, fiscalSale });
  });

  // Log Card or WhatsApp orders -> Card orders route immediately through createFiscalizedSale()
  app.post('/api/orders', async (req, res) => {
    try {
      const caller = await authenticateOrderOrStaffCaller(req);
      if (!caller) {
        res.status(401).json({
          error: 'Please sign in and verify your email address before placing an order.',
        });
        return;
      }

      const {
        orderId,
        userId,
        customerName,
        phone,
        amountKes,
        fulfilmentMethod,
        deliveryArea,
        paymentMethod,
        itemsSummary,
        lines,
        deliveryFeeKes,
      } = req.body as {
        orderId?: string;
        userId?: string;
        customerName?: string;
        phone?: string;
        amountKes?: number;
        fulfilmentMethod?: 'pickup' | 'boda';
        deliveryArea?: string;
        paymentMethod?: 'card' | 'whatsapp';
        itemsSummary?: string;
        lines?: SaleLineInput[];
        deliveryFeeKes?: number;
      };

      const normalizedPhone = normalizeKenyanPhone(String(phone || '0703919406')) || '254703919406';
      const nowIso = new Date().toISOString();
      const timestamp = formatDarajaTimestamp();
      const cleanOrderId = String(orderId || `BUC_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
      const method = paymentMethod === 'card' ? 'card' : 'whatsapp';

      const record: ServerTransactionRecord = {
        transactionId: `tx_${crypto.randomBytes(6).toString('hex')}`,
        orderId: cleanOrderId,
        userId:
          caller.kind === 'client'
            ? caller.uid
            : String(userId || caller.uid).replace(/[^a-zA-Z0-9_-]/g, ''),
        customerName: String(customerName || caller.name || 'Parent / Guardian').slice(0, 120),
        customerEmail: caller.kind === 'client' ? caller.email.slice(0, 160) : undefined,
        merchantRequestId: `ORD-${method.toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        checkoutRequestId: `ORD_${timestamp}_${crypto.randomInt(1000, 9999)}`,
        phoneNumber: normalizedPhone,
        amountKes: Math.round(Number(amountKes || 0)),
        accountReference: cleanOrderId.slice(0, 24),
        transactionDesc:
          method === 'card'
            ? 'Banana Uniform Centre Card Checkout'
            : 'Banana Uniform Centre WhatsApp Order',
        fulfilmentMethod: fulfilmentMethod === 'boda' ? 'boda' : 'pickup',
        deliveryArea: String(deliveryArea || 'Banana Hill Shop').slice(0, 120),
        paymentMethod: method,
        itemsSummary: String(itemsSummary || 'School Uniform Bundle').slice(0, 1800),
        lines: Array.isArray(lines) ? lines : undefined,
        deliveryFeeKes:
          typeof deliveryFeeKes === 'number'
            ? deliveryFeeKes
            : fulfilmentMethod === 'boda'
              ? 250
              : 0,
        status: method === 'card' ? 'COMPLETED' : 'PENDING',
        resultCode: method === 'card' ? 0 : 1001,
        resultDesc:
          method === 'card'
            ? 'Card payment authorized & order queued for fulfilment.'
            : 'Order dispatched to Banana Uniform Centre WhatsApp (+254 703 919406).',
        mpesaReceiptNumber:
          method === 'card' ? `CARD-${crypto.randomBytes(3).toString('hex').toUpperCase()}` : '',
        transactionTimestamp: timestamp,
        mode: 'sandbox_daraja',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      let fiscalSale = null;
      if (method === 'card') {
        fiscalSale = await finalizeOnlineSaleFiscalization(record);
        record.fiscalSaleId = fiscalSale.saleId;
      }

      const store = ensureStore();
      store.transactions.unshift(record);
      writeStore(store);
      res.json({ ok: true, transaction: record, fiscalSale });
    } catch (err) {
      console.error('Order log error:', err);
      res.status(500).json({ error: 'Unable to log order.' });
    }
  });

  // Fetch logged M-Pesa/Card/WhatsApp transactions (scoped to signed-in user; admin sees all)
  app.get('/api/mpesa/transactions', async (req, res) => {
    const caller = await authenticateOrderOrStaffCaller(req);
    if (!caller) {
      res.status(401).json({
        error: 'Please sign in with a verified email account to view your orders and receipts.',
      });
      return;
    }
    const store = ensureStore();
    if (caller.kind === 'staff' || caller.email === STAFF_ADMIN_EMAIL) {
      res.json({ transactions: store.transactions });
      return;
    }
    res.json({
      transactions: store.transactions.filter((t) => t.userId === caller.uid),
    });
  });

  // Receipt lookup by online orderId or saleId (owner-scoped to buyer or staff)
  app.get('/api/receipts/order/:orderId', async (req, res) => {
    const caller = await authenticateOrderOrStaffCaller(req);
    if (!caller) {
      res.status(401).json({
        error: 'Please sign in with a verified email account to view your receipt.',
      });
      return;
    }
    const sale = getFiscalSaleByOrderOrId(req.params.orderId);
    if (!sale) {
      res.status(404).json({ error: 'Fiscal receipt not found for this order.' });
      return;
    }
    if (
      caller.kind === 'client' &&
      caller.email !== STAFF_ADMIN_EMAIL &&
      sale.userId !== caller.uid
    ) {
      res.status(403).json({ error: 'Access denied for this receipt.' });
      return;
    }
    res.json({ sale, taxConfig: getShopTaxConfig() });
  });

  // ==========================================
  // Staff Authentication Endpoints (/pos & /admin/etims)
  // ==========================================

  app.get('/api/pos/auth/status', (_req, res) => {
    res.json(getPosAuthStatus());
  });

  app.post('/api/pos/auth/claim', (req, res) => {
    const { passcode, cashierName } = req.body as {
      passcode?: string;
      cashierName?: string;
    };
    const result = claimFirstRunStaffPasscode(
      String(passcode || ''),
      String(cashierName || 'Banana Hill Cashier')
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const name = String(cashierName || 'Banana Hill Cashier').slice(0, 80);
    const token = issueStaffSessionToken({
      sub: 'staff_counter_1',
      name,
      email: STAFF_ADMIN_EMAIL,
      role: 'admin',
      authMethod: 'staff_passcode',
    });
    res.json({
      ok: true,
      token,
      staff: { name, email: STAFF_ADMIN_EMAIL, role: 'admin', authMethod: 'staff_passcode' },
    });
  });

  app.post('/api/pos/auth/login', (req, res) => {
    const { passcode, cashierName } = req.body as {
      passcode?: string;
      cashierName?: string;
    };
    if (!verifyStaffPasscode(String(passcode || ''))) {
      res.status(401).json({ error: 'Invalid shop staff passcode.' });
      return;
    }
    const name = String(cashierName || 'Banana Hill Cashier').slice(0, 80);
    const token = issueStaffSessionToken({
      sub: 'staff_counter_1',
      name,
      email: STAFF_ADMIN_EMAIL,
      role: 'admin',
      authMethod: 'staff_passcode',
    });
    res.json({
      ok: true,
      token,
      staff: { name, email: STAFF_ADMIN_EMAIL, role: 'admin', authMethod: 'staff_passcode' },
    });
  });

  app.post('/api/pos/auth/firebase', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      res.status(401).json({ error: 'Firebase ID token is required.' });
      return;
    }
    const verified = await verifyFirebaseStaffIdToken(idToken, getFirebaseProjectId());
    if (!verified) {
      res.status(403).json({
        error: `Access denied. Only verified staff account (${STAFF_ADMIN_EMAIL}) is authorized.`,
      });
      return;
    }
    const token = issueStaffSessionToken({
      sub: verified.uid,
      name: verified.name,
      email: verified.email,
      role: 'admin',
      authMethod: 'google_firebase',
    });
    res.json({
      ok: true,
      token,
      staff: {
        name: verified.name,
        email: verified.email,
        role: 'admin',
        authMethod: 'google_firebase',
      },
    });
  });

  app.get('/api/pos/auth/me', requireStaffAuth, (req: StaffRequest, res) => {
    res.json({ ok: true, staff: req.staff });
  });

  app.post('/api/pos/auth/change-passcode', requireStaffAuth, (req: StaffRequest, res) => {
    if (req.staff?.authMethod !== 'google_firebase') {
      res.status(403).json({
        error: 'Only the Shop Owner signed in with Google can set or change the Cashier PIN.',
      });
      return;
    }
    const { newPasscode } = req.body as { newPasscode?: string };
    const result = updateStaffPasscodeByOwner(
      String(newPasscode || ''),
      req.staff.name || req.staff.email
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, message: 'Cashier Shop PIN updated.' });
  });

  // ==========================================
  // Unified Inventory & Walk-In POS Endpoints (Staff-Protected)
  // ==========================================

  app.get('/api/pos/inventory', requireStaffAuth, (req, res) => {
    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId : undefined;
    const gender = typeof req.query.gender === 'string' ? req.query.gender : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.json({ items: getAllInventory({ schoolId, gender, category, search }) });
  });

  app.get('/api/pos/inventory/scan/:code', requireStaffAuth, (req, res) => {
    const found = findInventoryByBarcodeOrSku(req.params.code);
    if (!found) {
      res.status(404).json({ error: `No uniform SKU or barcode matched "${req.params.code}".` });
      return;
    }
    res.json({ item: found });
  });

  app.post('/api/pos/inventory/adjust', requireStaffAuth, (req, res) => {
    const { sku, delta, exactQty } = req.body as {
      sku?: string;
      delta?: number;
      exactQty?: number;
    };
    if (!sku) {
      res.status(400).json({ error: 'Valid sku is required.' });
      return;
    }
    let updated = null;
    if (typeof exactQty === 'number' && Number.isFinite(exactQty)) {
      updated = setInventoryStock(sku, exactQty);
    } else if (typeof delta === 'number' && Number.isFinite(delta)) {
      updated = adjustInventoryStock(sku, delta);
    } else {
      res.status(400).json({ error: 'Provide either exactQty or numeric delta.' });
      return;
    }
    if (!updated) {
      res.status(404).json({ error: 'SKU not found.' });
      return;
    }
    res.json({ ok: true, item: updated });
  });

  app.post('/api/pos/sale', requireStaffAuth, async (req: StaffRequest, res) => {
    try {
      const {
        customerName,
        customerPhone,
        customerKraPin,
        paymentMethod,
        paymentRef,
        cashTenderedKes,
        splitDetails,
        discountKes,
        lines,
        simulateOffline,
      } = req.body as {
        customerName?: string;
        customerPhone?: string;
        customerKraPin?: string;
        paymentMethod?: 'CASH' | 'MPESA' | 'CARD' | 'SPLIT';
        paymentRef?: string;
        cashTenderedKes?: number;
        splitDetails?: { cashKes: number; mpesaKes: number; mpesaRef?: string };
        discountKes?: number;
        lines?: SaleLineInput[];
        simulateOffline?: boolean;
      };

      if (!Array.isArray(lines) || lines.length === 0) {
        res.status(400).json({ error: 'Add at least one uniform item to complete sale.' });
        return;
      }

      const method =
        paymentMethod === 'MPESA' || paymentMethod === 'CARD' || paymentMethod === 'SPLIT'
          ? paymentMethod
          : 'CASH';

      const sale = await createFiscalizedSale({
        source: 'POS_WALKIN',
        userId: req.staff?.sub || 'pos_counter',
        cashierName: req.staff?.name || 'Banana Hill Cashier',
        customerName: customerName?.trim() || 'Walk-In Parent',
        customerPhone: customerPhone?.trim() || '',
        customerKraPin: customerKraPin?.trim() || undefined,
        paymentMethod: method,
        paymentRef: paymentRef?.trim() || undefined,
        cashTenderedKes,
        splitDetails,
        discountKes,
        lines,
        simulateOffline: Boolean(simulateOffline),
      });

      res.json({ ok: true, sale, taxConfig: getShopTaxConfig() });
    } catch (err) {
      console.error('POS sale error:', err);
      res.status(500).json({ error: 'Failed to record walk-in sale.' });
    }
  });

  // Online Order Print Queue for POS Terminal
  app.get('/api/pos/online-queue', requireStaffAuth, (_req, res) => {
    const onlineSales = getFiscalSales({ source: 'ONLINE' });
    res.json({ orders: onlineSales, taxConfig: getShopTaxConfig() });
  });

  app.post('/api/pos/online-queue/:saleId/status', requireStaffAuth, (req, res) => {
    const { packingStatus, incrementPrint } = req.body as {
      packingStatus?: 'PENDING_PACK' | 'PACKED' | 'DISPATCHED';
      incrementPrint?: boolean;
    };
    const updated = updateOnlinePackingAndPrint(req.params.saleId, {
      packingStatus,
      incrementPrint,
    });
    if (!updated) {
      res.status(404).json({ error: 'Online order record not found.' });
      return;
    }
    res.json({ ok: true, sale: updated });
  });

  // ==========================================
  // KRA eTIMS Fiscalization & Admin Z-Report Endpoints
  // ==========================================

  app.post('/api/etims/transmit', requireStaffAuth, async (req, res) => {
    const { saleId } = req.body as { saleId?: string };
    if (!saleId) {
      res.status(400).json({ error: 'saleId is required.' });
      return;
    }
    const updated = await retryEtimsSale(saleId);
    if (!updated) {
      res.status(404).json({ error: 'Sale record not found.' });
      return;
    }
    res.json({ ok: true, sale: updated });
  });

  app.post('/api/etims/sync-pending', requireStaffAuth, async (_req, res) => {
    const summary = await syncAllPendingEtimsSales();
    res.json({ ok: true, ...summary });
  });

  app.get('/api/etims/sales', requireStaffAuth, (req, res) => {
    const source =
      req.query.source === 'ONLINE' || req.query.source === 'POS_WALKIN'
        ? req.query.source
        : undefined;
    const etimsStatus =
      typeof req.query.etimsStatus === 'string' ? req.query.etimsStatus : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.json({
      sales: getFiscalSales({ source, etimsStatus, search }),
      taxConfig: getShopTaxConfig(),
    });
  });

  app.get('/api/etims/z-report', requireStaffAuth, (_req, res) => {
    res.json({
      zReport: computeDailyZReport(),
      taxConfig: getShopTaxConfig(),
    });
  });

  app.post('/api/etims/tax-config', requireStaffAuth, (req, res) => {
    const { taxObligation } = req.body as { taxObligation?: 'VAT_16' | 'NON_VAT' };
    if (taxObligation !== 'VAT_16' && taxObligation !== 'NON_VAT') {
      res.status(400).json({ error: 'Invalid taxObligation value.' });
      return;
    }
    const taxConfig = updateShopTaxObligation(taxObligation);
    res.json({ ok: true, taxConfig });
  });

  app.get('/api/etims/export.csv', requireStaffAuth, (_req, res) => {
    const csv = buildKraCsvExport();
    const filename = `banana-uniform-centre-etims-report-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    console.error('API Error:', err);
    res.status(500).json({ error: 'Unexpected API server error. Please retry.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Banana Uniform Centre running on http://localhost:${PORT}`);
  });
}

startServer();
