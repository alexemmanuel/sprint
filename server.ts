import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const PAYSTACK_API_BASE = 'https://api.paystack.co';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const MAX_CACHED_ORDERS = 2000;
const ORDER_TTL_MS = 24 * 60 * 60 * 1000;

function loadFirebaseProjectId(): string {
  const fromEnv =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

let cachedFirebaseCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedFirebaseCerts).length > 0) {
    return cachedFirebaseCerts;
  }
  const res = await fetch(FIREBASE_CERTS_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error('Unable to load Google public certificates.');
  }
  const json = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
  cachedFirebaseCerts = json;
  certsExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedFirebaseCerts;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=');
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  authHeader: string | undefined
): Promise<{ uid: string; email: string } | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
  if (typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (payload.email_verified !== true || typeof payload.email !== 'string') return null;

  try {
    const certs = await getFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const sigPadded = signatureB64
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(signatureB64.length / 4) * 4, '=');
    const sigBuf = Buffer.from(sigPadded, 'base64');

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    if (!verifier.verify(certPem, sigBuf)) return null;

    return { uid: payload.sub, email: payload.email.toLowerCase() };
  } catch {
    return null;
  }
}

const RATES_PER_USD: Record<string, number> = {
  USD: 1,
  NGN: 1645,
  GHS: 15.8,
  KES: 129.5,
  GBP: 0.79,
  EUR: 0.92,
};

const MIN_DEPOSIT_NGN = 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REFERENCE_REGEX = /^[A-Za-z0-9_-]{8,80}$/;

function getPlatformFeeNgn(): number {
  const parsed = Number(process.env.PLATFORM_FEE_NGN);
  if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 10000) {
    return Math.round(parsed);
  }
  return 50;
}

function isAllowedPaystackCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'checkout.paystack.com' || host.endsWith('.paystack.com') || host.endsWith('.paystack.co');
  } catch {
    return false;
  }
}

interface PendingPaystackOrder {
  reference: string;
  uid: string;
  email: string;
  walletAddress: string;
  currency: string;
  amountFiat: number;
  subtotalNgn: number;
  platformFeeNgn: number;
  totalKobo: number;
  creditUsdt: number;
  createdAt: number;
}

const pendingOrders = new Map<string, PendingPaystackOrder>();
const settledReferences = new Set<string>();

function pruneOrderCaches(): void {
  const cutoff = Date.now() - ORDER_TTL_MS;
  for (const [ref, order] of pendingOrders) {
    if (order.createdAt < cutoff) {
      pendingOrders.delete(ref);
    }
  }
  while (pendingOrders.size >= MAX_CACHED_ORDERS) {
    const oldestKey = pendingOrders.keys().next().value;
    if (!oldestKey) break;
    pendingOrders.delete(oldestKey);
  }
  while (settledReferences.size >= MAX_CACHED_ORDERS) {
    const oldestRef = settledReferences.values().next().value;
    if (!oldestRef) break;
    settledReferences.delete(oldestRef);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });

  // Paystack Webhook — requires raw Buffer body for HMAC-SHA512 signature verification
  app.post(
    '/api/payments/paystack/webhook',
    express.raw({ type: 'application/json', limit: '256kb' }),
    (req: Request, res: Response) => {
      const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
      if (!secret) {
        res.status(503).json({ ok: false, message: 'Paystack is not configured on the server.' });
        return;
      }

      const signatureHeader = req.headers['x-paystack-signature'];
      if (typeof signatureHeader !== 'string' || !/^[0-9a-fA-F]{128}$/.test(signatureHeader)) {
        res.status(401).json({ ok: false, message: 'Missing or malformed webhook signature.' });
        return;
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      const expectedHex = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');

      const sigBuf = Buffer.from(signatureHeader.toLowerCase(), 'utf8');
      const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');
      if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        res.status(401).json({ ok: false, message: 'Invalid webhook signature.' });
        return;
      }

      try {
        const event = JSON.parse(rawBody.toString('utf8')) as {
          event?: string;
          data?: { reference?: string; status?: string };
        };
        if (event.event === 'charge.success' && event.data?.reference) {
          // Recorded for server-side verification reconciliation
          const pending = pendingOrders.get(event.data.reference);
          if (pending) {
            pendingOrders.set(event.data.reference, pending);
          }
        }
      } catch {
        res.status(400).json({ ok: false, message: 'Invalid JSON webhook payload.' });
        return;
      }

      res.status(200).json({ received: true });
    }
  );

  // JSON parsing for standard API routes
  app.use('/api', express.json({ limit: '64kb' }));

  // Public non-secret Paystack configuration status (supports ?verify=1 for manual live API check)
  app.get('/api/payments/paystack/config', async (req: Request, res: Response) => {
    const secret = process.env.PAYSTACK_SECRET_KEY?.trim() || '';
    const subaccount = process.env.PAYSTACK_SUBACCOUNT_CODE?.trim() || '';
    const mode = secret.startsWith('sk_live_')
      ? 'live'
      : secret.startsWith('sk_test_')
      ? 'test'
      : secret
      ? 'invalid_format'
      : 'missing';

    let apiReachable: boolean | undefined;
    let keyValid: boolean | undefined;

    if (req.query.verify === '1' && secret) {
      try {
        const upstream = await fetch(`${PAYSTACK_API_BASE}/transaction?perPage=1`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${secret}` },
        });
        apiReachable = true;
        keyValid = upstream.ok;
      } catch {
        apiReachable = false;
        keyValid = false;
      }
    }

    res.json({
      configured: Boolean(secret),
      mode,
      ...(typeof keyValid === 'boolean' ? { keyValid, apiReachable } : {}),
      subaccountConfigured: Boolean(subaccount),
      platformFeeNgn: getPlatformFeeNgn(),
      feeCurrency: 'NGN',
    });
  });

  // Initialize a real Paystack checkout session with transparent server-enforced service fee
  app.post('/api/payments/paystack/initialize', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseIdToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({
        ok: false,
        message: 'Sign in with a verified Google account to initiate Paystack checkout.',
      });
      return;
    }

    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!secret) {
      res.status(503).json({
        ok: false,
        code: 'PAYSTACK_NOT_CONFIGURED',
        message: 'Card & Bank checkout via Paystack is temporarily unavailable. Please try again later.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : '';
    const amountFiat = typeof body.amountFiat === 'number' ? body.amountFiat : Number(body.amountFiat);
    const walletAddress =
      typeof body.walletAddress === 'string' ? body.walletAddress.trim() : '';

    if (!EMAIL_REGEX.test(email) || email.length > 120) {
      res.status(400).json({ ok: false, message: 'Enter a valid email address for your Paystack receipt.' });
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(RATES_PER_USD, currency)) {
      res.status(400).json({ ok: false, message: 'Unsupported currency selected.' });
      return;
    }
    if (!Number.isFinite(amountFiat) || amountFiat <= 0 || amountFiat > 100_000_000) {
      res.status(400).json({ ok: false, message: 'Enter a valid deposit amount.' });
      return;
    }
    if (walletAddress.length < 10 || walletAddress.length > 120) {
      res.status(400).json({ ok: false, message: 'Connect a valid wallet before initiating payment.' });
      return;
    }

    const ratePerUsd = RATES_PER_USD[currency];
    const usdtCredit = amountFiat / ratePerUsd;
    const subtotalNgn = Math.round(usdtCredit * RATES_PER_USD.NGN);

    if (subtotalNgn + 2 < MIN_DEPOSIT_NGN) {
      res.status(400).json({
        ok: false,
        message: `Minimum deposit is ₦${MIN_DEPOSIT_NGN.toLocaleString()} NGN equivalent.`,
      });
      return;
    }

    const platformFeeNgn = getPlatformFeeNgn();
    const totalNgn = subtotalNgn + platformFeeNgn;
    const totalKobo = Math.round(totalNgn * 100);
    const reference = `SPR_PS_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const paystackPayload: Record<string, unknown> = {
      email,
      amount: totalKobo,
      currency: 'NGN',
      reference,
      channels: ['card', 'bank', 'ussd', 'bank_transfer'],
      metadata: {
        walletAddress,
        selectedCurrency: currency,
        amountFiat,
        creditUsdt: Number(usdtCredit.toFixed(6)),
        platformFeeNgn,
      },
    };

    // Optional Paystack Subaccount routing configured once via server Secrets
    const subaccountCode = process.env.PAYSTACK_SUBACCOUNT_CODE?.trim();
    if (subaccountCode) {
      paystackPayload.subaccount = subaccountCode;
      paystackPayload.transaction_charge = Math.round(platformFeeNgn * 100);
      paystackPayload.bearer = 'account';
    }

    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      paystackPayload.callback_url = appUrl;
    }

    try {
      const upstream = await fetch(`${PAYSTACK_API_BASE}/transaction/initialize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(paystackPayload),
      });

      const json = (await upstream.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          authorization_url?: string;
          access_code?: string;
          reference?: string;
        };
      };

      if (!upstream.ok || !json.status || !json.data?.authorization_url || !json.data?.reference) {
        res.status(502).json({
          ok: false,
          message: json.message || 'Paystack could not initialize checkout. Check your Paystack key configuration.',
        });
        return;
      }

      if (!isAllowedPaystackCheckoutUrl(json.data.authorization_url)) {
        res.status(502).json({ ok: false, message: 'Unexpected checkout URL returned by Paystack.' });
        return;
      }

      pruneOrderCaches();
      const verifiedRef = json.data.reference;
      pendingOrders.set(verifiedRef, {
        reference: verifiedRef,
        uid: caller.uid,
        email,
        walletAddress,
        currency,
        amountFiat,
        subtotalNgn,
        platformFeeNgn,
        totalKobo,
        creditUsdt: Number(usdtCredit.toFixed(6)),
        createdAt: Date.now(),
      });

      res.json({
        ok: true,
        reference: verifiedRef,
        authorizationUrl: json.data.authorization_url,
        subtotalNgn,
        platformFeeNgn,
        totalNgn,
        creditUsdt: Number(usdtCredit.toFixed(6)),
      });
    } catch {
      res.status(502).json({
        ok: false,
        message: 'Unable to reach Paystack servers right now. Please try again.',
      });
    }
  });

  // Verify a real Paystack payment on the server before crediting USDT
  app.get('/api/payments/paystack/verify/:reference', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseIdToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({
        ok: false,
        message: 'Sign in with a verified Google account to verify your Paystack payment.',
      });
      return;
    }

    const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
    if (!secret) {
      res.status(503).json({
        ok: false,
        message: 'Paystack is not configured on the server.',
      });
      return;
    }

    const reference = typeof req.params.reference === 'string' ? req.params.reference.trim() : '';
    if (!REFERENCE_REGEX.test(reference)) {
      res.status(400).json({ ok: false, message: 'Invalid Paystack transaction reference.' });
      return;
    }

    if (settledReferences.has(reference)) {
      res.status(409).json({
        ok: false,
        message: 'This Paystack payment reference has already been verified and credited.',
      });
      return;
    }

    const pending = pendingOrders.get(reference);
    if (!pending) {
      res.status(404).json({
        ok: false,
        message: 'Payment order not found on this server session. Initialize a new checkout order.',
      });
      return;
    }
    if (pending.uid !== caller.uid) {
      res.status(403).json({
        ok: false,
        message: 'You are not authorized to verify this payment reference.',
      });
      return;
    }

    try {
      const upstream = await fetch(
        `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${secret}`,
          },
        }
      );

      const json = (await upstream.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          status?: string;
          amount?: number;
          currency?: string;
          reference?: string;
        };
      };

      if (!upstream.ok || !json.status || !json.data) {
        res.status(502).json({
          ok: false,
          message: json.message || 'Could not verify Paystack transaction status.',
        });
        return;
      }

      if (json.data.status !== 'success') {
        res.status(402).json({
          ok: false,
          status: json.data.status || 'pending',
          message: `Payment is currently "${json.data.status || 'pending'}". Complete Paystack checkout first, then verify again.`,
        });
        return;
      }

      const paidKobo = Number(json.data.amount || 0);
      if (json.data.currency !== 'NGN' || paidKobo < pending.totalKobo) {
        res.status(400).json({
          ok: false,
          message: 'Paid amount or currency does not match the initialized order.',
        });
        return;
      }

      settledReferences.add(reference);
      pendingOrders.delete(reference);

      res.json({
        ok: true,
        reference,
        creditedUsdt: pending.creditUsdt,
        platformFeeNgn: pending.platformFeeNgn,
        paidNgn: Number((paidKobo / 100).toFixed(2)),
        message: `Paystack payment verified (${reference}). Credited ${pending.creditUsdt.toFixed(2)} USDT (includes ₦${pending.platformFeeNgn} platform service fee).`,
      });
    } catch {
      res.status(502).json({
        ok: false,
        message: 'Unable to reach Paystack verification API. Please try again.',
      });
    }
  });

  // =========================================================================
  // Live Multi-Chain RPC Proxy (Read Balances + Relay Client-Signed Txs)
  // Server never receives, logs, or stores any private key or seed phrase.
  // =========================================================================
  const EVM_ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
  const SOL_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const BTC_ADDR_RE = /^(bc1q[0-9a-z]{38,58}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
  const RAW_HEX_TX_RE = /^(0x)?[0-9a-fA-F]{20,200000}$/;
  const BASE64_TX_RE = /^[A-Za-z0-9+/=]{20,4000}$/;

  interface ChainRpcConfig {
    name: string;
    chainId: number;
    nativeSymbol: string;
    rpcUrls: string[];
    explorerTxUrl: string;
    usdt?: { address: string; decimals: number };
    usdc?: { address: string; decimals: number };
  }

  function buildRpcList(envName: string, fallbacks: string[]): string[] {
    const val = process.env[envName]?.trim();
    if (val && /^https:\/\//i.test(val)) {
      return [val, ...fallbacks.filter((u) => u !== val)];
    }
    return fallbacks;
  }

  const EVM_CHAIN_CONFIGS: Record<string, ChainRpcConfig> = {
    ethereum: {
      name: 'Ethereum Mainnet',
      chainId: 1,
      nativeSymbol: 'ETH',
      rpcUrls: buildRpcList('ETH_RPC_URL', [
        'https://ethereum-rpc.publicnode.com',
        'https://1rpc.io/eth',
      ]),
      explorerTxUrl: 'https://etherscan.io/tx/',
      usdt: { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6 },
      usdc: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },
    },
    base: {
      name: 'Base',
      chainId: 8453,
      nativeSymbol: 'ETH',
      rpcUrls: buildRpcList('BASE_RPC_URL', [
        'https://mainnet.base.org',
        'https://base-rpc.publicnode.com',
      ]),
      explorerTxUrl: 'https://basescan.org/tx/',
      usdc: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 },
    },
    bsc: {
      name: 'BNB Smart Chain',
      chainId: 56,
      nativeSymbol: 'BNB',
      rpcUrls: buildRpcList('BSC_RPC_URL', [
        'https://bsc-dataseed.bnbchain.org',
        'https://bsc-rpc.publicnode.com',
        'https://bsc-dataseed1.defibit.io',
        'https://1rpc.io/bnb',
      ]),
      explorerTxUrl: 'https://bscscan.com/tx/',
      usdt: { address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
      usdc: { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 },
    },
    arbitrum: {
      name: 'Arbitrum One',
      chainId: 42161,
      nativeSymbol: 'ETH',
      rpcUrls: buildRpcList('ARBITRUM_RPC_URL', [
        'https://arb1.arbitrum.io/rpc',
        'https://arbitrum-one-rpc.publicnode.com',
        'https://1rpc.io/arb',
      ]),
      explorerTxUrl: 'https://arbiscan.io/tx/',
      usdt: { address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', decimals: 6 },
      usdc: { address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6 },
    },
    polygon: {
      name: 'Polygon PoS',
      chainId: 137,
      nativeSymbol: 'POL',
      rpcUrls: buildRpcList('POLYGON_RPC_URL', [
        'https://polygon-bor-rpc.publicnode.com',
        'https://1rpc.io/matic',
      ]),
      explorerTxUrl: 'https://polygonscan.com/tx/',
      usdt: { address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', decimals: 6 },
      usdc: { address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', decimals: 6 },
    },
    optimism: {
      name: 'OP Mainnet',
      chainId: 10,
      nativeSymbol: 'ETH',
      rpcUrls: buildRpcList('OPTIMISM_RPC_URL', [
        'https://mainnet.optimism.io',
        'https://optimism-rpc.publicnode.com',
        'https://1rpc.io/op',
      ]),
      explorerTxUrl: 'https://optimistic.etherscan.io/tx/',
      usdt: { address: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', decimals: 6 },
      usdc: { address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', decimals: 6 },
    },
  };

  const SOLANA_RPC_URLS = buildRpcList('SOLANA_RPC_URL', [
    'https://api.mainnet-beta.solana.com',
    'https://solana-rpc.publicnode.com',
  ]);
  const MEMPOOL_API_BASE = 'https://mempool.space/api';

  interface CachedBalancePayload {
    expiresAt: number;
    payload: {
      ok: true;
      fetchedAt: number;
      evm: Record<string, unknown>;
      solana: unknown;
      bitcoin: unknown;
    };
  }
  const balanceCache = new Map<string, CachedBalancePayload>();
  const BALANCE_CACHE_TTL_MS = 10_000;
  const MAX_BALANCE_CACHE = 500;

  function formatUnitsBigInt(raw: bigint, decimals: number, maxFrac = 6): string {
    const neg = raw < 0n;
    const abs = neg ? -raw : raw;
    const base = 10n ** BigInt(decimals);
    const whole = abs / base;
    const rem = abs % base;
    if (rem === 0n) return `${neg ? '-' : ''}${whole.toString()}`;
    const fracFull = rem.toString().padStart(decimals, '0').slice(0, maxFrac).replace(/0+$/, '');
    return fracFull ? `${neg ? '-' : ''}${whole.toString()}.${fracFull}` : `${neg ? '-' : ''}${whole.toString()}`;
  }

  class ChainRejectionError extends Error {}

  async function rpcPostWithFallback<T>(
    urls: string[],
    body: unknown,
    options?: { stopOnChainError?: boolean }
  ): Promise<T> {
    let lastError: Error = new Error('All RPC endpoints are currently unreachable.');
    for (const url of urls) {
      try {
        const upstream = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(7000),
        });
        if (!upstream.ok) {
          lastError = new Error(`RPC HTTP ${upstream.status}`);
          continue;
        }
        const json = (await upstream.json()) as { result?: T; error?: { message?: string } };
        if (json.error) {
          const msg = json.error.message || 'RPC error';
          if (options?.stopOnChainError) {
            throw new ChainRejectionError(msg);
          }
          lastError = new Error(msg);
          continue;
        }
        return json.result as T;
      } catch (err) {
        if (err instanceof ChainRejectionError) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error('RPC timeout');
      }
    }
    throw lastError;
  }

  async function fetchMempoolJson<T>(endpointPath: string): Promise<T> {
    let lastErr: Error = new Error('Bitcoin API unavailable');
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const upstream = await fetch(`${MEMPOOL_API_BASE}${endpointPath}`, {
          signal: AbortSignal.timeout(7000),
        });
        if (!upstream.ok) {
          lastErr = new Error(`Bitcoin API HTTP ${upstream.status}`);
          continue;
        }
        return (await upstream.json()) as T;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error('Bitcoin API timeout');
      }
    }
    throw lastErr;
  }

  // GET live on-chain balances across EVM chains (native + USDT + USDC), Solana, and Bitcoin
  app.get('/api/chain/balances', async (req: Request, res: Response) => {
    const evmAddr = typeof req.query.evm === 'string' ? req.query.evm.trim() : '';
    const solAddr = typeof req.query.sol === 'string' ? req.query.sol.trim() : '';
    const btcAddr = typeof req.query.btc === 'string' ? req.query.btc.trim() : '';
    const skipCache = req.query.fresh === '1';
    const cacheKey = `${evmAddr.toLowerCase()}|${solAddr}|${btcAddr}`;
    const cached = !skipCache ? balanceCache.get(cacheKey) : undefined;
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    const evmResults: Record<
      string,
      {
        name: string;
        nativeSymbol: string;
        nativeBalance: string;
        usdtBalance: string;
        usdcBalance: string;
        error?: string;
      }
    > = {};

    const tasks: Promise<void>[] = [];

    if (evmAddr && EVM_ADDR_RE.test(evmAddr)) {
      const paddedAddr = evmAddr.slice(2).toLowerCase().padStart(64, '0');
      const balanceOfData = `0x70a08231${paddedAddr}`;

      for (const [netId, cfg] of Object.entries(EVM_CHAIN_CONFIGS)) {
        tasks.push(
          (async () => {
            try {
              const nativeHex = await rpcPostWithFallback<string>(cfg.rpcUrls, {
                jsonrpc: '2.0',
                id: 1,
                method: 'eth_getBalance',
                params: [evmAddr, 'latest'],
              });
              const nativeRaw = nativeHex && nativeHex !== '0x' ? BigInt(nativeHex) : 0n;

              let usdtBalance = '0';
              if (cfg.usdt) {
                try {
                  const usdtHex = await rpcPostWithFallback<string>(cfg.rpcUrls, {
                    jsonrpc: '2.0',
                    id: 2,
                    method: 'eth_call',
                    params: [{ to: cfg.usdt.address, data: balanceOfData }, 'latest'],
                  });
                  const raw = usdtHex && usdtHex !== '0x' ? BigInt(usdtHex) : 0n;
                  usdtBalance = formatUnitsBigInt(raw, cfg.usdt.decimals, 2);
                } catch {
                  usdtBalance = '0';
                }
              }

              let usdcBalance = '0';
              if (cfg.usdc) {
                try {
                  const usdcHex = await rpcPostWithFallback<string>(cfg.rpcUrls, {
                    jsonrpc: '2.0',
                    id: 3,
                    method: 'eth_call',
                    params: [{ to: cfg.usdc.address, data: balanceOfData }, 'latest'],
                  });
                  const raw = usdcHex && usdcHex !== '0x' ? BigInt(usdcHex) : 0n;
                  usdcBalance = formatUnitsBigInt(raw, cfg.usdc.decimals, 2);
                } catch {
                  usdcBalance = '0';
                }
              }

              evmResults[netId] = {
                name: cfg.name,
                nativeSymbol: cfg.nativeSymbol,
                nativeBalance: formatUnitsBigInt(nativeRaw, 18, 6),
                usdtBalance,
                usdcBalance,
              };
            } catch (err) {
              evmResults[netId] = {
                name: cfg.name,
                nativeSymbol: cfg.nativeSymbol,
                nativeBalance: '0',
                usdtBalance: '0',
                usdcBalance: '0',
                error: err instanceof Error ? err.message : 'RPC unavailable',
              };
            }
          })()
        );
      }
    }

    let hasBalanceError = false;
    let solResult: { balance: string; error?: string } | null = null;
    if (solAddr && SOL_ADDR_RE.test(solAddr)) {
      tasks.push(
        (async () => {
          try {
            const resp = await rpcPostWithFallback<{ value?: number }>(SOLANA_RPC_URLS, {
              jsonrpc: '2.0',
              id: 1,
              method: 'getBalance',
              params: [solAddr],
            });
            const lamports = BigInt(resp?.value ?? 0);
            solResult = { balance: formatUnitsBigInt(lamports, 9, 6) };
          } catch (err) {
            hasBalanceError = true;
            solResult = {
              balance: '0',
              error: err instanceof Error ? err.message : 'Solana RPC unavailable',
            };
          }
        })()
      );
    }

    let btcResult: { balance: string; confirmedBtc: string; unconfirmedBtc: string; error?: string } | null = null;
    if (btcAddr && BTC_ADDR_RE.test(btcAddr)) {
      tasks.push(
        (async () => {
          try {
            const data = await fetchMempoolJson<{
              chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number };
              mempool_stats?: { funded_txo_sum?: number; spent_txo_sum?: number };
            }>(`/address/${encodeURIComponent(btcAddr)}`);
            const confirmedSats = BigInt(
              (data.chain_stats?.funded_txo_sum ?? 0) - (data.chain_stats?.spent_txo_sum ?? 0)
            );
            const unconfirmedSats = BigInt(
              (data.mempool_stats?.funded_txo_sum ?? 0) - (data.mempool_stats?.spent_txo_sum ?? 0)
            );
            const totalSats = confirmedSats + unconfirmedSats;
            btcResult = {
              balance: formatUnitsBigInt(totalSats, 8, 8),
              confirmedBtc: formatUnitsBigInt(confirmedSats, 8, 8),
              unconfirmedBtc: formatUnitsBigInt(unconfirmedSats, 8, 8),
            };
          } catch (err) {
            hasBalanceError = true;
            btcResult = {
              balance: '0',
              confirmedBtc: '0',
              unconfirmedBtc: '0',
              error: err instanceof Error ? err.message : 'Bitcoin API unavailable',
            };
          }
        })()
      );
    }

    await Promise.all(tasks);
    const payload = {
      ok: true as const,
      fetchedAt: Date.now(),
      evm: evmResults,
      solana: solResult,
      bitcoin: btcResult,
    };
    const hasErrors =
      hasBalanceError || Object.values(evmResults).some((r) => Boolean(r.error));
    if (!hasErrors && (evmAddr || solAddr || btcAddr)) {
      if (balanceCache.size >= MAX_BALANCE_CACHE) {
        const oldestKey = balanceCache.keys().next().value;
        if (oldestKey) balanceCache.delete(oldestKey);
      }
      balanceCache.set(cacheKey, { expiresAt: Date.now() + BALANCE_CACHE_TTL_MS, payload });
    }
    res.json(payload);
  });

  // POST prepare EVM tx parameters (nonce, gasPrice, chainId) for client-side signing
  app.post('/api/chain/evm/prepare', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseIdToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({ ok: false, message: 'Sign in with Google to prepare live transactions.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const networkId = typeof body.networkId === 'string' ? body.networkId.trim() : '';
    const from = typeof body.from === 'string' ? body.from.trim() : '';
    const cfg = Object.prototype.hasOwnProperty.call(EVM_CHAIN_CONFIGS, networkId)
      ? EVM_CHAIN_CONFIGS[networkId]
      : null;
    if (!cfg || !EVM_ADDR_RE.test(from)) {
      res.status(400).json({ ok: false, message: 'Invalid EVM network or sender address.' });
      return;
    }
    try {
      const [nonceHex, gasPriceHex] = await Promise.all([
        rpcPostWithFallback<string>(cfg.rpcUrls, {
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_getTransactionCount',
          params: [from, 'pending'],
        }),
        rpcPostWithFallback<string>(cfg.rpcUrls, {
          jsonrpc: '2.0',
          id: 2,
          method: 'eth_gasPrice',
          params: [],
        }),
      ]);
      res.json({
        ok: true,
        chainId: cfg.chainId,
        nonce: parseInt(nonceHex, 16),
        gasPriceWei: BigInt(gasPriceHex).toString(),
        explorerTxUrl: cfg.explorerTxUrl,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to fetch EVM nonce/gas price.',
      });
    }
  });

  // POST broadcast already client-signed EVM raw hex transaction
  app.post('/api/chain/evm/broadcast', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseIdToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({ ok: false, message: 'Sign in with Google to broadcast transactions.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const networkId = typeof body.networkId === 'string' ? body.networkId.trim() : '';
    const signedTxHex = typeof body.signedTxHex === 'string' ? body.signedTxHex.trim() : '';
    const cfg = Object.prototype.hasOwnProperty.call(EVM_CHAIN_CONFIGS, networkId)
      ? EVM_CHAIN_CONFIGS[networkId]
      : null;
    if (!cfg || !RAW_HEX_TX_RE.test(signedTxHex)) {
      res.status(400).json({ ok: false, message: 'Invalid network or signed raw transaction hex.' });
      return;
    }
    const normalizedHex = signedTxHex.startsWith('0x') ? signedTxHex : `0x${signedTxHex}`;
    try {
      const txHash = await rpcPostWithFallback<string>(
        cfg.rpcUrls,
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_sendRawTransaction',
          params: [normalizedHex],
        },
        { stopOnChainError: true }
      );
      balanceCache.clear();
      res.json({
        ok: true,
        txHash,
        explorerUrl: `${cfg.explorerTxUrl}${txHash}`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'EVM broadcast rejected.',
      });
    }
  });

  // GET Solana latest blockhash for client-side signing
  app.get('/api/chain/solana/blockhash', async (_req: Request, res: Response) => {
    try {
      const result = await rpcPostWithFallback<{
        value?: { blockhash?: string; lastValidBlockHeight?: number };
      }>(SOLANA_RPC_URLS, {
        jsonrpc: '2.0',
        id: 1,
        method: 'getLatestBlockhash',
        params: [{ commitment: 'confirmed' }],
      });
      if (!result?.value?.blockhash) {
        throw new Error('Missing Solana blockhash.');
      }
      res.json({
        ok: true,
        blockhash: result.value.blockhash,
        lastValidBlockHeight: result.value.lastValidBlockHeight ?? 0,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to reach Solana RPC.',
      });
    }
  });

  // POST broadcast already client-signed Solana base64 transaction
  app.post('/api/chain/solana/broadcast', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseIdToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({ ok: false, message: 'Sign in with Google to broadcast transactions.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const signedTxBase64 = typeof body.signedTxBase64 === 'string' ? body.signedTxBase64.trim() : '';
    if (!BASE64_TX_RE.test(signedTxBase64)) {
      res.status(400).json({ ok: false, message: 'Invalid signed Solana transaction payload.' });
      return;
    }
    try {
      const signature = await rpcPostWithFallback<string>(
        SOLANA_RPC_URLS,
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'sendTransaction',
          params: [signedTxBase64, { encoding: 'base64', preflightCommitment: 'confirmed' }],
        },
        { stopOnChainError: true }
      );
      balanceCache.clear();
      res.json({
        ok: true,
        txHash: signature,
        explorerUrl: `https://solscan.io/tx/${signature}`,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Solana broadcast rejected.',
      });
    }
  });

  // GET Bitcoin UTXOs + recommended fee rates (sat/vB) from Mempool.space
  app.get('/api/chain/btc/utxos/:address', async (req: Request, res: Response) => {
    const address = typeof req.params.address === 'string' ? req.params.address.trim() : '';
    if (!BTC_ADDR_RE.test(address)) {
      res.status(400).json({ ok: false, message: 'Invalid Bitcoin address.' });
      return;
    }
    try {
      const [utxos, fees] = await Promise.all([
        fetchMempoolJson(`/address/${encodeURIComponent(address)}/utxo`),
        fetchMempoolJson(`/v1/fees/recommended`),
      ]);
      res.json({ ok: true, utxos, fees });
    } catch (err) {
      res.status(502).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to reach Mempool.space API.',
      });
    }
  });

  // POST broadcast already client-signed raw Bitcoin hex transaction
  app.post('/api/chain/btc/broadcast', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseIdToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({ ok: false, message: 'Sign in with Google to broadcast transactions.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const rawTxHex = typeof body.rawTxHex === 'string' ? body.rawTxHex.trim() : '';
    if (!RAW_HEX_TX_RE.test(rawTxHex) || rawTxHex.startsWith('0x')) {
      res.status(400).json({ ok: false, message: 'Invalid raw Bitcoin transaction hex.' });
      return;
    }
    try {
      const upstream = await fetch(`${MEMPOOL_API_BASE}/tx`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: rawTxHex,
        signal: AbortSignal.timeout(10000),
      });
      const text = (await upstream.text()).trim();
      if (!upstream.ok) {
        res.status(400).json({ ok: false, message: text || 'Bitcoin broadcast rejected.' });
        return;
      }
      balanceCache.clear();
      res.json({
        ok: true,
        txHash: text,
        explorerUrl: `https://mempool.space/tx/${text}`,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to broadcast Bitcoin transaction.',
      });
    }
  });

  // =========================================================================
  // Jarvis RAG Support Assistant (Server-side Gemini + Sprint Knowledge Base)
  // =========================================================================
  interface KnowledgeDoc {
    id: string;
    title: string;
    keywords: string[];
    content: string;
  }

  const SPRINT_KNOWLEDGE_DOCS: KnowledgeDoc[] = [
    {
      id: 'wallet-custody',
      title: 'Self-Custody Wallet & Recovery Phrase',
      keywords: [
        'wallet', 'seed', 'phrase', '12-word', 'mnemonic', 'bip39', 'backup', 'vault',
        'passphrase', 'unlock', 'encrypt', 'aes', 'private key', 'metamask', 'phantom',
        'solflare', 'coinbase', 'trust', 'robinhood', 'import', 'create', 'custody',
      ],
      content:
        'Sprint uses a non-custodial multi-chain HD wallet derived locally in your browser from a 12-word BIP-39 recovery phrase. Paths: Bitcoin Native SegWit (bc1q) via m/84\'/0\'/0\'/0/0, Solana via m/44\'/501\'/0\'/0\', and EVM chains via m/44\'/60\'/0\'/0/0. Keys can be encrypted locally with AES-256-GCM (PBKDF2) into the device vault and unlocked with your passphrase whenever you sign an on-chain withdrawal or P2P release. Always back up your 12-word phrase offline before funding mainnet addresses—lost phrases cannot be recovered.',
    },
    {
      id: 'supported-networks',
      title: 'Supported Mainnet Networks & Assets',
      keywords: [
        'network', 'networks', 'chain', 'chains', 'usdt', 'usdc', 'eth', 'btc', 'sol', 'bnb',
        'arbitrum', 'base', 'bsc', 'bep20', 'polygon', 'optimism', 'op', 'erc20', 'trc20',
        'tron', 'xrp', 'segwit', 'bc1q', 'bc1p', 'taproot', 'token', 'gas',
      ],
      content:
        'Supported live self-custody networks and assets: USDT on Arbitrum One, BNB Smart Chain (BEP20), Polygon PoS, OP Mainnet, and Ethereum (ERC20). USDC on Base, Arbitrum One, BNB Smart Chain (BEP20), Polygon PoS, OP Mainnet, and Ethereum (ERC20). Native ETH on Base, Arbitrum One, OP Mainnet, and Ethereum Mainnet. Native BTC on Bitcoin Native SegWit (bc1q, payment-only; do not send NFT/Taproot bc1p). Native SOL on Solana Mainnet. Native BNB on BNB Smart Chain. TRC20, XRP, and TRX on-chain deposits/withdrawals are not supported. To send USDT or USDC on an EVM network, your wallet also needs a small balance of that chain\'s native gas token (ETH on Ethereum/Arbitrum/Base/Optimism, BNB on BSC, POL on Polygon).',
    },
    {
      id: 'wallet-transfers',
      title: 'Live Wallet Deposits & On-Chain Withdrawals',
      keywords: [
        'deposit', 'withdraw', 'withdrawal', 'send', 'transfer', 'receive', 'address', 'qr',
        'explorer', 'etherscan', 'arbiscan', 'basescan', 'bscscan', 'solscan', 'mempool',
        'tx', 'transaction', 'hash', 'whitelist', '2fa', 'fee', 'broadcast',
      ],
      content:
        'Deposit displays the real blockchain address and QR code derived directly from your connected wallet—never placeholder addresses. Balances refresh live from public mainnet RPCs and Mempool.space. Withdraw checks your live on-chain balance, validates optional 2FA (6-digit code) and Withdrawal Address Whitelist rules from Security Settings, signs the raw transaction locally using your unlocked encrypted vault, and broadcasts it to mainnet. Every completed withdrawal logs a real transaction hash and block explorer link (Etherscan, Arbiscan, Basescan, BscScan, Polygonscan, Optimistic Etherscan, Solscan, or Mempool.space) in your Transaction Ledger.',
    },
    {
      id: 'p2p-marketplace',
      title: 'Live Multi-User P2P Marketplace',
      keywords: [
        'p2p', 'peer', 'ad', 'offer', 'order', 'escrow', 'release', 'chat', 'fiat', 'ngn',
        'naira', 'opay', 'palmpay', 'moniepoint', 'kuda', 'bank', 'gtbank', 'access', 'zenith',
        'uba', 'buy', 'sell', 'seller', 'buyer', 'counterparty', 'min', '1000',
      ],
      content:
        'Sprint P2P Marketplace syncs live multi-user ads, participant-only orders, and real-time trade chat via Cloud Firestore. Traders can publish Buy or Sell ads for USDT, BTC, ETH, or USDC on supported mainnet networks using Nigerian bank or fintech rails (Opay, PalmPay, Moniepoint, Kuda, GTBank, Access, Zenith, UBA), starting from ₦1,000 (~$0.61 USD equiv). Self-trading on your own ad is blocked. When buying crypto: place an order, send fiat to the seller\'s bank account off-chain, and click "I\'ve Paid Fiat". When selling crypto: confirm you received the fiat in your bank app, unlock your encrypted vault inline if locked, and click "Sign & Release Crypto On-Chain" to broadcast real crypto directly to the buyer\'s wallet address with verifiable on-chain tx proof.',
    },
    {
      id: 'paystack-checkout',
      title: 'Paystack Fiat Checkout & Platform Fees',
      keywords: [
        'paystack', 'card', 'checkout', 'buy', 'fiat', 'fee', 'fees', '50', 'ngn', 'visa',
        'mastercard', 'apple pay', 'google pay', 'settlement', 'verify', 'verification',
      ],
      content:
        'In Quick Cash / USDT & Convert, Paystack checkout enables live fiat purchases via card or bank transfer once Paystack is configured on the server. A transparent ₦50 NGN platform service fee (or its live equivalent in your display currency) applies to Paystack checkout orders and is shown upfront before payment. After completing checkout on Paystack, return to verify and settle the order via the server verification endpoint.',
    },
    {
      id: 'trading-modes',
      title: 'Live Execution vs Local Trading Engine',
      keywords: [
        'real', 'live', 'money', 'spot', 'perp', 'perpetual', 'futures', 'leverage', '50x',
        'convert', 'orderbook', 'chart', 'demo', 'local', 'simulated', 'margin', 'liquidation',
      ],
      content:
        'Transparency on what executes live vs local: Wallet Deposits/Withdrawals, Multi-User P2P On-Chain Crypto Releases, and Paystack Fiat Checkouts execute real live transactions. Spot/Perpetual orderbook trading (up to 50x leverage) and Instant Convert operate on the local exchange engine state in this app rather than settling on an external centralized liquidity venue.',
    },
    {
      id: 'security-auth',
      title: 'Google Auth, Privacy & Security Controls',
      keywords: [
        'security', 'auth', 'google', 'login', 'kyc', 'anti-phishing', 'phishing', 'whitelist',
        'privacy', 'rules', 'firebase', 'firestore', 'hide', 'secrets', 'key',
      ],
      content:
        'Sprint requires verified Google Sign-In alongside a connected wallet. Protected server actions (Paystack initialization, mainnet broadcasts, and Jarvis requests) verify your Firebase ID token on the server. Firestore Security Rules isolate private user profiles and P2P order messages exclusively to the participants in each trade. Inside Wallet -> Security & Whitelist and Profile Home, you can toggle a 6-digit 2FA prompt for withdrawals, enable a Withdrawal Address Whitelist, and set an Anti-Phishing Security Code.',
    },
    {
      id: 'fiat-currencies',
      title: 'Supported Display Currencies',
      keywords: [
        'currency', 'currencies', 'usd', 'ngn', 'ghs', 'kes', 'zar', 'gbp', 'eur', 'cad',
        'display', 'rate', 'exchange', 'switch',
      ],
      content:
        'Sprint supports 8 display currencies switchable from the sub-header currency bar: USD, NGN (Nigerian Naira), GHS (Ghanaian Cedi), KES (Kenyan Shilling), ZAR (South African Rand), GBP, EUR, and CAD.',
    },
  ];

  const JARVIS_STOP_WORDS = new Set([
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on',
    'at', 'by', 'for', 'with', 'from', 'and', 'or', 'as', 'it', 'its', 'this', 'that',
    'how', 'what', 'which', 'where', 'when', 'why', 'can', 'could', 'do', 'does', 'did',
    'will', 'would', 'should', 'i', 'you', 'my', 'your', 'me', 'we', 'us', 'they', 'there',
    'if', 'not', 'no', 'yes', 'please', 'help', 'tell', 'about', 'using', 'use',
  ]);

  function tokenizeQuery(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, ' ')
      .split(/\s+/)
      .filter((tok) => tok.length >= 2 && !JARVIS_STOP_WORDS.has(tok));
  }

  function retrieveJarvisKnowledge(queryText: string, topK = 4): KnowledgeDoc[] {
    const tokens = tokenizeQuery(queryText);
    const normalized = queryText.toLowerCase();

    const scored = SPRINT_KNOWLEDGE_DOCS.map((doc, idx) => {
      let score = 0;
      const titleLower = doc.title.toLowerCase();
      const contentLower = doc.content.toLowerCase();
      const keywordJoined = doc.keywords.join(' ').toLowerCase();

      for (const kw of doc.keywords) {
        if (kw.includes(' ') && normalized.includes(kw)) {
          score += 6;
        }
      }

      for (const tok of tokens) {
        if (doc.keywords.some((k) => k === tok || k.includes(tok))) {
          score += 4;
        }
        if (titleLower.includes(tok)) {
          score += 3;
        }
        if (contentLower.includes(tok) || keywordJoined.includes(tok)) {
          score += 1;
        }
      }

      return { doc, score, idx };
    });

    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
    const hits = scored.filter((item) => item.score > 0).slice(0, topK).map((item) => item.doc);
    if (hits.length >= 2) {
      return hits;
    }

    const defaults = SPRINT_KNOWLEDGE_DOCS.filter((d) =>
      ['supported-networks', 'wallet-custody', 'p2p-marketplace', 'trading-modes'].includes(d.id)
    );
    const merged = [...hits];
    for (const fallbackDoc of defaults) {
      if (merged.length >= topK) break;
      if (!merged.some((m) => m.id === fallbackDoc.id)) {
        merged.push(fallbackDoc);
      }
    }
    return merged;
  }

  const jarvisRateLimits = new Map<string, number[]>();
  const JARVIS_WINDOW_MS = 60_000;
  const JARVIS_MAX_REQ_PER_WINDOW = 20;

  function checkJarvisRateLimit(uid: string): boolean {
    const now = Date.now();
    const recent = (jarvisRateLimits.get(uid) || []).filter((ts) => now - ts < JARVIS_WINDOW_MS);
    if (recent.length >= JARVIS_MAX_REQ_PER_WINDOW) {
      jarvisRateLimits.set(uid, recent);
      return false;
    }
    recent.push(now);
    jarvisRateLimits.set(uid, recent);
    return true;
  }

  app.post('/api/assistant/jarvis', async (req: Request, res: Response) => {
    const caller = await verifyFirebaseIdToken(req.headers.authorization);
    if (!caller) {
      res.status(401).json({ ok: false, message: 'Sign in with Google to chat with Jarvis.' });
      return;
    }

    if (!checkJarvisRateLimit(caller.uid)) {
      res.status(429).json({
        ok: false,
        message: 'Too many requests to Jarvis. Please wait a minute and try again.',
      });
      return;
    }

    const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
    if (!geminiApiKey) {
      res.status(503).json({
        ok: false,
        message:
          'Jarvis requires a Gemini API key in Settings > Secrets (GEMINI_API_KEY) before responding.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawQuestion = typeof body.question === 'string' ? body.question.trim() : '';
    if (!rawQuestion || rawQuestion.length > 1000) {
      res.status(400).json({
        ok: false,
        message: 'Enter a question between 1 and 1,000 characters.',
      });
      return;
    }

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const cleanHistory: Array<{ role: 'user' | 'assistant'; text: string }> = [];
    for (const item of rawHistory) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const role = rec.role === 'user' || rec.role === 'assistant' ? rec.role : null;
      const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 1000) : '';
      if (role && text) {
        cleanHistory.push({ role, text });
      }
    }

    const ctxObj =
      body.context && typeof body.context === 'object'
        ? (body.context as Record<string, unknown>)
        : {};
    const activeView =
      typeof ctxObj.activeView === 'string' ? ctxObj.activeView.slice(0, 32) : 'home';
    const selectedFiat =
      typeof ctxObj.selectedFiat === 'string' && /^[A-Z]{3}$/.test(ctxObj.selectedFiat)
        ? ctxObj.selectedFiat
        : 'USD';
    const walletConnected = Boolean(ctxObj.walletConnected);
    const vaultUnlocked = Boolean(ctxObj.vaultUnlocked);

    const searchQuery = [
      ...cleanHistory.filter((h) => h.role === 'user').slice(-2).map((h) => h.text),
      rawQuestion,
    ].join(' ');
    const retrievedDocs = retrieveJarvisKnowledge(searchQuery, 4);

    const knowledgeBlock = retrievedDocs
      .map((doc) => `[Doc: ${doc.title}]\n${doc.content}`)
      .join('\n\n');

    const runtimeSummary = [
      `Active screen: ${activeView}`,
      `Display currency: ${selectedFiat}`,
      `Self-custody wallet connected: ${walletConnected ? 'Yes' : 'No'}`,
      `Encrypted signing vault unlocked in memory: ${vaultUnlocked ? 'Yes' : 'No'}`,
      `Paystack server checkout configured: ${Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()) ? 'Yes' : 'No'}`,
      `Platform fee: ₦${getPlatformFeeNgn()} NGN`,
    ].join(' | ');

    const historyBlock =
      cleanHistory.length > 0
        ? `\nRecent conversation:\n${cleanHistory
            .map((h) => `${h.role === 'user' ? 'User' : 'Jarvis'}: ${h.text}`)
            .join('\n')}\n`
        : '';

    const compiledInput = [
      `Live Workspace Context: ${runtimeSummary}`,
      `\nRetrieved Sprint Knowledge Base:\n${knowledgeBlock}`,
      historyBlock,
      `User Question: ${rawQuestion}`,
    ].join('\n');

    const systemInstruction = [
      'You are Jarvis, Sprint Exchange\'s concise, accurate support assistant.',
      'Ground every answer in the Retrieved Sprint Knowledge Base and Live Workspace Context provided.',
      'If something is not supported on Sprint (such as TRC20, XRP, or TRX on-chain deposits/withdrawals), state that clearly and list what is supported instead.',
      'Never ask users for their 12-word recovery phrase, private keys, vault passphrase, or API keys.',
      'Keep answers focused, well-structured, and concise (use short bullet points or 2-4 crisp sentences).',
      'Whenever advising on real mainnet withdrawals or P2P crypto release, remind the user to verify the network and ensure their 12-word recovery phrase is backed up.',
    ].join(' ');

    try {
      const ai = new GoogleGenAI({
        apiKey: geminiApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: compiledInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({
          ok: false,
          message: 'Jarvis returned an empty response. Please try asking again.',
        });
        return;
      }

      res.json({
        ok: true,
        reply,
        sources: retrievedDocs.map((d) => ({ id: d.id, title: d.title })),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Gemini right now.';
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')
          ? 502
          : 502;
      res.status(status).json({
        ok: false,
        message:
          status === 429
            ? 'Jarvis is temporarily busy (rate limit reached). Please wait a moment and retry.'
            : 'Jarvis could not complete that request right now. Check your Gemini API key in Settings > Secrets and try again.',
      });
    }
  });

  // Frontend serving: Vite middleware in dev, dist/ static bundle in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-hmr-websocket-connect',
          enforce: 'post',
          transform(code, id) {
            if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
              const startMarker = 'const transport = normalizeModuleRunnerTransport(';
              const endMarker = 'let willUnload = false;';
              const startIdx = code.indexOf(startMarker);
              const endIdx = code.indexOf(endMarker, startIdx);
              if (startIdx !== -1 && endIdx !== -1) {
                const noopTransport =
                  'const transport = normalizeModuleRunnerTransport({\n' +
                  '  connect() {},\n' +
                  '  disconnect() {},\n' +
                  '  send() {},\n' +
                  '});\n';
                return {
                  code: code.slice(0, startIdx) + noopTransport + code.slice(endIdx),
                  map: null,
                };
              }
            }
            return null;
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/.well-known', express.static(path.join(distDir, '.well-known')));
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sprint server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sprint server:', err);
  process.exit(1);
});
