import {
  generateMnemonic,
  mnemonicToSeed,
  validateMnemonic,
} from '@scure/bip39';
import { wordlist as englishWordlist } from '@scure/bip39/wordlists/english.js';
import { HDKey } from '@scure/bip32';
import { NETWORK, WIF, p2pkh, p2wpkh } from '@scure/btc-signer';
import { base58, createBase58check, hex } from '@scure/base';
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { deriveAddress as deriveXrpAddress } from 'ripple-keypairs';
import { HDNodeWallet, Wallet as EthersWallet } from 'ethers';
import { EvmNetworkId, MultiChainAccounts, MultiChainPrivateKeys } from '../types/exchange';

export interface EvmNetworkConfig {
  id: EvmNetworkId;
  name: string;
  chainIdHex: string;
  chainIdDec: number;
  nativeSymbol: string;
  badge: string;
  explorerTxUrl: string;
  explorerAddressUrl: string;
}

export const EVM_NETWORKS: EvmNetworkConfig[] = [
  {
    id: 'ethereum',
    name: 'Ethereum Mainnet',
    chainIdHex: '0x1',
    chainIdDec: 1,
    nativeSymbol: 'ETH',
    badge: 'ETH',
    explorerTxUrl: 'https://etherscan.io/tx/',
    explorerAddressUrl: 'https://etherscan.io/address/',
  },
  {
    id: 'base',
    name: 'Base',
    chainIdHex: '0x2105',
    chainIdDec: 8453,
    nativeSymbol: 'ETH',
    badge: 'BASE',
    explorerTxUrl: 'https://basescan.org/tx/',
    explorerAddressUrl: 'https://basescan.org/address/',
  },
  {
    id: 'robinhood',
    name: 'Robinhood Chain',
    chainIdHex: '0x1237',
    chainIdDec: 4663,
    nativeSymbol: 'ETH',
    badge: 'RH',
    explorerTxUrl: 'https://robinhoodchain.blockscout.com/tx/',
    explorerAddressUrl: 'https://robinhoodchain.blockscout.com/address/',
  },
  {
    id: 'avalanche',
    name: 'Avalanche C-Chain',
    chainIdHex: '0xa86a',
    chainIdDec: 43114,
    nativeSymbol: 'AVAX',
    badge: 'AVAX',
    explorerTxUrl: 'https://snowtrace.io/tx/',
    explorerAddressUrl: 'https://snowtrace.io/address/',
  },
  {
    id: 'bsc',
    name: 'BNB Smart Chain',
    chainIdHex: '0x38',
    chainIdDec: 56,
    nativeSymbol: 'BNB',
    badge: 'BNB',
    explorerTxUrl: 'https://bscscan.com/tx/',
    explorerAddressUrl: 'https://bscscan.com/address/',
  },
  {
    id: 'arbitrum',
    name: 'Arbitrum One',
    chainIdHex: '0xa4b1',
    chainIdDec: 42161,
    nativeSymbol: 'ETH',
    badge: 'ARB',
    explorerTxUrl: 'https://arbiscan.io/tx/',
    explorerAddressUrl: 'https://arbiscan.io/address/',
  },
  {
    id: 'polygon',
    name: 'Polygon PoS',
    chainIdHex: '0x89',
    chainIdDec: 137,
    nativeSymbol: 'POL',
    badge: 'POL',
    explorerTxUrl: 'https://polygonscan.com/tx/',
    explorerAddressUrl: 'https://polygonscan.com/address/',
  },
  {
    id: 'optimism',
    name: 'OP Mainnet',
    chainIdHex: '0xa',
    chainIdDec: 10,
    nativeSymbol: 'ETH',
    badge: 'OP',
    explorerTxUrl: 'https://optimistic.etherscan.io/tx/',
    explorerAddressUrl: 'https://optimistic.etherscan.io/address/',
  },
];

const ED25519_CURVE = new TextEncoder().encode('ed25519 seed');
const HARDENED_OFFSET = 0x80000000;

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

function ser32BE(index: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, index >>> 0, false);
  return buf;
}

/** Standard SLIP-0010 Ed25519 hardened key derivation (matches Phantom & Solflare) */
function deriveSlip10Ed25519(seed: Uint8Array, pathSegments: number[]): {
  privateKey: Uint8Array;
  publicKey: Uint8Array;
} {
  let digest = hmac(sha512, ED25519_CURVE, seed);
  let key = digest.slice(0, 32);
  let chainCode = digest.slice(32, 64);

  for (const segment of pathSegments) {
    const hardenedIndex = (segment | HARDENED_OFFSET) >>> 0;
    const data = concatBytes(new Uint8Array([0]), key, ser32BE(hardenedIndex));
    digest = hmac(sha512, chainCode, data);
    key = digest.slice(0, 32);
    chainCode = digest.slice(32, 64);
  }

  const publicKey = ed25519.getPublicKey(key);
  return { privateKey: key, publicKey };
}

/** Generate a genuine BIP-39 12-word or 24-word mnemonic with valid checksum */
export function generateSeedPhrase(wordCount: 12 | 24 = 12): string[] {
  const strength = wordCount === 24 ? 256 : 128;
  return generateMnemonic(englishWordlist, strength).split(' ');
}

/**
 * Derive real, industry-standard multi-chain accounts & private keys from a BIP-39 mnemonic:
 * - Ethereum / Base / BNB / Arbitrum / Polygon / Optimism / Robinhood EVM: m/44'/60'/0'/0/0
 *   (Matches MetaMask, Phantom EVM, Trust Wallet, Coinbase Wallet, Ledger)
 * - Solana (Ed25519 SLIP-0010): m/44'/501'/0'/0'
 *   (Matches Phantom & Solflare)
 * - Bitcoin Native SegWit P2WPKH (bc1q...): m/84'/0'/0'/0/0
 * - Bitcoin Legacy P2PKH (1...): m/44'/0'/0'/0/0
 *   (Matches Trust Wallet, Exodus, BlueWallet, Ledger)
 */
export async function deriveWalletFromSeed(seedPhrase: string[]): Promise<{
  accounts: MultiChainAccounts;
  privateKeys: MultiChainPrivateKeys;
}> {
  const mnemonic = seedPhrase
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .join(' ');

  if (!validateMnemonic(mnemonic, englishWordlist)) {
    throw new Error('Invalid BIP-39 recovery phrase checksum.');
  }

  const seed = await mnemonicToSeed(mnemonic);
  const master = HDKey.fromMasterSeed(seed);

  // 1. EVM (m/44'/60'/0'/0/0)
  const evmNode = master.derive("m/44'/60'/0'/0/0");
  if (!evmNode.privateKey) {
    throw new Error('Failed to derive EVM private key.');
  }
  const evmPrivateKey = `0x${hex.encode(evmNode.privateKey)}`;
  const evmWallet = new EthersWallet(evmPrivateKey);
  const evmAddress = evmWallet.address;

  // 2. Solana (SLIP-0010 Ed25519 m/44'/501'/0'/0')
  const sol = deriveSlip10Ed25519(seed, [44, 501, 0, 0]);
  const solSecretBytes = concatBytes(sol.privateKey, sol.publicKey); // 64-byte Solana standard
  const solAddress = base58.encode(sol.publicKey);
  const solSecret = base58.encode(solSecretBytes);

  // 3. Bitcoin Native SegWit P2WPKH (m/84'/0'/0'/0/0) — bc1q...
  const btcSegwitNode = master.derive("m/84'/0'/0'/0/0");
  if (!btcSegwitNode.privateKey || !btcSegwitNode.publicKey) {
    throw new Error('Failed to derive Bitcoin SegWit key.');
  }
  const btcSegwitPayment = p2wpkh(btcSegwitNode.publicKey, NETWORK);
  const btcNativeSegwit = btcSegwitPayment.address || '';
  const btcWif = WIF(NETWORK).encode(btcSegwitNode.privateKey);

  // 4. Bitcoin Legacy P2PKH (m/44'/0'/0'/0/0) — 1...
  const btcLegacyNode = master.derive("m/44'/0'/0'/0/0");
  if (!btcLegacyNode.publicKey) {
    throw new Error('Failed to derive Bitcoin Legacy key.');
  }
  const btcLegacyPayment = p2pkh(btcLegacyNode.publicKey, NETWORK);
  const btcLegacy = btcLegacyPayment.address || '';

  // 5. TRON Mainnet (m/44'/195'/0'/0/0) — T... Base58Check
  const trxNode = master.derive("m/44'/195'/0'/0/0");
  if (!trxNode.privateKey) {
    throw new Error('Failed to derive TRON private key.');
  }
  const trxPrivateKey = hex.encode(trxNode.privateKey);
  const trxPubUncompressed = secp256k1.getPublicKey(trxNode.privateKey, false); // 65 bytes (0x04...)
  const trxHash = keccak_256(trxPubUncompressed.slice(1)); // last 20 bytes
  const trxAddrBytes = new Uint8Array(21);
  trxAddrBytes[0] = 0x41;
  trxAddrBytes.set(trxHash.slice(12), 1);
  const trxAddress = b58checkBrowser.encode(trxAddrBytes);

  // 6. Sui Mainnet (SLIP-0010 Ed25519 m/44'/784'/0'/0'/0') — 0x... 64-hex
  const suiDerived = deriveSlip10Ed25519(seed, [44, 784, 0, 0, 0]);
  const suiKeypair = Ed25519Keypair.fromSecretKey(suiDerived.privateKey);
  const suiAddress = suiKeypair.getPublicKey().toSuiAddress();
  const suiSecret = suiKeypair.getSecretKey();

  // 7. XRP Ledger Mainnet (m/44'/144'/0'/0/0) — r... classic address
  const xrpNode = master.derive("m/44'/144'/0'/0/0");
  if (!xrpNode.privateKey || !xrpNode.publicKey) {
    throw new Error('Failed to derive XRP private key.');
  }
  const xrpPrivateKey = hex.encode(xrpNode.privateKey).toUpperCase();
  const xrpAddress = deriveXrpAddress(hex.encode(xrpNode.publicKey).toUpperCase());

  return {
    accounts: {
      btcNativeSegwit,
      btcLegacy,
      solAddress,
      evmAddress,
      trxAddress,
      suiAddress,
      xrpAddress,
    },
    privateKeys: {
      btcWif,
      solSecret,
      evmPrivateKey,
      trxPrivateKey,
      suiSecret,
      xrpPrivateKey,
    },
  };
}

/**
 * Import an authentic single-chain private key:
 * - EVM 64-hex private key (with or without 0x) -> real ethers.Wallet address
 * - Bitcoin WIF private key (K/L/5...) -> real SegWit (bc1q) & Legacy (1...) addresses
 * - Solana Base58 private key (64-byte secret or 32-byte seed) -> real Ed25519 address
 */
export async function deriveWalletFromPrivateKey(rawKey: string): Promise<{
  ok: boolean;
  message: string;
  accounts?: MultiChainAccounts;
  privateKeys?: MultiChainPrivateKeys;
}> {
  const key = rawKey.trim();

  // EVM Hex Private Key
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(key)) {
    try {
      const normalized = key.startsWith('0x') ? key : `0x${key}`;
      const wallet = new EthersWallet(normalized);
      return {
        ok: true,
        message: 'Real EVM private key imported.',
        accounts: {
          evmAddress: wallet.address,
          solAddress: '',
          btcNativeSegwit: '',
          btcLegacy: '',
        },
        privateKeys: {
          evmPrivateKey: normalized,
        },
      };
    } catch {
      return { ok: false, message: 'Invalid EVM private key.' };
    }
  }

  // Bitcoin WIF Private Key
  if (/^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(key)) {
    try {
      const privBytes = WIF(NETWORK).decode(key);
      const pubCompressed = secp256k1.getPublicKey(privBytes, true);
      const segwitAddr = p2wpkh(pubCompressed, NETWORK).address || '';
      const legacyAddr = p2pkh(pubCompressed, NETWORK).address || '';
      return {
        ok: true,
        message: 'Real Bitcoin WIF key imported.',
        accounts: {
          evmAddress: '',
          solAddress: '',
          btcNativeSegwit: segwitAddr,
          btcLegacy: legacyAddr,
        },
        privateKeys: {
          btcWif: key,
        },
      };
    } catch {
      return { ok: false, message: 'Invalid Bitcoin WIF checksum or key.' };
    }
  }

  // Solana Base58 Secret Key (64-byte keypair or 32-byte seed)
  if (/^[1-9A-HJ-NP-Za-km-z]{43,90}$/.test(key)) {
    try {
      const decoded = base58.decode(key);
      if (decoded.length === 64 || decoded.length === 32) {
        const seed32 = decoded.slice(0, 32);
        const pub32 = ed25519.getPublicKey(seed32);
        const fullSecret = concatBytes(seed32, pub32);
        return {
          ok: true,
          message: 'Real Solana private key imported.',
          accounts: {
            evmAddress: '',
            solAddress: base58.encode(pub32),
            btcNativeSegwit: '',
            btcLegacy: '',
          },
          privateKeys: {
            solSecret: base58.encode(fullSecret),
          },
        };
      }
    } catch {
      // fall through
    }
  }

  return {
    ok: false,
    message:
      'Invalid private key format or checksum. Enter a valid 64-char EVM hex key (0x...), Bitcoin WIF key (K/L/5...), or Solana Base58 secret key.',
  };
}

/** Parse and strictly validate a genuine BIP-39 12-word or 24-word recovery phrase */
export function validateSeedPhraseInput(raw: string): {
  ok: boolean;
  words: string[];
  message?: string;
} {
  const words = raw
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length !== 12 && words.length !== 24) {
    return {
      ok: false,
      words: [],
      message: `Enter a valid 12-word or 24-word BIP-39 recovery phrase (found ${words.length} words).`,
    };
  }
  const normalized = words.join(' ');
  if (!validateMnemonic(normalized, englishWordlist)) {
    return {
      ok: false,
      words: [],
      message:
        'Invalid BIP-39 recovery phrase. Check spelling and word order against the standard 2,048-word list.',
    };
  }
  return { ok: true, words };
}

/** Sign an EIP-191 personal message using a real EVM private key */
export async function signEvmPersonalMessage(
  privateKey: string,
  message: string
): Promise<string> {
  const wallet = new EthersWallet(privateKey);
  return wallet.signMessage(message);
}

/** Helper to read primary display address for any wallet (multi-chain or single-chain import) */
export function getPrimaryAddressFromAccounts(accounts: MultiChainAccounts): string {
  return accounts.evmAddress || accounts.solAddress || accounts.btcNativeSegwit || accounts.btcLegacy || '';
}

export interface WatchOnlyTreasuryExport {
  evmXpub: string;
  btcZpub: string;
  btcXpub: string;
  evmAddresses: string[];
  btcAddresses: string[];
  solAddresses: string[];
  trxAddresses: string[];
  suiAddresses: string[];
  xrpAddresses: string[];
}

const b58checkBrowser = createBase58check(sha256);

function convertXpubToZpub(xpub: string): string {
  const decoded = b58checkBrowser.decode(xpub);
  if (decoded.length !== 78) return xpub;
  const out = new Uint8Array(decoded);
  // BIP-84 mainnet zpub version bytes: 0x04b24746
  out[0] = 0x04;
  out[1] = 0xb2;
  out[2] = 0x47;
  out[3] = 0x46;
  return b58checkBrowser.encode(out);
}

/**
 * Derive watch-only public extended keys (xpub / zpub) and 20 receiving addresses
 * strictly locally inside the browser. Never exports any private key or seed phrase.
 */
export async function deriveWatchOnlyTreasuryExport(
  seedPhrase: string[],
  count = 20
): Promise<WatchOnlyTreasuryExport> {
  const mnemonic = seedPhrase
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .join(' ');

  if (!validateMnemonic(mnemonic, englishWordlist)) {
    throw new Error('Invalid BIP-39 recovery phrase checksum.');
  }

  const safeCount = Math.min(20, Math.max(1, Math.floor(count)));
  const seed = await mnemonicToSeed(mnemonic);
  const master = HDKey.fromMasterSeed(seed);

  // EVM account xpub (m/44'/60'/0')
  const evmAccount = master.derive("m/44'/60'/0'");
  const evmXpub = evmAccount.publicExtendedKey;
  const evmParent = HDNodeWallet.fromExtendedKey(evmXpub);

  // Bitcoin BIP-84 native SegWit account xpub & zpub (m/84'/0'/0')
  const btcAccount = master.derive("m/84'/0'/0'");
  const btcXpub = btcAccount.publicExtendedKey;
  const btcZpub = convertXpubToZpub(btcXpub);
  const btcParent = HDKey.fromExtendedKey(btcXpub);

  // TRON & XRP account parents
  const trxParent = master.derive("m/44'/195'/0'/0");
  const xrpParent = master.derive("m/44'/144'/0'/0");

  const evmAddresses: string[] = [];
  const btcAddresses: string[] = [];
  const solAddresses: string[] = [];
  const trxAddresses: string[] = [];
  const suiAddresses: string[] = [];
  const xrpAddresses: string[] = [];

  for (let i = 0; i < safeCount; i++) {
    evmAddresses.push(evmParent.deriveChild(0).deriveChild(i).address);

    const btcChild = btcParent.deriveChild(0).deriveChild(i);
    if (btcChild.publicKey) {
      const addr = p2wpkh(btcChild.publicKey, NETWORK).address;
      if (addr) btcAddresses.push(addr);
    }

    // Solana hardened accounts matching Phantom (m/44'/501'/i'/0')
    const sol = deriveSlip10Ed25519(seed, [44, 501, i, 0]);
    solAddresses.push(base58.encode(sol.publicKey));

    // TRON child addresses (m/44'/195'/0'/0/i)
    const trxChild = trxParent.deriveChild(i);
    if (trxChild.publicKey) {
      const pubUncomp = secp256k1.Point.fromHex(hex.encode(trxChild.publicKey)).toBytes(false);
      const trxHash = keccak_256(pubUncomp.slice(1));
      const trxBytes = new Uint8Array(21);
      trxBytes[0] = 0x41;
      trxBytes.set(trxHash.slice(12), 1);
      trxAddresses.push(b58checkBrowser.encode(trxBytes));
    }

    // Sui hardened accounts (m/44'/784'/i'/0'/0')
    const suiDerived = deriveSlip10Ed25519(seed, [44, 784, i, 0, 0]);
    const suiKp = Ed25519Keypair.fromSecretKey(suiDerived.privateKey);
    suiAddresses.push(suiKp.getPublicKey().toSuiAddress());

    // XRP child addresses (m/44'/144'/0'/0/i)
    const xrpChild = xrpParent.deriveChild(i);
    if (xrpChild.publicKey) {
      xrpAddresses.push(deriveXrpAddress(hex.encode(xrpChild.publicKey).toUpperCase()));
    }
  }

  return {
    evmXpub,
    btcZpub,
    btcXpub,
    evmAddresses,
    btcAddresses,
    solAddresses,
    trxAddresses,
    suiAddresses,
    xrpAddresses,
  };
}

