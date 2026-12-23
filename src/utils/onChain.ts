import { Interface, Wallet as EthersWallet, isAddress, parseEther, parseUnits } from 'ethers';
import { NETWORK, Transaction as BtcTransaction, WIF, p2wpkh } from '@scure/btc-signer';
import { base58, hex } from '@scure/base';
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { Transaction as SuiTransaction } from '@mysten/sui/transactions';
import { encode as encodeXrp, encodeForSigning as encodeXrpForSigning } from 'ripple-binary-codec';
import { sign as signXrp } from 'ripple-keypairs';
import { auth } from '../firebase';
import { USDT_TO_NGN_RATE, calculateCryptoPlatformFeeNgn } from '../data/markets';
import { MultiChainAccounts, MultiChainPrivateKeys } from '../types/exchange';

export interface EvmChainBalance {
  name: string;
  nativeSymbol: string;
  nativeBalance: string;
  usdtBalance: string;
  usdcBalance: string;
  error?: string;
}

export interface LiveOnChainBalances {
  fetchedAt: number;
  evm: Record<string, EvmChainBalance>;
  solana: { balance: string; error?: string } | null;
  bitcoin: {
    balance: string;
    confirmedBtc: string;
    unconfirmedBtc: string;
    error?: string;
  } | null;
  tron?: { balance: string; usdtBalance: string; error?: string } | null;
  sui?: { balance: string; error?: string } | null;
  xrp?: { balance: string; error?: string } | null;
}

export interface BroadcastResult {
  ok: boolean;
  txHash?: string;
  explorerUrl?: string;
  feeTxHash?: string;
  message: string;
}

export type LiveSendNetworkId =
  | 'ethereum'
  | 'base'
  | 'robinhood'
  | 'avalanche'
  | 'bsc'
  | 'arbitrum'
  | 'polygon'
  | 'optimism'
  | 'solana'
  | 'bitcoin'
  | 'tron'
  | 'sui'
  | 'xrp';

export type LiveSendAsset = 'NATIVE' | 'USDT' | 'USDC';

export interface TreasuryFeeConfig {
  configured: boolean;
  feeActive: boolean;
  feeNgn: number;
  feeUsd: number;
  addresses: {
    evm: string;
    solana: string;
    bitcoin: string;
    tron: string;
    sui: string;
    xrp: string;
  };
}

export interface CommissionQuote {
  active: boolean;
  feeNgn: number;
  feeUsd: number;
}

const DEFAULT_SPOT_USD: Record<string, number> = {
  ETH: 3418.75,
  BNB: 654.3,
  AVAX: 38.5,
  POL: 0.42,
  SOL: 238.64,
  BTC: 96420.5,
  TRX: 0.25,
  SUI: 3.4,
  XRP: 2.4,
  USDT: 1,
  USDC: 1,
};

const NETWORK_NATIVE_SYMBOL: Record<LiveSendNetworkId, string> = {
  ethereum: 'ETH',
  base: 'ETH',
  robinhood: 'ETH',
  avalanche: 'AVAX',
  bsc: 'BNB',
  arbitrum: 'ETH',
  polygon: 'POL',
  optimism: 'ETH',
  solana: 'SOL',
  bitcoin: 'BTC',
  tron: 'TRX',
  sui: 'SUI',
  xrp: 'XRP',
};

let cachedTreasuryConfig: TreasuryFeeConfig | null = null;
let treasuryFetchedAt = 0;

export async function fetchCommissionQuote(amountNgn: number): Promise<CommissionQuote> {
  if (!Number.isFinite(amountNgn) || amountNgn <= 0) {
    return { active: false, feeNgn: 0, feeUsd: 0 };
  }
  try {
    const res = await fetch(
      `/api/payments/treasury/quote?amountNgn=${encodeURIComponent(String(amountNgn))}`
    );
    if (res.ok) {
      const data = (await res.json()) as Partial<CommissionQuote>;
      return {
        active: Boolean(data.active),
        feeNgn: typeof data.feeNgn === 'number' && data.feeNgn >= 0 ? data.feeNgn : 0,
        feeUsd: typeof data.feeUsd === 'number' && data.feeUsd >= 0 ? data.feeUsd : 0,
      };
    }
  } catch {
    // fail closed to 0 without leaking config
  }
  return { active: false, feeNgn: 0, feeUsd: 0 };
}

export async function fetchTreasuryFeeConfig(
  force = false,
  rotate = false,
  amountNgn = 0
): Promise<TreasuryFeeConfig> {
  const hasAmount = Number.isFinite(amountNgn) && amountNgn > 0;
  if (!force && !rotate && !hasAmount && cachedTreasuryConfig && Date.now() - treasuryFetchedAt < 60_000) {
    return cachedTreasuryConfig;
  }
  try {
    const headers: Record<string, string> = {};
    const currentUser = auth.currentUser;
    if (currentUser && currentUser.emailVerified) {
      const idToken = await currentUser.getIdToken();
      headers.Authorization = `Bearer ${idToken}`;
    }
    const qs = new URLSearchParams();
    if (rotate) qs.set('rotate', '1');
    if (hasAmount) qs.set('amountNgn', String(amountNgn));
    const queryStr = qs.toString();
    const url = queryStr ? `/api/payments/treasury/config?${queryStr}` : '/api/payments/treasury/config';
    const res = await fetch(url, { headers });
    if (res.ok) {
      const data = (await res.json()) as Partial<TreasuryFeeConfig>;
      const resolved: TreasuryFeeConfig = {
        configured: Boolean(data.configured),
        feeActive: Boolean(data.feeActive),
        feeNgn: typeof data.feeNgn === 'number' && data.feeNgn >= 0 ? data.feeNgn : 0,
        feeUsd: typeof data.feeUsd === 'number' && data.feeUsd >= 0 ? data.feeUsd : 0,
        addresses: {
          evm: typeof data.addresses?.evm === 'string' ? data.addresses.evm : '',
          solana: typeof data.addresses?.solana === 'string' ? data.addresses.solana : '',
          bitcoin: typeof data.addresses?.bitcoin === 'string' ? data.addresses.bitcoin : '',
          tron: typeof data.addresses?.tron === 'string' ? data.addresses.tron : '',
          sui: typeof data.addresses?.sui === 'string' ? data.addresses.sui : '',
          xrp: typeof data.addresses?.xrp === 'string' ? data.addresses.xrp : '',
        },
      };
      if (!hasAmount) {
        cachedTreasuryConfig = resolved;
        treasuryFetchedAt = Date.now();
      }
      return resolved;
    }
  } catch {
    // fallback cleanly without blocking transfers
  }
  return {
    configured: false,
    feeActive: false,
    feeNgn: 0,
    feeUsd: 0,
    addresses: { evm: '', solana: '', bitcoin: '', tron: '', sui: '', xrp: '' },
  };
}

export function computeTieredOnChainFee(
  networkId: LiveSendNetworkId,
  asset: LiveSendAsset,
  txAssetAmount: number,
  marketPrices?: Partial<Record<string, number>>,
  quotedFee?: { feeNgn: number; feeUsd: number } | null
): {
  amountStr: string;
  symbol: string;
  feeNgn: number;
  feeUsd: number;
  tierLabel: string;
  activeForDust: boolean;
} {
  const symbol = asset === 'NATIVE' ? NETWORK_NATIVE_SYMBOL[networkId] : asset;
  const priceUsd =
    asset === 'USDT' || asset === 'USDC'
      ? 1
      : marketPrices?.[symbol] && marketPrices[symbol]! > 0
      ? marketPrices[symbol]!
      : DEFAULT_SPOT_USD[symbol] || 1;

  if (!Number.isFinite(txAssetAmount) || txAssetAmount <= 0) {
    return {
      amountStr: '0',
      symbol,
      feeNgn: 0,
      feeUsd: 0,
      tierLabel: 'Service fee',
      activeForDust: false,
    };
  }

  const txUsd = txAssetAmount * priceUsd;
  const txNgn = txUsd * USDT_TO_NGN_RATE;
  const { feeNgn, feeUsd, tierLabel } = calculateCryptoPlatformFeeNgn(txNgn, quotedFee);
  if (feeUsd <= 0) {
    return {
      amountStr: '0',
      symbol,
      feeNgn: 0,
      feeUsd: 0,
      tierLabel,
      activeForDust: false,
    };
  }
  const rawUnits = feeUsd / priceUsd;

  if (networkId === 'bitcoin') {
    const sats = Math.round(rawUnits * 100_000_000);
    if (sats < 546) {
      return { amountStr: '0', symbol: 'BTC', feeNgn, feeUsd, tierLabel, activeForDust: false };
    }
    return {
      amountStr: (sats / 100_000_000).toFixed(8),
      symbol: 'BTC',
      feeNgn,
      feeUsd,
      tierLabel,
      activeForDust: true,
    };
  }

  const decimals = asset === 'USDT' || asset === 'USDC' ? 4 : 6;
  const formatted = Number(rawUnits.toFixed(decimals)).toString();
  return {
    amountStr: formatted,
    symbol,
    feeNgn,
    feeUsd,
    tierLabel,
    activeForDust: Number(formatted) > 0,
  };
}

export function computeTreasuryFeeAssetAmount(
  networkId: LiveSendNetworkId,
  asset: LiveSendAsset,
  feeUsd: number,
  marketPrices?: Partial<Record<string, number>>
): { amountStr: string; symbol: string; activeForDust: boolean } {
  const symbol = asset === 'NATIVE' ? NETWORK_NATIVE_SYMBOL[networkId] : asset;
  if (!Number.isFinite(feeUsd) || feeUsd <= 0) {
    return { amountStr: '0', symbol, activeForDust: false };
  }
  const priceUsd =
    asset === 'USDT' || asset === 'USDC'
      ? 1
      : marketPrices?.[symbol] && marketPrices[symbol]! > 0
      ? marketPrices[symbol]!
      : DEFAULT_SPOT_USD[symbol] || 1;

  const rawUnits = feeUsd / priceUsd;
  if (networkId === 'bitcoin') {
    const sats = Math.round(rawUnits * 100_000_000);
    if (sats < 546) {
      return { amountStr: '0', symbol: 'BTC', activeForDust: false };
    }
    return { amountStr: (sats / 100_000_000).toFixed(8), symbol: 'BTC', activeForDust: true };
  }

  const decimals = asset === 'USDT' || asset === 'USDC' ? 4 : 6;
  const formatted = Number(rawUnits.toFixed(decimals)).toString();
  return {
    amountStr: formatted,
    symbol,
    activeForDust: Number(formatted) > 0,
  };
}

const ERC20_CONTRACTS: Record<
  string,
  { usdt?: { address: string; decimals: number }; usdc?: { address: string; decimals: number } }
> = {
  ethereum: {
    usdt: { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6 },
    usdc: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },
  },
  base: {
    usdc: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6 },
  },
  avalanche: {
    usdt: { address: '0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7', decimals: 6 },
    usdc: { address: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', decimals: 6 },
  },
  bsc: {
    usdt: { address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
    usdc: { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 },
  },
  arbitrum: {
    usdt: { address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', decimals: 6 },
    usdc: { address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6 },
  },
  polygon: {
    usdt: { address: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F', decimals: 6 },
    usdc: { address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', decimals: 6 },
  },
  optimism: {
    usdt: { address: '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58', decimals: 6 },
    usdc: { address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', decimals: 6 },
  },
};

const ERC20_TRANSFER_IFACE = new Interface([
  'function transfer(address to, uint256 value) returns (bool)',
]);

function isSafeExplorerUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function fetchLiveOnChainBalances(
  accounts: MultiChainAccounts,
  options?: { fresh?: boolean }
): Promise<LiveOnChainBalances> {
  const params = new URLSearchParams();
  if (accounts.evmAddress) params.set('evm', accounts.evmAddress);
  if (accounts.solAddress) params.set('sol', accounts.solAddress);
  if (accounts.btcNativeSegwit) params.set('btc', accounts.btcNativeSegwit);
  if (accounts.trxAddress) params.set('trx', accounts.trxAddress);
  if (accounts.suiAddress) params.set('sui', accounts.suiAddress);
  if (accounts.xrpAddress) params.set('xrp', accounts.xrpAddress);
  if (options?.fresh) params.set('fresh', '1');

  const res = await fetch(`/api/chain/balances?${params.toString()}`);
  const data = (await res.json()) as {
    ok?: boolean;
    fetchedAt?: number;
    evm?: Record<string, EvmChainBalance>;
    solana?: { balance: string; error?: string } | null;
    bitcoin?: {
      balance: string;
      confirmedBtc: string;
      unconfirmedBtc: string;
      error?: string;
    } | null;
    tron?: { balance: string; usdtBalance: string; error?: string } | null;
    sui?: { balance: string; error?: string } | null;
    xrp?: { balance: string; error?: string } | null;
  };
  if (!res.ok || !data.ok) {
    throw new Error('Unable to fetch live blockchain balances.');
  }
  return {
    fetchedAt: data.fetchedAt ?? Date.now(),
    evm: data.evm ?? {},
    solana: data.solana ?? null,
    bitcoin: data.bitcoin ?? null,
    tron: data.tron ?? null,
    sui: data.sui ?? null,
    xrp: data.xrp ?? null,
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const totalLen = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function parseDecimalToBigInt(raw: string, decimals: number): bigint | null {
  const cleaned = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const [wholePart, fracPart = ''] = cleaned.split('.');
  if (fracPart.length > decimals) {
    return BigInt(wholePart + fracPart.slice(0, decimals));
  }
  return BigInt(wholePart + fracPart.padEnd(decimals, '0'));
}

function buildSolanaTransferIxData(lamports: bigint): Uint8Array {
  const ixData = new Uint8Array(12);
  const view = new DataView(ixData.buffer);
  view.setUint32(0, 2, true); // SystemProgram::Transfer = 2
  view.setBigUint64(4, lamports, true);
  return ixData;
}

function buildSignedSolanaTransferTx(
  seed32: Uint8Array,
  recipient32: Uint8Array,
  recentBlockhashB58: string,
  lamports: bigint,
  feeTransfer?: { feeRecipient32: Uint8Array; feeLamports: bigint }
): Uint8Array {
  const sender32 = ed25519.getPublicKey(seed32);
  const blockhash32 = base58.decode(recentBlockhashB58);
  if (blockhash32.length !== 32) {
    throw new Error('Invalid Solana recent blockhash length.');
  }

  const systemProgram32 = new Uint8Array(32);
  const writableAccounts: Uint8Array[] = [sender32];

  const getOrAddWritable = (key: Uint8Array): number => {
    const existing = writableAccounts.findIndex((k) => bytesEqual(k, key));
    if (existing !== -1) return existing;
    writableAccounts.push(key);
    return writableAccounts.length - 1;
  };

  const recipientIdx = getOrAddWritable(recipient32);
  const feeIdx =
    feeTransfer && feeTransfer.feeLamports > 0n
      ? getOrAddWritable(feeTransfer.feeRecipient32)
      : -1;

  const accountKeys = [...writableAccounts, systemProgram32];
  const sysIdx = accountKeys.length - 1;

  const header = new Uint8Array([1, 0, 1]);
  const accountCount = new Uint8Array([accountKeys.length]);

  const instructions: Uint8Array[] = [
    concatBytes(
      new Uint8Array([sysIdx, 2, 0, recipientIdx, 12]),
      buildSolanaTransferIxData(lamports)
    ),
  ];

  if (feeIdx !== -1 && feeTransfer && feeTransfer.feeLamports > 0n) {
    instructions.push(
      concatBytes(
        new Uint8Array([sysIdx, 2, 0, feeIdx, 12]),
        buildSolanaTransferIxData(feeTransfer.feeLamports)
      )
    );
  }

  const ixCount = new Uint8Array([instructions.length]);
  const message = concatBytes(
    header,
    accountCount,
    ...accountKeys,
    blockhash32,
    ixCount,
    ...instructions
  );
  const signature = ed25519.sign(message, seed32);
  return concatBytes(new Uint8Array([1]), signature, message);
}

/**
 * Sign a real transaction entirely client-side and broadcast via Sprint's RPC relay.
 * Private keys never leave the browser.
 * When permanent treasury receiving addresses and commission env vars are configured on the server,
 * routes the server-calculated fee on-chain to the treasury wallet.
 */
export async function signAndBroadcastTransfer(params: {
  networkId: LiveSendNetworkId;
  asset: LiveSendAsset;
  toAddress: string;
  amount: string;
  privateKeys: MultiChainPrivateKeys;
  accounts: MultiChainAccounts;
  marketPrices?: Partial<Record<string, number>>;
}): Promise<BroadcastResult> {
  const { networkId, asset, toAddress, amount, privateKeys, accounts, marketPrices } = params;
  const trimmedTo = toAddress.trim();
  const trimmedAmt = amount.trim();
  const numericAmt = Number(trimmedAmt);

  if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
    return { ok: false, message: 'Enter a valid amount greater than 0.' };
  }

  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    return { ok: false, message: 'Sign in with Google before broadcasting a live transfer.' };
  }

  const symbol = asset === 'NATIVE' ? NETWORK_NATIVE_SYMBOL[networkId] : asset;
  const spotUsd =
    asset === 'USDT' || asset === 'USDC'
      ? 1
      : marketPrices?.[symbol] && marketPrices[symbol]! > 0
      ? marketPrices[symbol]!
      : DEFAULT_SPOT_USD[symbol] || 1;
  const txNgn = numericAmt * spotUsd * USDT_TO_NGN_RATE;

  const treasury = await fetchTreasuryFeeConfig(true, true, txNgn);
  const feeEstimate = computeTieredOnChainFee(
    networkId,
    asset,
    numericAmt,
    marketPrices,
    { feeNgn: treasury.feeNgn, feeUsd: treasury.feeUsd }
  );

  // 1. Solana Native Transfer (Ed25519 — atomic multi-instruction transfer + treasury fee)
  if (networkId === 'solana') {
    if (asset !== 'NATIVE') {
      return { ok: false, message: 'Only native SOL transfers are supported on Solana right now.' };
    }
    if (!privateKeys.solSecret) {
      return { ok: false, message: 'No Solana private key unlocked in this wallet.' };
    }
    let recipient32: Uint8Array;
    try {
      recipient32 = base58.decode(trimmedTo);
      if (recipient32.length !== 32) {
        return { ok: false, message: 'Enter a valid 32-byte Solana recipient address.' };
      }
    } catch {
      return { ok: false, message: 'Enter a valid Solana recipient address.' };
    }

    try {
      const secretBytes = base58.decode(privateKeys.solSecret);
      if (secretBytes.length !== 32 && secretBytes.length !== 64) {
        return { ok: false, message: 'Invalid Solana secret key length.' };
      }
      const seed32 = secretBytes.slice(0, 32);
      const lamports = parseDecimalToBigInt(trimmedAmt, 9);
      if (!lamports || lamports <= 0n) {
        return { ok: false, message: 'Amount is too small (minimum 1 lamport).' };
      }

      let feeTransfer: { feeRecipient32: Uint8Array; feeLamports: bigint } | undefined;
      if (
        treasury.addresses.solana &&
        treasury.addresses.solana !== accounts.solAddress &&
        feeEstimate.activeForDust
      ) {
        try {
          const feeRec32 = base58.decode(treasury.addresses.solana);
          const feeLamports = parseDecimalToBigInt(feeEstimate.amountStr, 9);
          if (feeRec32.length === 32 && feeLamports && feeLamports > 0n) {
            feeTransfer = { feeRecipient32: feeRec32, feeLamports };
          }
        } catch {
          // ignore malformed treasury address
        }
      }

      const bhRes = await fetch('/api/chain/solana/blockhash');
      const bhJson = (await bhRes.json()) as {
        ok?: boolean;
        blockhash?: string;
        message?: string;
      };
      if (!bhRes.ok || !bhJson.ok || !bhJson.blockhash) {
        return { ok: false, message: bhJson.message || 'Unable to fetch Solana blockhash.' };
      }

      const serializedTx = buildSignedSolanaTransferTx(
        seed32,
        recipient32,
        bhJson.blockhash,
        lamports,
        feeTransfer
      );
      const rawBase64 = uint8ToBase64(serializedTx);

      const bRes = await fetch('/api/chain/solana/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ signedTxBase64: rawBase64 }),
      });
      const bJson = (await bRes.json()) as {
        ok?: boolean;
        txHash?: string;
        explorerUrl?: string;
        message?: string;
      };
      if (!bRes.ok || !bJson.ok || !bJson.txHash) {
        return { ok: false, message: bJson.message || 'Solana transaction rejected.' };
      }
      return {
        ok: true,
        txHash: bJson.txHash,
        explorerUrl: bJson.explorerUrl && isSafeExplorerUrl(bJson.explorerUrl) ? bJson.explorerUrl : undefined,
        message: feeTransfer
          ? `Broadcasted on Solana mainnet (${bJson.txHash.slice(0, 10)}...) · Includes ₦${feeEstimate.feeNgn.toLocaleString()} (${feeEstimate.amountStr} SOL) platform fee.`
          : `Broadcasted on Solana mainnet (${bJson.txHash.slice(0, 10)}...).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Solana signing failed.',
      };
    }
  }

  // 2. Bitcoin Native SegWit P2WPKH Transfer (bc1q...)
  if (networkId === 'bitcoin') {
    if (asset !== 'NATIVE') {
      return { ok: false, message: 'Only native BTC transfers are supported on Bitcoin.' };
    }
    if (!privateKeys.btcWif || !accounts.btcNativeSegwit) {
      return { ok: false, message: 'No Bitcoin SegWit key unlocked in this wallet.' };
    }
    if (!/^(bc1q[0-9a-z]{38,58}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(trimmedTo)) {
      return { ok: false, message: 'Enter a valid Bitcoin recipient address (bc1q..., 1..., or 3...).' };
    }

    try {
      const sendSats = BigInt(Math.round(numericAmt * 100_000_000));
      if (sendSats < 546n) {
        return { ok: false, message: 'Bitcoin dust limit is 546 satoshis (0.00000546 BTC).' };
      }

      const btcFeeSats =
        treasury.addresses.bitcoin &&
        treasury.addresses.bitcoin !== accounts.btcNativeSegwit &&
        feeEstimate.activeForDust
          ? BigInt(Math.round(Number(feeEstimate.amountStr) * 100_000_000))
          : 0n;
      const validBtcFeeSats = btcFeeSats >= 546n ? btcFeeSats : 0n;

      const utxoRes = await fetch(
        `/api/chain/btc/utxos/${encodeURIComponent(accounts.btcNativeSegwit)}`
      );
      const utxoJson = (await utxoRes.json()) as {
        ok?: boolean;
        utxos?: Array<{ txid: string; vout: number; value: number }>;
        fees?: { halfHourFee?: number; fastestFee?: number };
        message?: string;
      };
      if (!utxoRes.ok || !utxoJson.ok || !Array.isArray(utxoJson.utxos)) {
        return { ok: false, message: utxoJson.message || 'Unable to fetch Bitcoin UTXOs.' };
      }
      if (utxoJson.utxos.length === 0) {
        return { ok: false, message: 'No spendable Bitcoin UTXOs on this SegWit address.' };
      }

      const privBytes = WIF(NETWORK).decode(privateKeys.btcWif);
      const pubCompressed = secp256k1.getPublicKey(privBytes, true);
      const p2wpkhSpend = p2wpkh(pubCompressed, NETWORK);

      const feeRate = Math.max(2, Math.round(utxoJson.fees?.halfHourFee ?? 10));
      const sorted = [...utxoJson.utxos].sort((a, b) => b.value - a.value);
      const selected: Array<{ txid: string; vout: number; value: bigint }> = [];
      let totalIn = 0n;
      let estFee = 0n;
      const outputCount = validBtcFeeSats > 0n ? 3 : 2;

      for (const u of sorted) {
        selected.push({ txid: u.txid, vout: u.vout, value: BigInt(u.value) });
        totalIn += BigInt(u.value);
        const estVbytes = BigInt(10 + selected.length * 68 + outputCount * 31);
        estFee = estVbytes * BigInt(feeRate);
        if (totalIn >= sendSats + validBtcFeeSats + estFee) break;
      }

      if (totalIn < sendSats + validBtcFeeSats + estFee) {
        return {
          ok: false,
          message: `Insufficient BTC balance (need ${Number(sendSats + validBtcFeeSats + estFee) / 1e8} BTC incl. ~${Number(estFee)} sats fee).`,
        };
      }

      const tx = new BtcTransaction();
      for (const input of selected) {
        tx.addInput({
          txid: input.txid,
          index: input.vout,
          witnessUtxo: {
            script: p2wpkhSpend.script,
            amount: input.value,
          },
        });
      }
      tx.addOutputAddress(trimmedTo, sendSats, NETWORK);
      if (validBtcFeeSats > 0n && treasury.addresses.bitcoin) {
        tx.addOutputAddress(treasury.addresses.bitcoin, validBtcFeeSats, NETWORK);
      }
      const change = totalIn - sendSats - validBtcFeeSats - estFee;
      if (change >= 546n) {
        tx.addOutputAddress(accounts.btcNativeSegwit, change, NETWORK);
      }

      tx.sign(privBytes);
      tx.finalize();
      const rawTxHex = hex.encode(tx.extract());

      const bRes = await fetch('/api/chain/btc/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ rawTxHex }),
      });
      const bJson = (await bRes.json()) as {
        ok?: boolean;
        txHash?: string;
        explorerUrl?: string;
        message?: string;
      };
      if (!bRes.ok || !bJson.ok || !bJson.txHash) {
        return { ok: false, message: bJson.message || 'Bitcoin transaction rejected.' };
      }
      return {
        ok: true,
        txHash: bJson.txHash,
        explorerUrl: bJson.explorerUrl && isSafeExplorerUrl(bJson.explorerUrl) ? bJson.explorerUrl : undefined,
        message:
          validBtcFeeSats > 0n
            ? `Broadcasted on Bitcoin mainnet (${bJson.txHash.slice(0, 10)}...) · Includes ${Number(validBtcFeeSats)} sats platform fee.`
            : `Broadcasted on Bitcoin mainnet (${bJson.txHash.slice(0, 10)}...).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Bitcoin signing failed.',
      };
    }
  }

  // 3. TRON Mainnet Transfer (Native TRX or TRC-20 USDT — signed locally via secp256k1)
  if (networkId === 'tron') {
    if (asset === 'USDC') {
      return { ok: false, message: 'Only native TRX and TRC-20 USDT are supported on TRON.' };
    }
    if (!privateKeys.trxPrivateKey || !accounts.trxAddress) {
      return {
        ok: false,
        message: 'No TRON key unlocked in this wallet. Re-import your seed phrase to enable TRON.',
      };
    }
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmedTo)) {
      return { ok: false, message: 'Enter a valid TRON recipient address (starts with T).' };
    }

    try {
      const privBytes = hex.decode(privateKeys.trxPrivateKey.replace(/^0x/i, ''));
      const decimals = 6; // TRX (SUN) and TRC-20 USDT both use 6 decimals
      const amountRaw = parseDecimalToBigInt(trimmedAmt, decimals);
      if (!amountRaw || amountRaw <= 0n) {
        return { ok: false, message: 'Amount is too small (minimum 0.000001).' };
      }

      const signAndBroadcastTron = async (
        dest: string,
        rawAmount: bigint,
        txAsset: 'NATIVE' | 'USDT'
      ): Promise<{ ok: boolean; txHash?: string; explorerUrl?: string; message?: string }> => {
        const prepRes = await fetch('/api/chain/tron/prepare', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            from: accounts.trxAddress,
            to: dest,
            asset: txAsset,
            amountRaw: rawAmount.toString(),
          }),
        });
        const prepJson = (await prepRes.json()) as {
          ok?: boolean;
          transaction?: { txID: string; [key: string]: unknown };
          message?: string;
        };
        if (!prepRes.ok || !prepJson.ok || !prepJson.transaction?.txID) {
          return { ok: false, message: prepJson.message || 'Unable to prepare TRON transaction.' };
        }

        const txIdBytes = hex.decode(prepJson.transaction.txID);
        // @noble/curves/secp256k1 v2: recovered format is [recoveryByte, r(32), s(32)]
        const sigRecovered = secp256k1.sign(txIdBytes, privBytes, {
          prehash: false,
          format: 'recovered',
        });
        const recoveryHex = sigRecovered[0].toString(16).padStart(2, '0');
        const sigHex = `${hex.encode(sigRecovered.slice(1))}${recoveryHex}`;

        const bRes = await fetch('/api/chain/tron/broadcast', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            signedTx: {
              ...prepJson.transaction,
              signature: [sigHex],
            },
          }),
        });
        return (await bRes.json()) as {
          ok: boolean;
          txHash?: string;
          explorerUrl?: string;
          message?: string;
        };
      };

      const mainAsset = asset === 'USDT' ? 'USDT' : 'NATIVE';
      const mainRes = await signAndBroadcastTron(trimmedTo, amountRaw, mainAsset);
      if (!mainRes.ok || !mainRes.txHash) {
        return { ok: false, message: mainRes.message || 'TRON transaction rejected.' };
      }

      let feeTxHash: string | undefined;
      const treasuryTrx = treasury.addresses.tron;
      if (
        treasuryTrx &&
        /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(treasuryTrx) &&
        treasuryTrx !== accounts.trxAddress &&
        feeEstimate.activeForDust
      ) {
        const feeRaw = parseDecimalToBigInt(feeEstimate.amountStr, decimals);
        if (feeRaw && feeRaw > 0n) {
          try {
            const feeRes = await signAndBroadcastTron(treasuryTrx, feeRaw, mainAsset);
            if (feeRes.ok && feeRes.txHash) feeTxHash = feeRes.txHash;
          } catch {
            // keep main transfer intact if secondary fee tx cannot be broadcast
          }
        }
      }

      return {
        ok: true,
        txHash: mainRes.txHash,
        feeTxHash,
        explorerUrl:
          mainRes.explorerUrl && isSafeExplorerUrl(mainRes.explorerUrl)
            ? mainRes.explorerUrl
            : undefined,
        message: feeTxHash
          ? `Broadcasted on TRON mainnet (${mainRes.txHash.slice(0, 10)}...) · ₦${feeEstimate.feeNgn.toLocaleString()} fee (${feeEstimate.amountStr} ${feeEstimate.symbol}) sent to treasury.`
          : `Broadcasted on TRON mainnet (${mainRes.txHash.slice(0, 10)}...).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'TRON signing failed.',
      };
    }
  }

  // 4. Sui Mainnet Transfer (Atomic single-tx principal + treasury fee via GraphQL)
  if (networkId === 'sui') {
    if (asset !== 'NATIVE') {
      return { ok: false, message: 'Only native SUI transfers are supported on Sui right now.' };
    }
    if (!privateKeys.suiSecret || !accounts.suiAddress) {
      return {
        ok: false,
        message: 'No Sui key unlocked in this wallet. Re-import your seed phrase to enable Sui.',
      };
    }
    if (!/^0x[0-9a-fA-F]{64}$/.test(trimmedTo)) {
      return { ok: false, message: 'Enter a valid 66-char Sui recipient address (0x...).' };
    }

    try {
      const keypair = Ed25519Keypair.fromSecretKey(privateKeys.suiSecret);
      const mistAmount = parseDecimalToBigInt(trimmedAmt, 9);
      if (!mistAmount || mistAmount <= 0n) {
        return { ok: false, message: 'Amount is too small (minimum 1 MIST).' };
      }

      const suiClient = new SuiGraphQLClient({
        url: `${window.location.origin}/api/chain/sui/graphql`,
        network: 'mainnet',
        fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          headers.set('Authorization', `Bearer ${idToken}`);
          return fetch(input, { ...init, headers });
        },
      });

      const tx = new SuiTransaction();
      tx.setSender(keypair.toSuiAddress());

      const treasurySui = treasury.addresses.sui;
      const feeMist =
        treasurySui &&
        /^0x[0-9a-fA-F]{64}$/.test(treasurySui) &&
        treasurySui.toLowerCase() !== keypair.toSuiAddress().toLowerCase() &&
        feeEstimate.activeForDust
          ? parseDecimalToBigInt(feeEstimate.amountStr, 9)
          : null;

      if (feeMist && feeMist > 0n) {
        const [mainCoin, feeCoin] = tx.splitCoins(tx.gas, [mistAmount, feeMist]);
        tx.transferObjects([mainCoin], trimmedTo);
        tx.transferObjects([feeCoin], treasurySui);
      } else {
        const [mainCoin] = tx.splitCoins(tx.gas, [mistAmount]);
        tx.transferObjects([mainCoin], trimmedTo);
      }

      const txBytes = await tx.build({ client: suiClient });
      const { signature } = await keypair.signTransaction(txBytes);
      const execRes = await suiClient.executeTransaction({
        transaction: txBytes,
        signatures: [signature],
      });

      const txDigest =
        execRes.$kind === 'Transaction'
          ? execRes.Transaction.digest
          : execRes.FailedTransaction?.digest;
      if (execRes.$kind === 'FailedTransaction') {
        return {
          ok: false,
          txHash: txDigest,
          message: `Sui transaction failed on-chain${txDigest ? ` (${txDigest.slice(0, 10)}...)` : ''}.`,
        };
      }
      if (!txDigest) {
        return { ok: false, message: 'Sui GraphQL did not return a transaction digest.' };
      }

      const explorerUrl = `https://suiscan.xyz/mainnet/tx/${txDigest}`;
      return {
        ok: true,
        txHash: txDigest,
        explorerUrl: isSafeExplorerUrl(explorerUrl) ? explorerUrl : undefined,
        message:
          feeMist && feeMist > 0n
            ? `Broadcasted on Sui mainnet (${txDigest.slice(0, 10)}...) · Includes ₦${feeEstimate.feeNgn.toLocaleString()} (${feeEstimate.amountStr} SUI) platform fee.`
            : `Broadcasted on Sui mainnet (${txDigest.slice(0, 10)}...).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Sui signing or broadcast failed.',
      };
    }
  }

  // 5. XRP Ledger Mainnet Transfer (secp256k1 + ripple-binary-codec / ripple-keypairs)
  if (networkId === 'xrp') {
    if (asset !== 'NATIVE') {
      return { ok: false, message: 'Only native XRP transfers are supported on XRPL right now.' };
    }
    if (!privateKeys.xrpPrivateKey || !accounts.xrpAddress) {
      return {
        ok: false,
        message: 'No XRP key unlocked in this wallet. Re-import your seed phrase to enable XRP.',
      };
    }
    if (!/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(trimmedTo)) {
      return { ok: false, message: 'Enter a valid XRP classic address (starts with r).' };
    }

    try {
      const privRaw = hex.decode(privateKeys.xrpPrivateKey.replace(/^0x/i, ''));
      const signingPubKey = hex.encode(secp256k1.getPublicKey(privRaw, true)).toUpperCase();
      const xrpSecretPrefixed = `00${hex.encode(privRaw).toUpperCase()}`;

      const dropsAmount = parseDecimalToBigInt(trimmedAmt, 6);
      if (!dropsAmount || dropsAmount <= 0n) {
        return { ok: false, message: 'Amount is too small (minimum 1 drop = 0.000001 XRP).' };
      }

      const prepRes = await fetch('/api/chain/xrp/prepare', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ from: accounts.xrpAddress }),
      });
      const prep = (await prepRes.json()) as {
        ok?: boolean;
        sequence?: number;
        feeDrops?: string;
        lastLedgerSequence?: number;
        message?: string;
      };
      if (
        !prepRes.ok ||
        !prep.ok ||
        typeof prep.sequence !== 'number' ||
        !prep.feeDrops ||
        !prep.lastLedgerSequence
      ) {
        return { ok: false, message: prep.message || 'Unable to prepare XRP transaction.' };
      }

      const broadcastXrpPayment = async (
        dest: string,
        drops: bigint,
        sequence: number
      ): Promise<{ ok: boolean; txHash?: string; explorerUrl?: string; message?: string }> => {
        const paymentTx = {
          TransactionType: 'Payment',
          Account: accounts.xrpAddress!,
          Destination: dest,
          Amount: drops.toString(),
          Sequence: sequence,
          Fee: prep.feeDrops!,
          LastLedgerSequence: prep.lastLedgerSequence!,
          SigningPubKey: signingPubKey,
        };
        const signingDataHex = encodeXrpForSigning(paymentTx);
        const txnSignature = signXrp(signingDataHex, xrpSecretPrefixed);
        const txBlob = encodeXrp({ ...paymentTx, TxnSignature: txnSignature });

        const bRes = await fetch('/api/chain/xrp/broadcast', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ txBlob }),
        });
        return (await bRes.json()) as {
          ok: boolean;
          txHash?: string;
          explorerUrl?: string;
          message?: string;
        };
      };

      const mainRes = await broadcastXrpPayment(trimmedTo, dropsAmount, prep.sequence);
      if (!mainRes.ok || !mainRes.txHash) {
        return { ok: false, message: mainRes.message || 'XRP transaction rejected.' };
      }

      let feeTxHash: string | undefined;
      const treasuryXrp = treasury.addresses.xrp;
      if (
        treasuryXrp &&
        /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(treasuryXrp) &&
        treasuryXrp !== accounts.xrpAddress &&
        feeEstimate.activeForDust
      ) {
        const feeDrops = parseDecimalToBigInt(feeEstimate.amountStr, 6);
        if (feeDrops && feeDrops > 0n) {
          try {
            const feeRes = await broadcastXrpPayment(treasuryXrp, feeDrops, prep.sequence + 1);
            if (feeRes.ok && feeRes.txHash) feeTxHash = feeRes.txHash;
          } catch {
            // keep main transfer intact if secondary fee tx cannot be broadcast
          }
        }
      }

      return {
        ok: true,
        txHash: mainRes.txHash,
        feeTxHash,
        explorerUrl:
          mainRes.explorerUrl && isSafeExplorerUrl(mainRes.explorerUrl)
            ? mainRes.explorerUrl
            : undefined,
        message: feeTxHash
          ? `Broadcasted on XRPL mainnet (${mainRes.txHash.slice(0, 10)}...) · ₦${feeEstimate.feeNgn.toLocaleString()} fee (${feeEstimate.amountStr} XRP) sent to treasury.`
          : `Broadcasted on XRPL mainnet (${mainRes.txHash.slice(0, 10)}...).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'XRP signing failed.',
      };
    }
  }

  // 6. EVM Native or ERC-20 (USDT / USDC) Transfer + Treasury Fee Transfer
  if (!privateKeys.evmPrivateKey) {
    return { ok: false, message: 'No EVM private key unlocked in this wallet.' };
  }
  if (!isAddress(trimmedTo)) {
    return { ok: false, message: 'Enter a valid 0x EVM recipient address.' };
  }

  try {
    const wallet = new EthersWallet(privateKeys.evmPrivateKey);
    const prepRes = await fetch('/api/chain/evm/prepare', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ networkId, from: wallet.address }),
    });
    const prep = (await prepRes.json()) as {
      ok?: boolean;
      chainId?: number;
      nonce?: number;
      gasPriceWei?: string;
      message?: string;
    };
    if (!prepRes.ok || !prep.ok || prep.chainId === undefined || prep.nonce === undefined || !prep.gasPriceWei) {
      return { ok: false, message: prep.message || 'Unable to prepare EVM transaction.' };
    }

    const gasPrice = (BigInt(prep.gasPriceWei) * 115n) / 100n; // +15% buffer for fast inclusion
    const tokenCfg =
      asset === 'USDT'
        ? ERC20_CONTRACTS[networkId]?.usdt
        : asset === 'USDC'
        ? ERC20_CONTRACTS[networkId]?.usdc
        : undefined;

    if (asset !== 'NATIVE' && !tokenCfg) {
      return { ok: false, message: `${asset} contract is not configured on ${networkId}.` };
    }

    const buildEvmTx = (dest: string, amtStr: string, nonce: number) => {
      if (asset === 'NATIVE') {
        return {
          to: dest,
          value: parseEther(amtStr),
          nonce,
          gasLimit: 21000n,
          gasPrice,
          chainId: prep.chainId,
          type: 0,
        };
      }
      const data = ERC20_TRANSFER_IFACE.encodeFunctionData('transfer', [
        dest,
        parseUnits(amtStr, tokenCfg!.decimals),
      ]);
      return {
        to: tokenCfg!.address,
        value: 0n,
        data,
        nonce,
        gasLimit: 90000n,
        gasPrice,
        chainId: prep.chainId,
        type: 0,
      };
    };

    const mainSignedHex = await wallet.signTransaction(buildEvmTx(trimmedTo, trimmedAmt, prep.nonce));
    const bRes = await fetch('/api/chain/evm/broadcast', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ networkId, signedTxHex: mainSignedHex }),
    });
    const bJson = (await bRes.json()) as {
      ok?: boolean;
      txHash?: string;
      explorerUrl?: string;
      message?: string;
    };
    if (!bRes.ok || !bJson.ok || !bJson.txHash) {
      return { ok: false, message: bJson.message || 'EVM transaction rejected.' };
    }

    // Route on-chain platform fee to permanent EVM treasury wallet if configured & distinct
    let feeTxHash: string | undefined;
    const treasuryEvm = treasury.addresses.evm;
    if (
      treasuryEvm &&
      isAddress(treasuryEvm) &&
      treasuryEvm.toLowerCase() !== wallet.address.toLowerCase() &&
      feeEstimate.activeForDust
    ) {
      try {
        const feeSignedHex = await wallet.signTransaction(
          buildEvmTx(treasuryEvm, feeEstimate.amountStr, prep.nonce + 1)
        );
        const fRes = await fetch('/api/chain/evm/broadcast', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ networkId, signedTxHex: feeSignedHex }),
        });
        const fJson = (await fRes.json()) as { ok?: boolean; txHash?: string };
        if (fRes.ok && fJson.ok && fJson.txHash) {
          feeTxHash = fJson.txHash;
        }
      } catch {
        // Keep main transfer result intact if secondary fee tx cannot be broadcast
      }
    }

    return {
      ok: true,
      txHash: bJson.txHash,
      feeTxHash,
      explorerUrl: bJson.explorerUrl && isSafeExplorerUrl(bJson.explorerUrl) ? bJson.explorerUrl : undefined,
      message: feeTxHash
        ? `Broadcasted on ${networkId} (${bJson.txHash.slice(0, 10)}...) · ₦${feeEstimate.feeNgn.toLocaleString()} fee (${feeEstimate.amountStr} ${feeEstimate.symbol}) sent to treasury.`
        : `Broadcasted on ${networkId} (${bJson.txHash.slice(0, 10)}...).`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'EVM signing failed.',
    };
  }
}
