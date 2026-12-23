import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  BtcAddressFormat,
  ConnectedWeb3Wallet,
  EvmNetworkId,
  WalletProviderId,
} from '../types/exchange';
import { ActionResult } from '../hooks/useExchangeState';
import {
  EVM_NETWORKS,
  WatchOnlyTreasuryExport,
  deriveWatchOnlyTreasuryExport,
  generateSeedPhrase,
} from '../utils/hdWallet';
import {
  Eip6963AnnouncedProvider,
  detectWalletProviders,
} from '../utils/walletProviders';
import {
  BroadcastResult,
  LiveOnChainBalances,
  LiveSendAsset,
  LiveSendNetworkId,
} from '../utils/onChain';
import { LiveChainPanel } from './LiveChainPanel';

interface WalletConnectModalProps {
  open: boolean;
  onClose: () => void;
  web3Wallet: ConnectedWeb3Wallet | null;
  onConnectProvider: (
    providerId: WalletProviderId,
    eip6963List: Eip6963AnnouncedProvider[]
  ) => Promise<ActionResult>;
  onCreateWalletFromSeed: (seedPhrase: string[]) => Promise<ActionResult>;
  onImportBySeed: (rawSeed: string) => Promise<ActionResult>;
  onImportByPrivateKey: (rawKey: string) => Promise<ActionResult>;
  onSwitchEvmNetwork: (networkId: EvmNetworkId) => void;
  onSwitchBtcFormat: (format: BtcAddressFormat) => void;
  onVerifySignature: () => Promise<ActionResult>;
  onDisconnect: () => void;
  onRemoveLocalWallet: () => void;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
  vaultExists: boolean;
  liveBalances: LiveOnChainBalances | null;
  liveBalancesLoading: boolean;
  onRefreshBalances: () => Promise<void>;
  onEncryptVault: (passphrase: string) => Promise<ActionResult>;
  onUnlockVault: (passphrase: string) => Promise<ActionResult>;
  onBroadcastTransfer: (input: {
    networkId: LiveSendNetworkId;
    asset: LiveSendAsset;
    toAddress: string;
    amount: string;
  }) => Promise<BroadcastResult>;
}

interface WalletLockConfig {
  pinHash?: string;
  biometricEnabled?: boolean;
  biometricCredentialId?: string;
  updatedAt: number;
}

const WALLET_LOCK_STORAGE_KEY = 'sprint_wallet_lock_v1';

const PROVIDER_BADGE: Record<WalletProviderId, { bg: string; fg: string; label: string }> = {
  sprint: { bg: '#009951', fg: '#FFFFFF', label: 'SP' },
  metamask: { bg: '#F6851B', fg: '#0B0E11', label: 'MM' },
  phantom: { bg: '#AB9FF2', fg: '#0B0E11', label: 'PH' },
  solflare: { bg: '#FC822B', fg: '#0B0E11', label: 'SF' },
  robinhood: { bg: '#00C805', fg: '#0B0E11', label: 'RH' },
  coinbase: { bg: '#0052FF', fg: '#FFFFFF', label: 'CB' },
  trust: { bg: '#0500FF', fg: '#FFFFFF', label: 'TW' },
};

function loadWalletLock(): WalletLockConfig | null {
  try {
    const raw = localStorage.getItem(WALLET_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WalletLockConfig;
    if (parsed && (parsed.pinHash || parsed.biometricEnabled)) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveWalletLock(config: WalletLockConfig): void {
  try {
    localStorage.setItem(WALLET_LOCK_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

async function hashPinCode(pin: string): Promise<string> {
  const payload = `sprint_wallet_pin_v1:${pin}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const bytes = new TextEncoder().encode(payload);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

async function registerBiometricPasskey(): Promise<{
  ok: boolean;
  credentialId?: string;
  message: string;
}> {
  if (
    typeof window === 'undefined' ||
    typeof window.PublicKeyCredential === 'undefined' ||
    !navigator.credentials?.create
  ) {
    return {
      ok: false,
      message:
        'This browser does not support WebAuthn biometrics. Your 6-digit PIN remains active to protect your wallet.',
    };
  }

  try {
    const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!available) {
      return {
        ok: false,
        message:
          'No Touch ID, Face ID, or Windows Hello sensor is enrolled on this device. Your 6-digit PIN remains active.',
      };
    }

    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);
    const userId = new Uint8Array(16);
    window.crypto.getRandomValues(userId);

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Sprint Wallet' },
        user: {
          id: userId,
          name: 'sprint-wallet-owner',
          displayName: 'Sprint Wallet Owner',
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'preferred',
        },
        timeout: 30000,
      },
    })) as PublicKeyCredential | null;

    if (!cred?.rawId) {
      return {
        ok: false,
        message: 'Biometric prompt was cancelled. You can retry anytime or continue with your 6-digit PIN.',
      };
    }

    return {
      ok: true,
      credentialId: bufferToBase64(cred.rawId),
      message: 'Biometric lock enabled alongside your 6-digit PIN.',
    };
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (isEmbeddedIframe() && (errName === 'NotAllowedError' || errName === 'SecurityError')) {
      return {
        ok: false,
        message:
          'Browser security blocks Touch ID / Face ID inside embedded preview iframes. Open Sprint directly in a standalone browser tab on a biometric-enabled device to register biometrics — your 6-digit PIN is active right now.',
      };
    }
    if (errName === 'NotAllowedError') {
      return {
        ok: false,
        message: 'Biometric request was dismissed or timed out. Retry or continue with your 6-digit PIN.',
      };
    }
    return {
      ok: false,
      message:
        'Unable to access device biometrics in this browser window. Your 6-digit PIN is active and ready to use.',
    };
  }
}

async function verifyBiometricPasskey(
  credentialId?: string
): Promise<{ ok: boolean; message: string }> {
  if (
    typeof window === 'undefined' ||
    typeof window.PublicKeyCredential === 'undefined' ||
    !navigator.credentials?.get
  ) {
    return { ok: false, message: 'Biometrics unavailable on this browser. Unlock with your 6-digit PIN.' };
  }

  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    const allowCredentials: PublicKeyCredentialDescriptor[] | undefined = credentialId
      ? [
          {
            id: base64ToUint8Array(credentialId) as BufferSource,
            type: 'public-key',
          },
        ]
      : undefined;

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials,
        userVerification: 'preferred',
        timeout: 30000,
      },
    });

    if (!assertion) {
      return { ok: false, message: 'Biometric verification was cancelled. You can unlock with your 6-digit PIN.' };
    }
    return { ok: true, message: 'Biometric verification passed.' };
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (isEmbeddedIframe() && (errName === 'NotAllowedError' || errName === 'SecurityError')) {
      return {
        ok: false,
        message:
          'Embedded preview iframes block browser biometric prompts. Open Sprint in a full tab or unlock with your 6-digit PIN.',
      };
    }
    return {
      ok: false,
      message: 'Biometric verification could not complete here. Please unlock with your 6-digit PIN.',
    };
  }
}

export const WalletConnectModal: React.FC<WalletConnectModalProps> = ({
  open,
  onClose,
  web3Wallet,
  onConnectProvider,
  onCreateWalletFromSeed,
  onImportBySeed,
  onImportByPrivateKey,
  onSwitchEvmNetwork,
  onSwitchBtcFormat,
  onVerifySignature,
  onDisconnect,
  onRemoveLocalWallet,
  onNotify,
  vaultExists,
  liveBalances,
  liveBalancesLoading,
  onRefreshBalances,
  onEncryptVault,
  onUnlockVault,
  onBroadcastTransfer,
}) => {
  const [tab, setTab] = useState<'connect' | 'create' | 'import'>('connect');
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [eip6963Providers, setEip6963Providers] = useState<Eip6963AnnouncedProvider[]>([]);
  const [lockConfig, setLockConfig] = useState<WalletLockConfig | null>(() => loadWalletLock());

  // Create Wallet flow: Step 1 (consent) -> Step 2 (security: PIN first, then optional Biometrics) -> Step 3 (reveal) -> Step 4 (verify)
  const [draftSeed, setDraftSeed] = useState<string[]>(() => generateSeedPhrase(12));
  const [createStep, setCreateStep] = useState<'consent' | 'security' | 'reveal' | 'verify'>('consent');
  const [createAckNoShare, setCreateAckNoShare] = useState<boolean>(false);
  const [createAckPolicy, setCreateAckPolicy] = useState<boolean>(false);
  const [editingPin, setEditingPin] = useState<boolean>(false);
  const [createPin, setCreatePin] = useState<string>('');
  const [createPinConfirm, setCreatePinConfirm] = useState<string>('');
  const [createLockError, setCreateLockError] = useState<string | null>(null);
  const [hideDraftSeed, setHideDraftSeed] = useState<boolean>(false);
  const [backupConfirmed, setBackupConfirmed] = useState<boolean>(false);
  const [verifyIndices, setVerifyIndices] = useState<[number, number]>([2, 8]);
  const [verifyInputs, setVerifyInputs] = useState<[string, string]>(['', '']);

  // Import Wallet state
  const [importMode, setImportMode] = useState<'seed' | 'key'>('seed');
  const [importSeedInput, setImportSeedInput] = useState<string>('');
  const [importKeyInput, setImportKeyInput] = useState<string>('');

  // Connected wallet key reveal security gate
  const [showSecrets, setShowSecrets] = useState<boolean>(false);
  const [revealGateStep, setRevealGateStep] = useState<'closed' | 'consent' | 'auth'>('closed');
  const [revealAckNoShare, setRevealAckNoShare] = useState<boolean>(false);
  const [revealAckPolicy, setRevealAckPolicy] = useState<boolean>(false);
  const [revealAuthMethod, setRevealAuthMethod] = useState<'pin' | 'biometrics'>('pin');
  const [revealPin, setRevealPin] = useState<string>('');
  const [revealPinConfirm, setRevealPinConfirm] = useState<string>('');
  const [revealError, setRevealError] = useState<string | null>(null);
  const [watchOnlyExport, setWatchOnlyExport] = useState<WatchOnlyTreasuryExport | null>(null);
  const [watchOnlyBusy, setWatchOnlyBusy] = useState<boolean>(false);

  // Discover EIP-6963 installed browser wallet extensions & reset sensitive gates when modal opens
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    setLockConfig(loadWalletLock());
    setShowSecrets(false);
    setWatchOnlyExport(null);
    setRevealGateStep('closed');
    setRevealAckNoShare(false);
    setRevealAckPolicy(false);
    setRevealPin('');
    setRevealPinConfirm('');
    setRevealError(null);
    setCreateStep('consent');
    setCreateAckNoShare(false);
    setCreateAckPolicy(false);
    setEditingPin(false);
    setCreatePin('');
    setCreatePinConfirm('');
    setCreateLockError(null);
    setBackupConfirmed(false);
    setVerifyInputs(['', '']);

    const discovered: Eip6963AnnouncedProvider[] = [];
    const onAnnounce = (event: Event) => {
      const custom = event as CustomEvent<Eip6963AnnouncedProvider>;
      if (!custom.detail?.info?.uuid) return;
      if (!discovered.some((p) => p.info.uuid === custom.detail.info.uuid)) {
        discovered.push(custom.detail);
        setEip6963Providers([...discovered]);
      }
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
    };
  }, [open]);

  const detectedWallets = useMemo(
    () => detectWalletProviders(eip6963Providers),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eip6963Providers, open, web3Wallet]
  );

  if (!open) return null;

  const hasPinSet = Boolean(lockConfig?.pinHash);

  const copyValue = (id: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(id);
    window.setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1500);
  };

  const handleRegenerateSeed = () => {
    setDraftSeed(generateSeedPhrase(12));
    setBackupConfirmed(false);
    setVerifyInputs(['', '']);
  };

  const handleGoToFirstStep = () => {
    setCreateLockError(null);
    setEditingPin(false);
    setCreateStep('consent');
  };

  const handleCreatePinSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateLockError(null);
    if (!/^\d{6}$/.test(createPin)) {
      setCreateLockError('Enter a 6-digit numeric PIN.');
      return;
    }
    if (createPin !== createPinConfirm) {
      setCreateLockError('PIN confirmation does not match.');
      return;
    }
    setBusy(true);
    try {
      const pinHash = await hashPinCode(createPin);
      const nextLock: WalletLockConfig = {
        ...lockConfig,
        pinHash,
        updatedAt: Date.now(),
      };
      saveWalletLock(nextLock);
      setLockConfig(nextLock);
      setCreatePin('');
      setCreatePinConfirm('');
      setEditingPin(false);
      onNotify('6-digit Wallet PIN saved. Biometrics is now unlocked, or continue to your seed phrase.', 'success');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBiometricSetup = async () => {
    setCreateLockError(null);
    if (!lockConfig?.pinHash) {
      setCreateLockError('Set your 6-digit PIN first before enabling biometrics.');
      return;
    }
    setBusy(true);
    try {
      const res = await registerBiometricPasskey();
      if (!res.ok) {
        setCreateLockError(res.message);
        return;
      }
      const nextLock: WalletLockConfig = {
        ...lockConfig,
        biometricEnabled: true,
        biometricCredentialId: res.credentialId,
        updatedAt: Date.now(),
      };
      saveWalletLock(nextLock);
      setLockConfig(nextLock);
      onNotify(res.message, 'success');
    } finally {
      setBusy(false);
    }
  };

  const handleBeginVerify = () => {
    const first = Math.floor(Math.random() * 6);
    const second = 6 + Math.floor(Math.random() * 6);
    setVerifyIndices([first, second]);
    setVerifyInputs(['', '']);
    setCreateStep('verify');
  };

  const handleCompleteCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const expectedA = draftSeed[verifyIndices[0]];
    const expectedB = draftSeed[verifyIndices[1]];
    if (
      verifyInputs[0].trim().toLowerCase() !== expectedA ||
      verifyInputs[1].trim().toLowerCase() !== expectedB
    ) {
      onNotify(
        `Seed verification failed. Check Word #${verifyIndices[0] + 1} and Word #${verifyIndices[1] + 1}.`,
        'error'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await onCreateWalletFromSeed(draftSeed);
      onNotify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        setCreateStep('consent');
        setCreateAckNoShare(false);
        setCreateAckPolicy(false);
        setBackupConfirmed(false);
        setVerifyInputs(['', '']);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRevealPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRevealError(null);
    if (!/^\d{6}$/.test(revealPin)) {
      setRevealError('Enter a 6-digit numeric PIN.');
      return;
    }

    setBusy(true);
    try {
      const hashed = await hashPinCode(revealPin);
      if (lockConfig?.pinHash) {
        if (hashed !== lockConfig.pinHash) {
          setRevealError('Incorrect PIN. Please try again.');
          return;
        }
      } else {
        if (revealPin !== revealPinConfirm) {
          setRevealError('PIN confirmation does not match.');
          return;
        }
        const nextLock: WalletLockConfig = {
          ...lockConfig,
          pinHash: hashed,
          updatedAt: Date.now(),
        };
        saveWalletLock(nextLock);
        setLockConfig(nextLock);
      }

      setRevealPin('');
      setRevealPinConfirm('');
      setRevealGateStep('closed');
      setShowSecrets(true);
    } finally {
      setBusy(false);
    }
  };

  const handleRevealBiometrics = async () => {
    setRevealError(null);
    if (!lockConfig?.pinHash) {
      setRevealError('Create your 6-digit Wallet PIN first before enabling or using biometrics.');
      setRevealAuthMethod('pin');
      return;
    }
    setBusy(true);
    try {
      if (lockConfig.biometricEnabled) {
        const res = await verifyBiometricPasskey(lockConfig.biometricCredentialId);
        if (!res.ok) {
          setRevealError(res.message);
          return;
        }
      } else {
        const res = await registerBiometricPasskey();
        if (!res.ok) {
          setRevealError(res.message);
          return;
        }
        const nextLock: WalletLockConfig = {
          ...lockConfig,
          biometricEnabled: true,
          biometricCredentialId: res.credentialId,
          updatedAt: Date.now(),
        };
        saveWalletLock(nextLock);
        setLockConfig(nextLock);
      }

      setRevealGateStep('closed');
      setShowSecrets(true);
    } finally {
      setBusy(false);
    }
  };

  const handleConnectClick = async (providerId: WalletProviderId, installed: boolean) => {
    if (providerId === 'sprint' && !installed) {
      setTab('create');
      setCreateStep('consent');
      return;
    }
    setBusy(true);
    try {
      const res = await onConnectProvider(providerId, eip6963Providers);
      onNotify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res =
        importMode === 'seed'
          ? await onImportBySeed(importSeedInput)
          : await onImportByPrivateKey(importKeyInput);
      onNotify(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        setImportSeedInput('');
        setImportKeyInput('');
      }
    } finally {
      setBusy(false);
    }
  };

  const activeBtcAddress = web3Wallet
    ? web3Wallet.btcAddressFormat === 'segwit_bc1q'
      ? web3Wallet.accounts.btcNativeSegwit
      : web3Wallet.accounts.btcLegacy
    : '';

  const createStepIndex =
    createStep === 'consent' ? 1 : createStep === 'security' ? 2 : createStep === 'reveal' ? 3 : 4;

  const createSteps: Array<{
    num: number;
    key: 'consent' | 'security' | 'reveal' | 'verify';
    label: string;
  }> = [
    { num: 1, key: 'consent', label: 'Warning' },
    { num: 2, key: 'security', label: 'PIN & Bio' },
    { num: 3, key: 'reveal', label: 'Seed Key' },
    { num: 4, key: 'verify', label: 'Verify' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {web3Wallet ? `${web3Wallet.providerName} · Multi-Chain Wallet` : 'Connect or Create Wallet'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet dialog"
            className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex flex-col gap-4">
          {web3Wallet ? (
            <>
              {/* Connected Provider Summary & EVM Network Switcher */}
              <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {web3Wallet.providerName}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {web3Wallet.walletType === 'external'
                        ? 'External Browser Extension'
                        : 'Self-Custody Multi-Chain Wallet'}
                    </div>
                  </div>
                  {web3Wallet.signatureVerified ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Verified</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const res = await onVerifySignature();
                          onNotify(res.message, res.ok ? 'success' : 'error');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded cursor-pointer"
                    >
                      Verify Signature
                    </button>
                  )}
                </div>

                {/* Active EVM Network Selector */}
                <div className="pt-2.5 border-t border-[var(--border-subtle)] flex flex-col gap-1.5">
                  <span className="text-[11px] text-[var(--text-secondary)]">Active EVM Network</span>
                  <div className="flex flex-wrap gap-1.5">
                    {EVM_NETWORKS.map((net) => {
                      const active = web3Wallet.activeEvmNetwork === net.id;
                      return (
                        <button
                          key={net.id}
                          type="button"
                          onClick={() => onSwitchEvmNetwork(net.id)}
                          className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-bold'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {net.name.replace(' Mainnet', '').replace(' (EVM)', '')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Multi-Chain Receiving Addresses */}
              <div className="flex flex-col gap-2.5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Multi-Chain Receiving Addresses
                </div>

                {/* 1. Bitcoin (BTC) — Payment Receiving Address ONLY (bc1q or 1..., NO NFT/Taproot bc1p) */}
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Bitcoin (BTC) · Money Receiving Address
                      </span>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        Payment address only — no Ordinals / Taproot NFT (bc1p) address
                      </div>
                    </div>
                    <div className="flex items-center bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded p-0.5 text-[10px] font-mono">
                      <button
                        type="button"
                        onClick={() => onSwitchBtcFormat('segwit_bc1q')}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          web3Wallet.btcAddressFormat === 'segwit_bc1q'
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        bc1q (SegWit)
                      </button>
                      <button
                        type="button"
                        onClick={() => onSwitchBtcFormat('legacy_1')}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          web3Wallet.btcAddressFormat === 'legacy_1'
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        1... (Legacy)
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-3 py-2">
                    <span className="text-xs font-mono text-[var(--text-primary)] break-all">
                      {activeBtcAddress}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyValue('btc-addr', activeBtcAddress)}
                      className="shrink-0 text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                      aria-label="Copy BTC address"
                    >
                      {copiedKey === 'btc-addr' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* 2. Solana (SOL) */}
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">Solana (SOL · SPL)</span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">m/44&apos;/501&apos;/0&apos;/0&apos;</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-3 py-2">
                    <span className="text-xs font-mono text-[var(--text-primary)] break-all">
                      {web3Wallet.accounts.solAddress}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyValue('sol-addr', web3Wallet.accounts.solAddress)}
                      className="shrink-0 text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                      aria-label="Copy Solana address"
                    >
                      {copiedKey === 'sol-addr' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* 3. Ethereum & EVM */}
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      EVM ({web3Wallet.chainName})
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-3 py-2">
                    <span className="text-xs font-mono text-[var(--text-primary)] break-all">
                      {web3Wallet.accounts.evmAddress}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyValue('evm-addr', web3Wallet.accounts.evmAddress)}
                      className="shrink-0 text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                      aria-label="Copy EVM address"
                    >
                      {copiedKey === 'evm-addr' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* 4. TRON (TRX / TRC-20 USDT) */}
                {web3Wallet.accounts.trxAddress && (
                  <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">TRON (TRX · TRC-20 USDT)</span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">m/44&apos;/195&apos;/0&apos;/0/0</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-3 py-2">
                      <span className="text-xs font-mono text-[var(--text-primary)] break-all">
                        {web3Wallet.accounts.trxAddress}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyValue('trx-addr', web3Wallet.accounts.trxAddress!)}
                        className="shrink-0 text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                        aria-label="Copy TRON address"
                      >
                        {copiedKey === 'trx-addr' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {/* 5. Sui (SUI) */}
                {web3Wallet.accounts.suiAddress && (
                  <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">Sui (SUI · Mainnet)</span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">m/44&apos;/784&apos;/0&apos;/0&apos;/0&apos;</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-3 py-2">
                      <span className="text-xs font-mono text-[var(--text-primary)] break-all">
                        {web3Wallet.accounts.suiAddress}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyValue('sui-addr', web3Wallet.accounts.suiAddress!)}
                        className="shrink-0 text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                        aria-label="Copy Sui address"
                      >
                        {copiedKey === 'sui-addr' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {/* 6. XRP Ledger (XRP) */}
                {web3Wallet.accounts.xrpAddress && (
                  <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-3.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">XRP Ledger (XRP)</span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">m/44&apos;/144&apos;/0&apos;/0/0</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-3 py-2">
                      <span className="text-xs font-mono text-[var(--text-primary)] break-all">
                        {web3Wallet.accounts.xrpAddress}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyValue('xrp-addr', web3Wallet.accounts.xrpAddress!)}
                        className="shrink-0 text-[var(--accent)] hover:text-[var(--accent-hover)] cursor-pointer"
                        aria-label="Copy XRP address"
                      >
                        {copiedKey === 'xrp-addr' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {web3Wallet.providerId === 'sprint' &&
                  web3Wallet.walletType !== 'external' &&
                  (!web3Wallet.accounts.trxAddress ||
                    !web3Wallet.accounts.suiAddress ||
                    !web3Wallet.accounts.xrpAddress) && (
                    <div className="text-[11px] text-[var(--warning)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 rounded px-3 py-2">
                      Re-import your seed phrase locally to populate your new TRON, Sui, and XRP receiving addresses.
                    </div>
                  )}
              </div>

              <LiveChainPanel
                web3Wallet={web3Wallet}
                vaultExists={vaultExists}
                liveBalances={liveBalances}
                liveBalancesLoading={liveBalancesLoading}
                onRefreshBalances={onRefreshBalances}
                onEncryptVault={onEncryptVault}
                onUnlockVault={onUnlockVault}
                onBroadcastTransfer={onBroadcastTransfer}
                onNotify={onNotify}
                compact
              />

              {/* Secret Recovery Phrase & Private Keys Backup Section (Protected by Warning + Consent + PIN/Biometrics) */}
              {(web3Wallet.seedPhrase || web3Wallet.privateKeys) && (
                <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-md p-3.5 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>Seed Phrase &amp; Private Keys</span>
                    </div>
                    {showSecrets ? (
                      <button
                        type="button"
                        onClick={() => {
                          setShowSecrets(false);
                          setRevealGateStep('closed');
                          setRevealAckNoShare(false);
                          setRevealAckPolicy(false);
                          setRevealPin('');
                          setRevealPinConfirm('');
                          setRevealError(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--accent)] border border-[var(--border-strong)] rounded cursor-pointer"
                      >
                        <EyeOff className="w-3 h-3" />
                        <span>Hide Keys</span>
                      </button>
                    ) : revealGateStep === 'closed' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRevealAckNoShare(false);
                          setRevealAckPolicy(false);
                          setRevealPin('');
                          setRevealPinConfirm('');
                          setRevealError(null);
                          setRevealAuthMethod('pin');
                          setRevealGateStep('consent');
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--accent)] border border-[var(--border-strong)] rounded cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Reveal Keys</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRevealGateStep('closed')}
                        className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  {showSecrets ? (
                    <div className="flex flex-col gap-3">
                      <div className="flex items-start gap-2 text-[11px] text-[var(--warning)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 rounded p-2.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          Never show or share your recovery phrase or private keys with anybody. Anyone with these keys has full control of your funds.
                        </span>
                      </div>

                      {web3Wallet.seedPhrase && (
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                            <span>Recovery Seed Phrase ({web3Wallet.seedPhrase.length} words)</span>
                            <button
                              type="button"
                              onClick={() =>
                                copyValue('seed-phrase', web3Wallet.seedPhrase!.join(' '))
                              }
                              className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              {copiedKey === 'seed-phrase' ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedKey === 'seed-phrase' ? 'Copied' : 'Copy Phrase'}</span>
                            </button>
                          </div>
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                            {web3Wallet.seedPhrase.map((word, idx) => (
                              <div
                                key={`${idx}-${word}`}
                                className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[11px] font-mono text-[var(--text-primary)]"
                              >
                                <span className="text-[var(--text-muted)] mr-1">{idx + 1}.</span>
                                {word}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {web3Wallet.privateKeys && (
                        <div className="flex flex-col gap-2 text-[11px] font-mono">
                          {web3Wallet.privateKeys.evmPrivateKey && (
                            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-sans text-[10px] text-[var(--text-secondary)]">
                                  EVM Private Key
                                </div>
                                <div className="text-[var(--text-primary)] truncate">
                                  {web3Wallet.privateKeys.evmPrivateKey}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue('pk-evm', web3Wallet.privateKeys!.evmPrivateKey!)
                                }
                                className="shrink-0 text-[var(--accent)] cursor-pointer"
                              >
                                {copiedKey === 'pk-evm' ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}

                          {web3Wallet.privateKeys.solSecret && (
                            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-sans text-[10px] text-[var(--text-secondary)]">
                                  Solana Private Key
                                </div>
                                <div className="text-[var(--text-primary)] truncate">
                                  {web3Wallet.privateKeys.solSecret}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue('pk-sol', web3Wallet.privateKeys!.solSecret!)
                                }
                                className="shrink-0 text-[var(--accent)] cursor-pointer"
                              >
                                {copiedKey === 'pk-sol' ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}

                          {web3Wallet.privateKeys.btcWif && (
                            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-sans text-[10px] text-[var(--text-secondary)]">
                                  Bitcoin Private Key (WIF)
                                </div>
                                <div className="text-[var(--text-primary)] truncate">
                                  {web3Wallet.privateKeys.btcWif}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue('pk-btc', web3Wallet.privateKeys!.btcWif!)
                                }
                                className="shrink-0 text-[var(--accent)] cursor-pointer"
                              >
                                {copiedKey === 'pk-btc' ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                          {web3Wallet.privateKeys.trxPrivateKey && (
                            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-sans text-[10px] text-[var(--text-secondary)]">
                                  TRON Private Key (hex)
                                </div>
                                <div className="text-[var(--text-primary)] truncate">
                                  {web3Wallet.privateKeys.trxPrivateKey}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue('pk-trx', web3Wallet.privateKeys!.trxPrivateKey!)
                                }
                                className="shrink-0 text-[var(--accent)] cursor-pointer"
                              >
                                {copiedKey === 'pk-trx' ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}

                          {web3Wallet.privateKeys.suiSecret && (
                            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-sans text-[10px] text-[var(--text-secondary)]">
                                  Sui Private Key (Bech32)
                                </div>
                                <div className="text-[var(--text-primary)] truncate">
                                  {web3Wallet.privateKeys.suiSecret}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue('pk-sui', web3Wallet.privateKeys!.suiSecret!)
                                }
                                className="shrink-0 text-[var(--accent)] cursor-pointer"
                              >
                                {copiedKey === 'pk-sui' ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}

                          {web3Wallet.privateKeys.xrpPrivateKey && (
                            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-sans text-[10px] text-[var(--text-secondary)]">
                                  XRP Private Key (hex)
                                </div>
                                <div className="text-[var(--text-primary)] truncate">
                                  {web3Wallet.privateKeys.xrpPrivateKey}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue('pk-xrp', web3Wallet.privateKeys!.xrpPrivateKey!)
                                }
                                className="shrink-0 text-[var(--accent)] cursor-pointer"
                              >
                                {copiedKey === 'pk-xrp' ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {web3Wallet.seedPhrase && (
                        <div className="pt-3 mt-1 border-t border-[var(--border-subtle)] flex flex-col gap-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div>
                              <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                                Watch-Only Treasury Export (Safe for .env / Secrets)
                              </div>
                              <p className="text-[10px] text-[var(--text-secondary)]">
                                Computed strictly locally in your browser — copies only public keys (xpub/zpub) and 20 receiving addresses, never your seed phrase.
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={watchOnlyBusy}
                              onClick={async () => {
                                if (!web3Wallet.seedPhrase) return;
                                setWatchOnlyBusy(true);
                                try {
                                  const exported = await deriveWatchOnlyTreasuryExport(
                                    web3Wallet.seedPhrase,
                                    20
                                  );
                                  setWatchOnlyExport(exported);
                                  onNotify('Generated watch-only xpub, zpub, and 20 addresses locally.', 'success');
                                } catch (err) {
                                  onNotify(
                                    err instanceof Error ? err.message : 'Failed to derive watch-only keys.',
                                    'error'
                                  );
                                } finally {
                                  setWatchOnlyBusy(false);
                                }
                              }}
                              className="px-2.5 py-1.5 text-[11px] font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] rounded transition-colors cursor-pointer shrink-0"
                            >
                              {watchOnlyBusy
                                ? 'Generating...'
                                : watchOnlyExport
                                ? 'Refresh Export'
                                : 'Generate xpub / zpub & 20 Addresses'}
                            </button>
                          </div>

                          {watchOnlyExport && (
                            <div className="flex flex-col gap-2 text-[11px] font-mono">
                              {[
                                {
                                  key: 'env-evm-xpub',
                                  label: 'TREASURY_EVM_XPUB (ETH, Base, Robinhood, Avalanche, BSC, Arb, Pol, OP)',
                                  val: watchOnlyExport.evmXpub,
                                },
                                {
                                  key: 'env-btc-zpub',
                                  label: 'TREASURY_BTC_XPUB (Bitcoin Native SegWit zpub)',
                                  val: watchOnlyExport.btcZpub,
                                },
                                {
                                  key: 'env-sol-pool',
                                  label: `TREASURY_SOL_ADDRESSES (${watchOnlyExport.solAddresses.length} Phantom-compatible Solana wallets)`,
                                  val: watchOnlyExport.solAddresses.join(','),
                                },
                                {
                                  key: 'env-evm-pool',
                                  label: `TREASURY_EVM_ADDRESSES (${watchOnlyExport.evmAddresses.length} EVM 0x wallets)`,
                                  val: watchOnlyExport.evmAddresses.join(','),
                                },
                                {
                                  key: 'env-btc-pool',
                                  label: `TREASURY_BTC_ADDRESSES (${watchOnlyExport.btcAddresses.length} Bitcoin bc1q wallets)`,
                                  val: watchOnlyExport.btcAddresses.join(','),
                                },
                                {
                                  key: 'env-trx-pool',
                                  label: `TREASURY_TRX_ADDRESSES (${watchOnlyExport.trxAddresses.length} TRON T... wallets)`,
                                  val: watchOnlyExport.trxAddresses.join(','),
                                },
                                {
                                  key: 'env-sui-pool',
                                  label: `TREASURY_SUI_ADDRESSES (${watchOnlyExport.suiAddresses.length} Sui 0x... wallets)`,
                                  val: watchOnlyExport.suiAddresses.join(','),
                                },
                                {
                                  key: 'env-xrp-pool',
                                  label: `TREASURY_XRP_ADDRESSES (${watchOnlyExport.xrpAddresses.length} XRP r... wallets)`,
                                  val: watchOnlyExport.xrpAddresses.join(','),
                                },
                              ].map((item) => (
                                <div
                                  key={item.key}
                                  className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-2.5 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-sans text-[10px] text-[var(--text-secondary)]">
                                      {item.label}
                                    </div>
                                    <div className="text-[var(--text-primary)] truncate">
                                      {item.val}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => copyValue(item.key, item.val)}
                                    className="shrink-0 inline-flex items-center gap-1 text-[10px] font-sans font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                                  >
                                    {copiedKey === item.key ? (
                                      <>
                                        <Check className="w-3 h-3" />
                                        <span>Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>Copy</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : revealGateStep === 'consent' ? (
                    <div className="flex flex-col gap-3">
                      <div className="flex items-start gap-2.5 bg-[var(--sell)]/10 border border-[var(--sell)]/30 rounded-md p-3 text-xs text-[var(--text-primary)]">
                        <AlertTriangle className="w-4 h-4 text-[var(--sell)] shrink-0 mt-0.5" />
                        <div className="leading-relaxed">
                          <div className="font-semibold text-[var(--text-primary)]">Security Warning</div>
                          <p className="text-[var(--text-secondary)] mt-0.5">
                            Your seed phrase and private keys grant complete access to your funds. Confirm both checkboxes before unlocking.
                          </p>
                        </div>
                      </div>

                      <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={revealAckNoShare}
                          onChange={(e) => setRevealAckNoShare(e.target.checked)}
                          className="mt-0.5 accent-[var(--accent)]"
                        />
                        <span>
                          I will not show or share my seed phrase or private keys with anybody.
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={revealAckPolicy}
                          onChange={(e) => setRevealAckPolicy(e.target.checked)}
                          className="mt-0.5 accent-[var(--accent)]"
                        />
                        <span>
                          I accept the Privacy Policy and Terms &amp; Conditions.
                        </span>
                      </label>

                      <button
                        type="button"
                        disabled={!revealAckNoShare || !revealAckPolicy}
                        onClick={() => {
                          setRevealError(null);
                          setRevealAuthMethod('pin');
                          setRevealGateStep('auth');
                        }}
                        className="w-full py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Continue to PIN / Biometrics
                      </button>
                    </div>
                  ) : revealGateStep === 'auth' ? (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-2 gap-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRevealAuthMethod('pin');
                            setRevealError(null);
                          }}
                          className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded cursor-pointer ${
                            revealAuthMethod === 'pin'
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>6-Digit PIN</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!hasPinSet) {
                              setRevealError('Create your 6-digit PIN first before enabling or using Biometrics.');
                              return;
                            }
                            setRevealAuthMethod('biometrics');
                            setRevealError(null);
                          }}
                          className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded transition-colors ${
                            !hasPinSet
                              ? 'text-[var(--text-muted)] opacity-60 cursor-not-allowed'
                              : revealAuthMethod === 'biometrics'
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
                          }`}
                        >
                          <Fingerprint className="w-3.5 h-3.5" />
                          <span>{hasPinSet ? 'Biometrics' : 'Biometrics (Set PIN First)'}</span>
                        </button>
                      </div>

                      {revealError && (
                        <div className="text-[11px] text-[var(--sell)] bg-[var(--sell)]/10 border border-[var(--sell)]/25 rounded px-2.5 py-2">
                          {revealError}
                        </div>
                      )}

                      {revealAuthMethod === 'pin' ? (
                        <form onSubmit={handleRevealPinSubmit} className="flex flex-col gap-2.5">
                          <label className="flex flex-col gap-1 text-xs">
                            <span className="text-[var(--text-secondary)]">
                              {hasPinSet ? 'Enter your 6-digit Wallet PIN' : 'Create a 6-digit Wallet PIN first'}
                            </span>
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={revealPin}
                              onChange={(e) => setRevealPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="••••••"
                              className="bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded px-3 h-10 font-mono tracking-[0.4em] text-center text-sm text-[var(--text-primary)]"
                            />
                          </label>
                          {!hasPinSet && (
                            <label className="flex flex-col gap-1 text-xs">
                              <span className="text-[var(--text-secondary)]">Confirm 6-digit PIN</span>
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={6}
                                value={revealPinConfirm}
                                onChange={(e) =>
                                  setRevealPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))
                                }
                                placeholder="••••••"
                                className="bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded px-3 h-10 font-mono tracking-[0.4em] text-center text-sm text-[var(--text-primary)]"
                              />
                            </label>
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRevealError(null);
                                setRevealGateStep('consent');
                              }}
                              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>Warning</span>
                            </button>
                            <button
                              type="submit"
                              disabled={busy}
                              className="flex-1 py-2 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer disabled:opacity-50"
                            >
                              {hasPinSet ? 'Verify PIN & Reveal Keys' : 'Save PIN & Reveal Keys'}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-col gap-2.5">
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {lockConfig?.biometricEnabled
                              ? 'Verify with Touch ID, Face ID, or device fingerprint to reveal your keys.'
                              : 'Your 6-digit PIN is active. Register your device biometrics to unlock keys faster.'}
                          </p>
                          {isEmbeddedIframe() && (
                            <div className="text-[11px] text-[var(--warning)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 rounded px-2.5 py-2 leading-relaxed">
                              Browser security blocks Touch ID / Face ID inside embedded preview frames.{' '}
                              <a
                                href={typeof window !== 'undefined' ? window.location.href : '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline font-semibold text-[var(--accent)]"
                              >
                                Open in a standalone tab
                              </a>{' '}
                              for biometrics, or use your 6-digit PIN here.
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRevealError(null);
                                setRevealGateStep('consent');
                              }}
                              className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>Warning</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={handleRevealBiometrics}
                              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <Fingerprint className="w-4 h-4" />
                              <span>
                                {lockConfig?.biometricEnabled
                                  ? 'Authenticate with Biometrics'
                                  : 'Enable Biometrics & Reveal Keys'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Protected by PIN &amp; optional Biometrics. Click &ldquo;Reveal Keys&rdquo; to back up your recovery phrase and private keys.
                    </p>
                  )}
                </div>
              )}

              {/* Disconnect / Remove Controls */}
              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onDisconnect();
                    onNotify('Wallet session disconnected.', 'success');
                    onClose();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
                {web3Wallet.providerId === 'sprint' && web3Wallet.walletType !== 'external' && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveLocalWallet();
                      onNotify('Local Sprint Wallet removed from this browser.', 'success');
                      onClose();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-medium bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--sell)] border border-[var(--border-strong)] rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Reset Device Wallet</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Unconnected 3-Tab Switcher */}
              <div className="grid grid-cols-3 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-1">
                {[
                  { id: 'connect' as const, label: 'Connect Wallet' },
                  { id: 'create' as const, label: 'Create Wallet' },
                  { id: 'import' as const, label: 'Import Seed / Key' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`py-2 text-xs font-semibold rounded transition-colors cursor-pointer ${
                      tab === t.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* TAB 1: CONNECT WALLET (Clean wallet list with no sub-copy under options) */}
              {tab === 'connect' && (
                <div className="flex flex-col gap-2">
                  {detectedWallets.map((w) => {
                    const badge = PROVIDER_BADGE[w.id];
                    return (
                      <button
                        key={w.id}
                        type="button"
                        disabled={busy}
                        onClick={() => handleConnectClick(w.id, w.installed)}
                        className={`flex items-center justify-between gap-3 px-3.5 py-3 rounded-md border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                          w.featured
                            ? 'bg-[var(--accent-soft)] hover:bg-[var(--bg-hover)] border-[var(--accent)]/50'
                            : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {w.id !== 'sprint' && (
                            <span
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                              className="w-8 h-8 rounded-md shrink-0 inline-flex items-center justify-center text-xs font-mono font-bold"
                            >
                              {badge.label}
                            </span>
                          )}
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {w.name}
                            </span>
                            {w.installed ? (
                              <span className="text-[10px] font-mono font-semibold text-[var(--accent)] shrink-0">
                                Detected
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                                {w.id === 'sprint' ? 'Not Installed' : 'Not Detected'}
                              </span>
                            )}
                          </div>
                        </div>

                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            w.installed || w.id === 'sprint'
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {w.installed ? 'Connect' : w.id === 'sprint' ? 'Set Up' : 'Connect'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* TAB 2: CREATE NEW SELF-CUSTODY WALLET (Warning + Checkboxes -> PIN First + Optional Biometrics -> Seed Reveal -> Verify) */}
              {tab === 'create' && (
                <div className="flex flex-col gap-4">
                  {/* Clickable Step Progress Strip (jump back to Step 1 or any earlier step) */}
                  <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono">
                    {createSteps.map((s) => {
                      const canJumpBack = s.num < createStepIndex;
                      const isCurrent = createStepIndex === s.num;
                      return (
                        <button
                          key={s.num}
                          type="button"
                          disabled={!canJumpBack}
                          onClick={() => {
                            if (canJumpBack) {
                              setCreateLockError(null);
                              setEditingPin(false);
                              setCreateStep(s.key);
                            }
                          }}
                          className={`px-2 py-1.5 rounded text-center border transition-colors ${
                            isCurrent
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-bold'
                              : canJumpBack
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)] hover:bg-[var(--bg-hover)] cursor-pointer font-semibold'
                              : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)] cursor-default'
                          }`}
                        >
                          {s.num}. {s.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* STEP 1: SECURITY WARNING & REQUIRED CHECKBOXES */}
                  {createStep === 'consent' && (
                    <div className="flex flex-col gap-4">
                      <div className="flex items-start gap-2.5 bg-[var(--sell)]/10 border border-[var(--sell)]/35 rounded-md p-3.5 text-xs text-[var(--text-primary)]">
                        <AlertTriangle className="w-4 h-4 text-[var(--sell)] shrink-0 mt-0.5" />
                        <div className="leading-relaxed">
                          <div className="font-bold text-[var(--text-primary)]">
                            Important Security Warning Before Revealing Your Key
                          </div>
                          <p className="text-[var(--text-secondary)] mt-1">
                            Your 12-word recovery phrase and private keys are the only way to access your wallet. Sprint cannot view, store, or recover them for you.
                          </p>
                        </div>
                      </div>

                      <div className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-4 flex flex-col gap-3">
                        <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={createAckNoShare}
                            onChange={(e) => setCreateAckNoShare(e.target.checked)}
                            className="mt-0.5 accent-[var(--accent)]"
                          />
                          <span className="leading-relaxed">
                            I understand I must never show, screenshot, or share my seed phrase or private keys with anybody.
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={createAckPolicy}
                            onChange={(e) => setCreateAckPolicy(e.target.checked)}
                            className="mt-0.5 accent-[var(--accent)]"
                          />
                          <span className="leading-relaxed">
                            I accept the Privacy Policy and Terms &amp; Conditions to create a wallet.
                          </span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setTab('connect')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Wallets</span>
                        </button>
                        <button
                          type="button"
                          disabled={!createAckNoShare || !createAckPolicy}
                          onClick={() => {
                            setCreateLockError(null);
                            setCreateStep('security');
                          }}
                          className="flex-1 py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Continue to PIN &amp; Biometrics Setup
                        </button>
                      </div>
                    </div>
                  )}

                  {/* STEP 2: SET 6-DIGIT PIN FIRST, THEN OPTIONAL BIOMETRICS */}
                  {createStep === 'security' && (
                    <div className="flex flex-col gap-3.5">
                      <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Set a 6-digit Wallet PIN first to protect your keys. Once your PIN is saved, you can optionally enable device Biometrics (Touch ID / Face ID / Fingerprint).
                      </div>

                      {createLockError && (
                        <div className="text-xs text-[var(--sell)] bg-[var(--sell)]/10 border border-[var(--sell)]/30 rounded-md px-3 py-2.5 leading-relaxed">
                          {createLockError}
                        </div>
                      )}

                      {/* Part 1: Required 6-Digit PIN */}
                      {!hasPinSet || editingPin ? (
                        <form
                          onSubmit={handleCreatePinSetup}
                          className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-4 flex flex-col gap-3"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                              <Lock className="w-3.5 h-3.5 text-[var(--accent)]" />
                              <span>1. Set 6-Digit Wallet PIN (Required First)</span>
                            </div>
                            {hasPinSet && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPin(false);
                                  setCreatePin('');
                                  setCreatePinConfirm('');
                                  setCreateLockError(null);
                                }}
                                className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </div>

                          <label className="flex flex-col gap-1 text-xs">
                            <span className="text-[var(--text-secondary)] font-medium">Enter 6-Digit PIN</span>
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={createPin}
                              onChange={(e) =>
                                setCreatePin(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="••••••"
                              className="bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 h-10 font-mono tracking-[0.45em] text-center text-base text-[var(--text-primary)]"
                            />
                          </label>

                          <label className="flex flex-col gap-1 text-xs">
                            <span className="text-[var(--text-secondary)] font-medium">Confirm 6-Digit PIN</span>
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={6}
                              value={createPinConfirm}
                              onChange={(e) =>
                                setCreatePinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="••••••"
                              className="bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 h-10 font-mono tracking-[0.45em] text-center text-base text-[var(--text-primary)]"
                            />
                          </label>

                          <button
                            type="submit"
                            disabled={busy || createPin.length !== 6 || createPinConfirm.length !== 6}
                            className="w-full py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Save 6-Digit PIN
                          </button>
                        </form>
                      ) : (
                        <div className="bg-[var(--accent-soft)] border border-[var(--accent)]/40 rounded-md p-3.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                            <div>
                              <div className="text-xs font-bold text-[var(--text-primary)]">
                                6-Digit Wallet PIN Active
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                Required PIN lock is set. You can now add Biometrics or continue.
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPin(true);
                              setCreateLockError(null);
                            }}
                            className="text-[11px] font-semibold text-[var(--accent)] hover:underline shrink-0 cursor-pointer"
                          >
                            Change PIN
                          </button>
                        </div>
                      )}

                      {/* Part 2: Biometrics (Locked until PIN is set) */}
                      <div
                        className={`rounded-md border p-4 flex flex-col gap-2.5 ${
                          hasPinSet
                            ? 'bg-[var(--bg-elevated)] border-[var(--border-subtle)]'
                            : 'bg-[var(--bg-elevated)]/60 border-[var(--border-subtle)] opacity-70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                            <Fingerprint className="w-4 h-4 text-[var(--accent)]" />
                            <span>2. Device Biometrics (Optional)</span>
                          </div>
                          {lockConfig?.biometricEnabled ? (
                            <span className="text-[10px] font-mono font-bold text-[var(--accent)]">
                              Enabled
                            </span>
                          ) : !hasPinSet ? (
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">
                              Locked · Set PIN First
                            </span>
                          ) : null}
                        </div>

                        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                          {!hasPinSet
                            ? 'Complete your 6-digit PIN above to unlock Touch ID, Face ID, or device fingerprint setup.'
                            : lockConfig?.biometricEnabled
                            ? 'Biometrics is active alongside your 6-digit PIN.'
                            : 'Optionally link Touch ID, Face ID, or Windows Hello for faster key unlock.'}
                        </p>

                        {hasPinSet && !lockConfig?.biometricEnabled && isEmbeddedIframe() && (
                          <div className="text-[11px] text-[var(--warning)] bg-[var(--warning)]/10 border border-[var(--warning)]/30 rounded px-2.5 py-2 leading-relaxed">
                            Embedded preview frames restrict browser Touch ID / Face ID prompts.{' '}
                            <a
                              href={typeof window !== 'undefined' ? window.location.href : '#'}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline font-semibold text-[var(--accent)]"
                            >
                              Open in a full browser tab
                            </a>{' '}
                            to enroll biometrics, or continue with your 6-digit PIN now.
                          </div>
                        )}

                        {hasPinSet && !lockConfig?.biometricEnabled && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleCreateBiometricSetup}
                            className="w-full inline-flex items-center justify-center gap-2 py-2 text-xs font-semibold bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Fingerprint className="w-4 h-4 text-[var(--accent)]" />
                            <span>Enable Touch ID / Face ID</span>
                          </button>
                        )}
                      </div>

                      {/* Navigation footer: Back to Step 1 + Continue to Seed Phrase */}
                      <div className="flex items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={handleGoToFirstStep}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Step 1</span>
                        </button>
                        <button
                          type="button"
                          disabled={!hasPinSet || editingPin}
                          onClick={() => {
                            setCreateLockError(null);
                            setCreateStep('reveal');
                          }}
                          className="flex-1 py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Continue to Reveal Seed Phrase
                        </button>
                      </div>
                    </div>
                  )}

                  {/* STEP 3: REVEAL 12-WORD SEED PHRASE */}
                  {createStep === 'reveal' && (
                    <>
                      <div className="flex items-start gap-2.5 bg-[var(--warning)]/10 border border-[var(--warning)]/35 rounded-md p-3 text-xs text-[var(--text-primary)]">
                        <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
                        <p className="leading-relaxed">
                          Write down your 12-word Secret Recovery Phrase in order and store it offline. Never share it with anyone.
                        </p>
                      </div>

                      <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-md p-4 flex flex-col gap-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">
                            12-Word Secret Recovery Phrase
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setHideDraftSeed((v) => !v)}
                              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {hideDraftSeed ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                              <span>{hideDraftSeed ? 'Show' : 'Hide'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleRegenerateSeed}
                              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>New Phrase</span>
                            </button>
                          </div>
                        </div>

                        <div
                          className={`grid grid-cols-3 gap-2 transition-all ${
                            hideDraftSeed ? 'blur-sm select-none' : ''
                          }`}
                        >
                          {draftSeed.map((word, idx) => (
                            <div
                              key={`${idx}-${word}`}
                              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2.5 py-2 text-xs font-mono text-[var(--text-primary)]"
                            >
                              <span className="text-[var(--text-muted)] mr-1.5">{idx + 1}.</span>
                              {word}
                            </div>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => copyValue('draft-seed', draftSeed.join(' '))}
                          className="self-start inline-flex items-center gap-1.5 text-xs text-[var(--accent)] hover:text-[var(--accent-hover)] font-semibold cursor-pointer"
                        >
                          {copiedKey === 'draft-seed' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedKey === 'draft-seed'
                              ? 'Seed Phrase Copied'
                              : 'Copy 12-Word Phrase'}
                          </span>
                        </button>
                      </div>

                      <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={backupConfirmed}
                          onChange={(e) => setBackupConfirmed(e.target.checked)}
                          className="mt-0.5 accent-[var(--accent)]"
                        />
                        <span>
                          I have saved my 12-word recovery phrase offline and understand Sprint cannot recover lost seed phrases.
                        </span>
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleGoToFirstStep}
                          className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Step 1</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreateStep('security')}
                          className="px-3 py-2.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)] rounded-md cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={!backupConfirmed}
                          onClick={handleBeginVerify}
                          className="flex-1 py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Continue to Verify &amp; Create Wallet
                        </button>
                      </div>
                    </>
                  )}

                  {/* STEP 4: VERIFY SEED WORDS & CREATE WALLET ADDRESS */}
                  {createStep === 'verify' && (
                    <form onSubmit={handleCompleteCreate} className="flex flex-col gap-4">
                      <p className="text-xs text-[var(--text-secondary)]">
                        Confirm two words from your recovery phrase to finish creating your Sprint Wallet addresses.
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1.5 text-xs">
                          <span className="text-[var(--text-primary)] font-mono">
                            Word #{verifyIndices[0] + 1}
                          </span>
                          <input
                            type="text"
                            value={verifyInputs[0]}
                            onChange={(e) =>
                              setVerifyInputs([e.target.value, verifyInputs[1]])
                            }
                            placeholder={`Enter word #${verifyIndices[0] + 1}`}
                            className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 h-10 font-mono text-[var(--text-primary)]"
                          />
                        </label>

                        <label className="flex flex-col gap-1.5 text-xs">
                          <span className="text-[var(--text-primary)] font-mono">
                            Word #{verifyIndices[1] + 1}
                          </span>
                          <input
                            type="text"
                            value={verifyInputs[1]}
                            onChange={(e) =>
                              setVerifyInputs([verifyInputs[0], e.target.value])
                            }
                            placeholder={`Enter word #${verifyIndices[1] + 1}`}
                            className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md px-3 h-10 font-mono text-[var(--text-primary)]"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleGoToFirstStep}
                          className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Step 1</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreateStep('reveal')}
                          className="px-3 py-2.5 text-xs font-semibold bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)] rounded-md cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={busy}
                          className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <PlusCircle className="w-4 h-4" />
                          <span>Create &amp; Connect Wallet</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* TAB 3: IMPORT EXISTING SEED PHRASE OR PRIVATE KEY */}
              {tab === 'import' && (
                <form onSubmit={handleImportSubmit} className="flex flex-col gap-4">
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setImportMode('seed')}
                      className={`px-3 py-1.5 rounded border font-semibold cursor-pointer ${
                        importMode === 'seed'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/60'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      12 / 24-Word Seed Phrase
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('key')}
                      className={`px-3 py-1.5 rounded border font-semibold cursor-pointer ${
                        importMode === 'key'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/60'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      Private Key
                    </button>
                  </div>

                  {importMode === 'seed' ? (
                    <label className="flex flex-col gap-1.5 text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Paste your 12-word or 24-word recovery seed phrase separated by spaces
                      </span>
                      <textarea
                        rows={4}
                        value={importSeedInput}
                        onChange={(e) => setImportSeedInput(e.target.value)}
                        placeholder="word1 word2 word3 ... word12"
                        className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md p-3 font-mono text-xs text-[var(--text-primary)]"
                      />
                    </label>
                  ) : (
                    <label className="flex flex-col gap-1.5 text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Paste your private key
                      </span>
                      <textarea
                        rows={3}
                        value={importKeyInput}
                        onChange={(e) => setImportKeyInput(e.target.value)}
                        placeholder="Enter private key..."
                        className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none rounded-md p-3 font-mono text-xs text-[var(--text-primary)]"
                      />
                    </label>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {importMode === 'seed' ? 'Import Seed Phrase' : 'Import Private Key'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
