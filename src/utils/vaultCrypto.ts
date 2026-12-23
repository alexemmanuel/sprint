import { MultiChainPrivateKeys } from '../types/exchange';

export const ENCRYPTED_VAULT_STORAGE_KEY = 'sprint_encrypted_vault_v1';
const PBKDF2_ITERATIONS = 210_000;

export interface EncryptedVaultPayload {
  version: 1;
  salt: string; // base64 16 bytes
  iv: string; // base64 12 bytes
  ciphertext: string; // base64 AES-256-GCM output
  updatedAt: number;
}

export interface DecryptedVaultSecrets {
  seedPhrase?: string[];
  privateKeys?: MultiChainPrivateKeys;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function hasEncryptedVault(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(ENCRYPTED_VAULT_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<EncryptedVaultPayload>;
    return Boolean(
      parsed &&
        parsed.version === 1 &&
        typeof parsed.salt === 'string' &&
        typeof parsed.iv === 'string' &&
        typeof parsed.ciphertext === 'string'
    );
  } catch {
    return false;
  }
}

export async function saveEncryptedVault(
  secrets: DecryptedVaultSecrets,
  passphrase: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Secure WebCrypto encryption is unavailable in this browser.');
  }
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Vault passphrase must be at least 8 characters.');
  }

  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(secrets));
  const encryptedBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoded
  );

  const payload: EncryptedVaultPayload = {
    version: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuf)),
    updatedAt: Date.now(),
  };

  window.localStorage.setItem(ENCRYPTED_VAULT_STORAGE_KEY, JSON.stringify(payload));
  return true;
}

export async function unlockEncryptedVault(
  passphrase: string
): Promise<DecryptedVaultSecrets> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Secure WebCrypto decryption is unavailable in this browser.');
  }
  const raw = window.localStorage.getItem(ENCRYPTED_VAULT_STORAGE_KEY);
  if (!raw) {
    throw new Error('No encrypted vault found on this device.');
  }
  const payload = JSON.parse(raw) as EncryptedVaultPayload;
  if (payload?.version !== 1 || !payload.salt || !payload.iv || !payload.ciphertext) {
    throw new Error('Encrypted vault data is corrupted.');
  }

  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);
  const key = await deriveAesKey(passphrase, salt);

  try {
    const decryptedBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(decryptedBuf)) as DecryptedVaultSecrets;
  } catch {
    throw new Error('Incorrect vault passphrase.');
  }
}

export function clearEncryptedVault(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ENCRYPTED_VAULT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
