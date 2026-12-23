import { Interface, Wallet as EthersWallet, isAddress, parseEther, parseUnits } from 'ethers';
import { NETWORK, Transaction as BtcTransaction, WIF, p2wpkh } from '@scure/btc-signer';
import { base58, hex } from '@scure/base';
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { auth } from '../firebase';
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
}

export interface BroadcastResult {
  ok: boolean;
  txHash?: string;
  explorerUrl?: string;
  message: string;
}

export type LiveSendNetworkId =
  | 'ethereum'
  | 'base'
  | 'bsc'
  | 'arbitrum'
  | 'polygon'
  | 'optimism'
  | 'solana'
  | 'bitcoin';

export type LiveSendAsset = 'NATIVE' | 'USDT' | 'USDC';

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
  };
  if (!res.ok || !data.ok) {
    throw new Error('Unable to fetch live blockchain balances.');
  }
  return {
    fetchedAt: data.fetchedAt ?? Date.now(),
    evm: data.evm ?? {},
    solana: data.solana ?? null,
    bitcoin: data.bitcoin ?? null,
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

function buildSignedSolanaTransferTx(
  seed32: Uint8Array,
  recipient32: Uint8Array,
  recentBlockhashB58: string,
  lamports: bigint
): Uint8Array {
  const sender32 = ed25519.getPublicKey(seed32);
  const blockhash32 = base58.decode(recentBlockhashB58);
  if (blockhash32.length !== 32) {
    throw new Error('Invalid Solana recent blockhash length.');
  }

  const systemProgram32 = new Uint8Array(32);
  const isSelf = bytesEqual(sender32, recipient32);
  const accountKeys = isSelf
    ? [sender32, systemProgram32]
    : [sender32, recipient32, systemProgram32];

  const header = new Uint8Array([1, 0, 1]);
  const accountCount = new Uint8Array([accountKeys.length]);
  const ixCount = new Uint8Array([1]);
  const progIdx = new Uint8Array([isSelf ? 1 : 2]);
  const acctIndices = new Uint8Array([2, 0, isSelf ? 0 : 1]);
  const ixDataLen = new Uint8Array([12]);
  const ixData = new Uint8Array(12);
  const view = new DataView(ixData.buffer);
  view.setUint32(0, 2, true); // SystemProgram::Transfer = 2
  view.setBigUint64(4, lamports, true);

  const message = concatBytes(
    header,
    accountCount,
    ...accountKeys,
    blockhash32,
    ixCount,
    progIdx,
    acctIndices,
    ixDataLen,
    ixData
  );
  const signature = ed25519.sign(message, seed32);
  return concatBytes(new Uint8Array([1]), signature, message);
}

/**
 * Sign a real transaction entirely client-side and broadcast via Sprint's RPC relay.
 * Private keys never leave the browser.
 */
export async function signAndBroadcastTransfer(params: {
  networkId: LiveSendNetworkId;
  asset: LiveSendAsset;
  toAddress: string;
  amount: string;
  privateKeys: MultiChainPrivateKeys;
  accounts: MultiChainAccounts;
}): Promise<BroadcastResult> {
  const { networkId, asset, toAddress, amount, privateKeys, accounts } = params;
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

  // 1. Solana Native Transfer (Ed25519)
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

      const bhRes = await fetch('/api/chain/solana/blockhash');
      const bhJson = (await bhRes.json()) as {
        ok?: boolean;
        blockhash?: string;
        message?: string;
      };
      if (!bhRes.ok || !bhJson.ok || !bhJson.blockhash) {
        return { ok: false, message: bhJson.message || 'Unable to fetch Solana blockhash.' };
      }

      const serializedTx = buildSignedSolanaTransferTx(seed32, recipient32, bhJson.blockhash, lamports);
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
        message: `Broadcasted on Solana mainnet (${bJson.txHash.slice(0, 10)}...).`,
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

      for (const u of sorted) {
        selected.push({ txid: u.txid, vout: u.vout, value: BigInt(u.value) });
        totalIn += BigInt(u.value);
        const estVbytes = BigInt(10 + selected.length * 68 + 2 * 31);
        estFee = estVbytes * BigInt(feeRate);
        if (totalIn >= sendSats + estFee) break;
      }

      if (totalIn < sendSats + estFee) {
        return {
          ok: false,
          message: `Insufficient BTC balance (need ${Number(sendSats + estFee) / 1e8} BTC incl. ~${Number(estFee)} sats fee).`,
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
      const change = totalIn - sendSats - estFee;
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
        message: `Broadcasted on Bitcoin mainnet (${bJson.txHash.slice(0, 10)}...).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Bitcoin signing failed.',
      };
    }
  }

  // 3. EVM Native or ERC-20 (USDT / USDC) Transfer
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
    let txRequest;

    if (asset === 'NATIVE') {
      txRequest = {
        to: trimmedTo,
        value: parseEther(trimmedAmt),
        nonce: prep.nonce,
        gasLimit: 21000n,
        gasPrice,
        chainId: prep.chainId,
        type: 0,
      };
    } else {
      const tokenCfg =
        asset === 'USDT' ? ERC20_CONTRACTS[networkId]?.usdt : ERC20_CONTRACTS[networkId]?.usdc;
      if (!tokenCfg) {
        return { ok: false, message: `${asset} contract is not configured on ${networkId}.` };
      }
      const data = ERC20_TRANSFER_IFACE.encodeFunctionData('transfer', [
        trimmedTo,
        parseUnits(trimmedAmt, tokenCfg.decimals),
      ]);
      txRequest = {
        to: tokenCfg.address,
        value: 0n,
        data,
        nonce: prep.nonce,
        gasLimit: 90000n,
        gasPrice,
        chainId: prep.chainId,
        type: 0,
      };
    }

    const signedTxHex = await wallet.signTransaction(txRequest);
    const bRes = await fetch('/api/chain/evm/broadcast', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ networkId, signedTxHex }),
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
    return {
      ok: true,
      txHash: bJson.txHash,
      explorerUrl: bJson.explorerUrl && isSafeExplorerUrl(bJson.explorerUrl) ? bJson.explorerUrl : undefined,
      message: `Broadcasted on ${networkId} (${bJson.txHash.slice(0, 10)}...).`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'EVM signing failed.',
    };
  }
}
