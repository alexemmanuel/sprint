import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Check,
  Copy,
  Crown,
  FileCheck2,
  Globe,
  IdCard,
  KeyRound,
  Lock,
  Moon,
  Percent,
  RefreshCw,
  ShieldCheck,
  Sun,
  TrendingUp,
  UserCheck,
  UserCircle2,
  UserCog,
  Wallet,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AppView,
  ConnectedWeb3Wallet,
  FiatCurrencyCode,
  MarketPair,
  SecuritySettings,
  UserProfile,
  WalletBalance,
  WalletTransaction,
} from '../types/exchange';
import {
  FIAT_CURRENCIES,
  FIAT_CURRENCY_LIST,
  PLATFORM_FEE_NGN,
  formatFiat,
  formatUSD,
  usdToFiat,
} from '../data/markets';
import { ActionResult } from '../hooks/useExchangeState';
import { LegalDocType } from './LegalModal';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileHomeViewProps {
  profile: UserProfile;
  firebaseUser: User | null;
  selectedFiat: FiatCurrencyCode;
  theme: 'light' | 'dark';
  balances: WalletBalance[];
  markets: MarketPair[];
  transactions: WalletTransaction[];
  tradesCount: number;
  totalVolumeUSD: number;
  web3Wallet: ConnectedWeb3Wallet | null;
  security: SecuritySettings;
  onSetTheme: (theme: 'light' | 'dark') => void;
  onSelectFiat: (code: FiatCurrencyCode) => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onUpdateSecurity: (patch: Partial<SecuritySettings>) => void;
  onVerifySignature: () => Promise<ActionResult>;
  onSubmitKycLevel1: (data: {
    fullName: string;
    country: string;
    documentType: 'Passport' | 'National ID' | 'Drivers License';
    documentNumber: string;
    dateOfBirth: string;
  }) => ActionResult;
  onSubmitKycLevel2: (data: {
    addressLine: string;
    city: string;
    proofOfAddressType: 'Utility Bill' | 'Bank Statement';
  }) => ActionResult;
  onNavigate: (view: AppView) => void;
  onOpenWalletModal: () => void;
  onOpenLegal: (doc: LegalDocType) => void;
  onGoogleSignOut: () => void;
  onNotify: (msg: string, tone: 'success' | 'error') => void;
}

type UserCenterTab = 'my_info' | 'security' | 'preference' | 'general';
type ActiveDrawer =
  | null
  | 'nickname'
  | 'kyc'
  | 'vip'
  | 'fees'
  | 'additional_verification'
  | 'anti_phishing';

const shortenAddress = (addr: string) =>
  addr.length > 14 ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : addr;

export const ProfileHomeView: React.FC<ProfileHomeViewProps> = ({
  profile,
  firebaseUser,
  selectedFiat,
  theme,
  balances,
  markets,
  transactions,
  tradesCount,
  totalVolumeUSD,
  web3Wallet,
  security,
  onSetTheme,
  onSelectFiat,
  onUpdateProfile,
  onUpdateSecurity,
  onVerifySignature,
  onSubmitKycLevel1,
  onSubmitKycLevel2,
  onNavigate,
  onOpenWalletModal,
  onOpenLegal,
  onGoogleSignOut,
  onNotify,
}) => {
  const [centerTab, setCenterTab] = useState<UserCenterTab>('my_info');
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>(null);
  const [showFiatPicker, setShowFiatPicker] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<'24H' | '7D' | '30D' | 'ALL'>('7D');

  // Nickname & Handle Form State
  const [nameDraft, setNameDraft] = useState(profile.displayName);
  const [handleDraft, setHandleDraft] = useState(profile.handle);

  // Anti-Phishing Code Draft
  const [phishingDraft, setPhishingDraft] = useState(security.antiPhishingCode || '');

  // KYC Verification Form State
  const [kycStep, setKycStep] = useState<'lv1' | 'lv2'>('lv1');
  const [fullName, setFullName] = useState(profile.kycSubmission?.fullName || '');
  const [country, setCountry] = useState(profile.kycSubmission?.country || 'United States');
  const [documentType, setDocumentType] = useState<
    'Passport' | 'National ID' | 'Drivers License'
  >(profile.kycSubmission?.documentType || 'National ID');
  const [documentNumber, setDocumentNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState(profile.kycSubmission?.dateOfBirth || '');
  const [addressLine, setAddressLine] = useState(profile.kycSubmission?.addressLine || '');
  const [city, setCity] = useState(profile.kycSubmission?.city || '');
  const [proofOfAddressType, setProofOfAddressType] = useState<'Utility Bill' | 'Bank Statement'>(
    profile.kycSubmission?.proofOfAddressType || 'Utility Bill'
  );

  const priceMap = useMemo(() => {
    const map: Record<string, number> = { USDT: 1, USDC: 1 };
    for (const m of markets) map[m.base] = m.price;
    return map;
  }, [markets]);

  const equity = useMemo(() => {
    let funding = 0;
    let trading = 0;
    let locked = 0;
    for (const b of balances) {
      const px = priceMap[b.symbol] ?? 0;
      funding += b.funding * px;
      trading += b.trading * px;
      locked += b.locked * px;
    }
    return { total: funding + trading + locked, funding, trading, locked };
  }, [balances, priceMap]);

  const portfolioSeries = useMemo(() => {
    const now = Date.now();
    const completedDeltas = transactions
      .filter((tx) => tx.status === 'Completed')
      .map((tx) => {
        const unitUsd = priceMap[tx.asset] ?? 1;
        let deltaUsd = 0;
        if (tx.type === 'deposit' || tx.type === 'p2p_buy' || tx.type === 'fiat_deposit') {
          deltaUsd = tx.amount * unitUsd;
        } else if (tx.type === 'withdraw' || tx.type === 'p2p_sell' || tx.type === 'fiat_sell') {
          deltaUsd = -tx.amount * unitUsd;
        }
        return { timestamp: tx.timestamp, deltaUsd };
      })
      .filter((entry) => entry.deltaUsd !== 0);

    const earliestTxTs = completedDeltas.reduce(
      (min, item) => (item.timestamp < min ? item.timestamp : min),
      now
    );

    const rangeMsMap: Record<'24H' | '7D' | '30D' | 'ALL', number> = {
      '24H': 24 * 60 * 60 * 1000,
      '7D': 7 * 24 * 60 * 60 * 1000,
      '30D': 30 * 24 * 60 * 60 * 1000,
      ALL: Math.max(14 * 24 * 60 * 60 * 1000, now - earliestTxTs + 24 * 60 * 60 * 1000),
    };

    const spanMs = rangeMsMap[chartRange];
    const startTs = now - spanMs;
    const steps = chartRange === '24H' ? 12 : chartRange === '7D' ? 7 : 10;

    const formatAxisLabel = (ts: number, isLast: boolean) => {
      if (isLast) return 'Now';
      const d = new Date(ts);
      if (chartRange === '24H') {
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
      return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    };

    const points = Array.from({ length: steps + 1 }, (_, idx) => {
      const isLast = idx === steps;
      const ts = isLast ? now : Math.round(startTs + (spanMs * idx) / steps);
      const futureDelta = completedDeltas.reduce(
        (sum, item) => (item.timestamp > ts ? sum + item.deltaUsd : sum),
        0
      );
      const usdValue = isLast ? equity.total : Math.max(0, equity.total - futureDelta);
      const displayValue = selectedFiat === 'USD' ? usdValue : usdToFiat(usdValue, selectedFiat);
      return {
        timestamp: ts,
        label: formatAxisLabel(ts, isLast),
        fullDate: new Date(ts).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        usdValue: Number(usdValue.toFixed(2)),
        displayValue: Number(displayValue.toFixed(2)),
      };
    });

    const firstUsd = points[0]?.usdValue ?? 0;
    const lastUsd = points[points.length - 1]?.usdValue ?? 0;
    const changeUsd = lastUsd - firstUsd;
    const changePct = firstUsd > 0 ? (changeUsd / firstUsd) * 100 : lastUsd > 0 ? 100 : 0;
    const maxDisplay = Math.max(...points.map((p) => p.displayValue), 0);

    return { points, changeUsd, changePct, maxDisplay };
  }, [chartRange, equity.total, priceMap, selectedFiat, transactions]);

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedId(key);
    onNotify(`${key} copied to clipboard.`, 'success');
    window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1500);
  };

  const handleExportCsv = () => {
    if (transactions.length === 0) {
      onNotify('No transactions available to export yet.', 'error');
      return;
    }
    const escapeCell = (raw: string | number | undefined, guardFormula = false) => {
      let str = raw === undefined || raw === null ? '' : String(raw);
      if (guardFormula && /^[=+\-@\t\r]/.test(str)) str = `'${str}`;
      return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      'Reference ID',
      'Timestamp (UTC ISO)',
      'Type',
      'Asset',
      'Amount',
      'Est. USD Value',
      'Status',
      'Details',
    ];
    const rows = transactions.map((tx) => {
      const unitUsd = priceMap[tx.asset] ?? 1;
      return [
        escapeCell(tx.id, true),
        escapeCell(new Date(tx.timestamp).toISOString()),
        escapeCell(tx.type, true),
        escapeCell(tx.asset),
        escapeCell(tx.amount.toFixed(tx.asset === 'USDT' || tx.asset === 'USDC' ? 2 : 6)),
        escapeCell((tx.amount * unitUsd).toFixed(2)),
        escapeCell(tx.status, true),
        escapeCell(tx.note, true),
      ].join(',');
    });
    const csvContent = `\uFEFF${headers.join(',')}\r\n${rows.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sprint-data-export-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`Exported ${transactions.length} ledger records to CSV.`, 'success');
  };

  const displayNickname =
    profile.displayName ||
    firebaseUser?.displayName ||
    (web3Wallet ? shortenAddress(web3Wallet.address) : 'Sprint User');

  const avatarInitials = displayNickname
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const kycShortLabel =
    profile.kycLevel === 'Lv. 2 Advanced'
      ? 'Lv.2 Verified'
      : profile.kycLevel === 'Lv. 1 Standard'
      ? 'Lv.1 Verified'
      : 'Unverified';

  const isLv1Done = profile.kycLevel === 'Lv. 1 Standard' || profile.kycLevel === 'Lv. 2 Advanced';
  const isLv2Done = profile.kycLevel === 'Lv. 2 Advanced';
  const pendingVerificationCases = (web3Wallet?.signatureVerified ? 0 : 1) + (isLv1Done ? 0 : 1);

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedHandle = handleDraft.trim();
    onUpdateProfile({
      displayName: nameDraft.trim(),
      handle: cleanedHandle
        ? cleanedHandle.startsWith('@')
          ? cleanedHandle
          : `@${cleanedHandle}`
        : '',
    });
    setActiveDrawer(null);
    onNotify('Nickname updated.', 'success');
  };

  const handleSavePhishingCode = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSecurity({ antiPhishingCode: phishingDraft.trim().slice(0, 24) });
    setActiveDrawer(null);
    onNotify('Anti-phishing code saved.', 'success');
  };

  const handleLv1Submit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onSubmitKycLevel1({
      fullName,
      country,
      documentType,
      documentNumber,
      dateOfBirth,
    });
    onNotify(res.message, res.ok ? 'success' : 'error');
    if (res.ok) {
      setDocumentNumber('');
      setActiveDrawer(null);
    }
  };

  const handleLv2Submit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onSubmitKycLevel2({
      addressLine,
      city,
      proofOfAddressType,
    });
    onNotify(res.message, res.ok ? 'success' : 'error');
    if (res.ok) {
      setActiveDrawer(null);
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 lg:px-8 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* PRIMARY USER CENTER COLUMN (Faithfully mirrors attached Bybit User Center layout) */}
        <section className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
          {/* Top Bar: Back Arrow | User Center | Theme & Currency Icons */}
          <div className="px-4 sm:px-6 h-14 flex items-center justify-between border-b border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => onNavigate('quick')}
              aria-label="Back to Exchange"
              className="w-10 h-10 -ml-2 rounded-full inline-flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <h1 className="text-base font-bold text-[var(--text-primary)] tracking-tight">
              User Center
            </h1>

            <div className="flex items-center relative">
              <button
                type="button"
                onClick={() => setShowFiatPicker((v) => !v)}
                aria-label="Switch currency"
                title={`Currency (${selectedFiat})`}
                className="w-10 h-10 -mr-2 rounded-full inline-flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              >
                <Globe className="w-5 h-5" />
              </button>

              {showFiatPicker && (
                <div className="absolute right-0 top-12 z-20 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-lg p-1.5 flex items-center gap-1">
                  {FIAT_CURRENCY_LIST.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        onSelectFiat(code);
                        setShowFiatPicker(false);
                      }}
                      className={`px-2.5 py-1.5 text-xs font-mono rounded-lg transition-colors cursor-pointer ${
                        selectedFiat === code
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* User Identity Row: Circular Avatar + Bold Nickname + Site Tag */}
          <div className="px-6 pt-6 pb-5 flex items-center gap-4">
            {firebaseUser?.photoURL && firebaseUser.photoURL.startsWith('https://') ? (
              <img
                src={firebaseUser.photoURL}
                alt={displayNickname}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border border-[var(--border-subtle)] shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-center text-lg font-bold text-[var(--accent)] shrink-0">
                {avatarInitials || 'SP'}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-2xl font-bold text-[var(--text-primary)] tracking-tight truncate">
                {displayNickname}
              </div>
              {firebaseUser?.email && (
                <div className="text-xs text-[var(--text-muted)] mt-1 truncate">
                  {firebaseUser.email}
                </div>
              )}
            </div>
          </div>

          {/* 4-Tab Underline Navigation: My info | Security | Preference | General */}
          <div className="px-6 flex items-center gap-6 sm:gap-8 border-b border-[var(--border-subtle)] overflow-x-auto">
            {[
              { id: 'my_info' as const, label: 'My info' },
              { id: 'security' as const, label: 'Security' },
              { id: 'preference' as const, label: 'Preference' },
              { id: 'general' as const, label: 'General' },
            ].map((tab) => {
              const active = centerTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCenterTab(tab.id)}
                  className={`relative pb-3 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'font-bold text-[var(--text-primary)]'
                      : 'font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[var(--text-primary)] rounded-full" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Tab Content: Clean Flat Interactive List Rows */}
          <div className="px-2 py-1 divide-y divide-[var(--border-subtle)]">
            {centerTab === 'my_info' && (
              <>
                {/* 1. Profile Picture */}
                <button
                  type="button"
                  onClick={() =>
                    onNotify(
                      'Profile picture is synced automatically from your verified Google account.',
                      'success'
                    )
                  }
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <UserCircle2 className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Profile Picture
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {firebaseUser?.photoURL && firebaseUser.photoURL.startsWith('https://') ? (
                      <img
                        src={firebaseUser.photoURL}
                        alt={displayNickname}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full object-cover border border-[var(--border-subtle)]"
                      />
                    ) : (
                      <span className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold inline-flex items-center justify-center">
                        {avatarInitials || 'SP'}
                      </span>
                    )}
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>

                {/* 2. Nickname */}
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(profile.displayName || firebaseUser?.displayName || '');
                    setHandleDraft(profile.handle || '');
                    setActiveDrawer('nickname');
                  }}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <IdCard className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Nickname
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-sm text-[var(--text-secondary)]">
                    <span className="truncate max-w-[160px]">{displayNickname}</span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>

                {/* 3. UID */}
                <button
                  type="button"
                  onClick={() => copyText('UID', profile.uid)}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <span className="w-5 h-5 rounded-full border-[1.75px] border-[var(--text-primary)] text-[9px] font-bold inline-flex items-center justify-center text-[var(--text-primary)] shrink-0">
                      ID
                    </span>
                    <span className="text-sm font-medium text-[var(--text-primary)]">UID</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-sm text-[var(--text-secondary)]">
                    <span>{profile.uid}</span>
                    {copiedId === 'UID' ? (
                      <Check className="w-4 h-4 text-[var(--accent)]" />
                    ) : (
                      <Copy className="w-4 h-4 text-[var(--text-muted)]" />
                    )}
                  </div>
                </button>

                {/* 4. Identity Verification */}
                <button
                  type="button"
                  onClick={() => {
                    setKycStep(isLv1Done && !isLv2Done ? 'lv2' : 'lv1');
                    setActiveDrawer('kyc');
                  }}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <UserCheck className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Identity Verification
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-sm">
                    <span
                      className={
                        isLv1Done
                          ? 'text-[var(--accent)] font-medium'
                          : 'text-[var(--text-secondary)]'
                      }
                    >
                      {kycShortLabel}
                    </span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>

                {/* 5. Data Export */}
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <BarChart3 className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Data Export
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--text-muted)]">
                    <span>{transactions.length} CSV records</span>
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </button>

                {/* 6. VIP level */}
                <button
                  type="button"
                  onClick={() => setActiveDrawer('vip')}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Crown className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      VIP level
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-sm text-[var(--text-secondary)]">
                    <span className="w-5 h-5 rounded-full border border-[var(--border-strong)] text-[11px] font-mono inline-flex items-center justify-center">
                      0
                    </span>
                    <span>{profile.vipTier || 'Non-VIP'}</span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>

                {/* 7. My Fee Rates */}
                <button
                  type="button"
                  onClick={() => setActiveDrawer('fees')}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Percent className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      My Fee Rates
                    </span>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </button>

                {/* 8. Additional Verification */}
                <button
                  type="button"
                  onClick={() => setActiveDrawer('additional_verification')}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <FileCheck2 className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Additional Verification
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-sm text-[var(--text-secondary)]">
                    <span className="font-mono tabular-nums">
                      {pendingVerificationCases} {pendingVerificationCases === 1 ? 'case' : 'cases'}
                    </span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>

                {/* 9. Subaccount / Connected Wallet */}
                <button
                  type="button"
                  onClick={onOpenWalletModal}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <UserCog className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Subaccount &amp; Wallet
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs font-mono text-[var(--text-secondary)]">
                    <span>{web3Wallet ? shortenAddress(web3Wallet.address) : 'Connect'}</span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>
              </>
            )}

            {centerTab === 'security' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSecurity({ twoFactorEnabled: !security.twoFactorEnabled })
                  }
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <KeyRound className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      2FA Authenticator
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      security.twoFactorEnabled
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {security.twoFactorEnabled ? 'Enabled' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSecurity({
                      withdrawalWhitelistEnabled: !security.withdrawalWhitelistEnabled,
                    })
                  }
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Lock className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Withdrawal Whitelist
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      security.withdrawalWhitelistEnabled
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {security.withdrawalWhitelistEnabled ? 'Active' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPhishingDraft(security.antiPhishingCode || '');
                    setActiveDrawer('anti_phishing');
                  }}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <ShieldCheck className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Anti-Phishing Code
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <span>{security.antiPhishingCode ? 'Configured' : 'Not set'}</span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const res = await onVerifySignature();
                    onNotify(res.message, res.ok ? 'success' : 'error');
                  }}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <Wallet className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Wallet Signature Ownership
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={
                        web3Wallet?.signatureVerified
                          ? 'text-[var(--accent)] font-semibold'
                          : 'text-[var(--warning)] font-semibold'
                      }
                    >
                      {web3Wallet?.signatureVerified ? 'Signed' : 'Verify Now'}
                    </span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                </button>
              </>
            )}

            {centerTab === 'preference' && (
              <>
                <div className="px-4 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <Globe className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">Currency</div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {FIAT_CURRENCIES[selectedFiat].name}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {FIAT_CURRENCY_LIST.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onSelectFiat(code)}
                        className={`px-2.5 py-1.5 text-xs font-mono rounded-lg transition-colors cursor-pointer ${
                          selectedFiat === code
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-bold'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="px-4 py-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    {theme === 'light' ? (
                      <Sun className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    ) : (
                      <Moon className="w-5 h-5 text-[var(--text-primary)] stroke-[1.75] shrink-0" />
                    )}
                    <span className="text-sm font-medium text-[var(--text-primary)]">Theme</span>
                  </div>
                  <div className="flex items-center gap-1 bg-[var(--bg-elevated)] p-1 rounded-lg border border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => onSetTheme('light')}
                      className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        theme === 'light'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Light
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetTheme('dark')}
                      className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        theme === 'dark'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Dark
                    </button>
                  </div>
                </div>
              </>
            )}

            {centerTab === 'general' && (
              <>
                <PWAInstallButton variant="row" />
                <div className="px-4 min-h-[58px] flex items-center justify-between gap-4">
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    Google Account Email
                  </span>
                  <span className="text-xs text-[var(--text-secondary)] truncate">
                    {firebaseUser?.email || profile.email || 'Connected'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    Privacy Policy
                  </span>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="w-full px-4 min-h-[58px] flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] rounded-xl transition-colors text-left cursor-pointer"
                >
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    Terms &amp; Conditions
                  </span>
                  <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
              </>
            )}
          </div>

          {/* Signature Full-Width Pill-Shaped Log Out Button at Bottom */}
          <div className="px-6 pt-5 pb-6 border-t border-[var(--border-subtle)] mt-2">
            <button
              type="button"
              onClick={onGoogleSignOut}
              className="w-full h-12 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-sm font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              Log Out
            </button>
          </div>
        </section>

        {/* RIGHT 5 COLUMNS: Live Equity, Portfolio Value Over Time Line Chart & Quick Launch */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          {/* Estimated Balance Summary */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 flex flex-col gap-4">
            <div>
              <div className="text-xs text-[var(--text-secondary)]">Estimated Total Balance</div>
              <div className="flex flex-wrap items-baseline gap-2.5 mt-1 font-mono tabular-nums">
                <span className="text-3xl font-bold text-[var(--text-primary)]">
                  ${formatUSD(equity.total, 2)}
                </span>
                <span className="text-xs text-[var(--text-muted)]">USD</span>
                {selectedFiat !== 'USD' && (
                  <span className="text-sm text-[var(--accent)] font-semibold">
                    ≈ {formatFiat(usdToFiat(equity.total, selectedFiat), selectedFiat)}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--border-subtle)] text-xs font-mono tabular-nums">
              <div>
                <div className="font-sans text-[11px] text-[var(--text-muted)]">Funding</div>
                <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                  ${formatUSD(equity.funding, 2)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-[var(--text-muted)]">Trading</div>
                <div className="font-semibold text-[var(--text-primary)] mt-0.5">
                  ${formatUSD(equity.trading, 2)}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-[var(--text-muted)]">Smart Vault</div>
                <div className="font-semibold text-[var(--accent)] mt-0.5">
                  ${formatUSD(equity.locked, 2)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
              {[
                { view: 'quick' as const, title: 'Deposit & Convert', icon: RefreshCw },
                { view: 'trade' as const, title: 'Spot & Perps', icon: TrendingUp },
                { view: 'p2p' as const, title: 'P2P Marketplace', icon: ArrowLeftRight },
                { view: 'wallet' as const, title: 'Wallet & Ledger', icon: Wallet },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.view}
                    type="button"
                    onClick={() => onNavigate(item.view)}
                    className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Icon className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span className="truncate">{item.title}</span>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Portfolio Value Over Time Line Chart (Recharts) */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Portfolio Value Over Time
                </h2>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-xs font-mono tabular-nums">
                  <span className="text-[var(--text-secondary)]">{chartRange} Change:</span>
                  <span
                    className={`font-semibold ${
                      portfolioSeries.changeUsd >= 0
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--sell)]'
                    }`}
                  >
                    {portfolioSeries.changeUsd >= 0 ? '+' : '-'}$
                    {formatUSD(Math.abs(portfolioSeries.changeUsd), 2)} (
                    {portfolioSeries.changePct >= 0 ? '+' : ''}
                    {portfolioSeries.changePct.toFixed(2)}%)
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg p-0.5">
                {(['24H', '7D', '30D', 'ALL'] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    onClick={() => setChartRange(range)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      chartRange === range
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {range}
                  </button>
                ))}
              </div>
            </div>

            <div className="w-full h-52">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={portfolioSeries.points}
                  margin={{ top: 8, right: 10, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: 'var(--border-subtle)' }}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    width={58}
                    domain={portfolioSeries.maxDisplay > 0 ? ['auto', 'auto'] : [0, 100]}
                    tickFormatter={(val: number) =>
                      selectedFiat === 'USD'
                        ? `$${val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(0)}`
                        : formatFiat(val, selectedFiat, 0)
                    }
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0].payload as {
                        fullDate: string;
                        usdValue: number;
                        displayValue: number;
                      };
                      return (
                        <div className="bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-lg px-3 py-2 shadow-lg text-xs">
                          <div className="text-[11px] text-[var(--text-muted)] mb-1">
                            {pt.fullDate}
                          </div>
                          <div className="font-mono tabular-nums font-bold text-[var(--text-primary)]">
                            ${formatUSD(pt.usdValue, 2)} USD
                          </div>
                          {selectedFiat !== 'USD' && (
                            <div className="font-mono tabular-nums text-[11px] text-[var(--accent)] mt-0.5">
                              ≈ {formatFiat(pt.displayValue, selectedFiat)}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="displayValue"
                    stroke="var(--accent)"
                    strokeWidth={2.25}
                    dot={false}
                    activeDot={{
                      r: 4,
                      fill: 'var(--accent)',
                      stroke: 'var(--bg-surface)',
                      strokeWidth: 2,
                    }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      </div>

      {/* Contextual Action Modals for User Center Rows */}
      {activeDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-5 h-14 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                {activeDrawer === 'nickname' && 'Edit Nickname'}
                {activeDrawer === 'kyc' && 'Identity Verification (KYC)'}
                {activeDrawer === 'vip' && 'VIP Level'}
                {activeDrawer === 'fees' && 'My Fee Rates'}
                {activeDrawer === 'additional_verification' && 'Additional Verification'}
                {activeDrawer === 'anti_phishing' && 'Anti-Phishing Code'}
              </h2>
              <button
                type="button"
                onClick={() => setActiveDrawer(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-full inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              {activeDrawer === 'nickname' && (
                <form onSubmit={handleSaveNickname} className="flex flex-col gap-4">
                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="text-[var(--text-secondary)] font-medium">Nickname</span>
                    <input
                      type="text"
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      maxLength={80}
                      placeholder="Enter display nickname"
                      className="h-11 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="text-[var(--text-secondary)] font-medium">Handle</span>
                    <input
                      type="text"
                      value={handleDraft}
                      onChange={(e) => setHandleDraft(e.target.value)}
                      maxLength={40}
                      placeholder="@yourhandle"
                      className="h-11 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <button
                    type="submit"
                    className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold cursor-pointer"
                  >
                    Save Nickname
                  </button>
                </form>
              )}

              {activeDrawer === 'kyc' && (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center gap-2 bg-[var(--bg-elevated)] p-1 rounded-lg border border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => setKycStep('lv1')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-md cursor-pointer ${
                        kycStep === 'lv1'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Lv. 1 Standard {isLv1Done ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => setKycStep('lv2')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-md cursor-pointer ${
                        kycStep === 'lv2'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Lv. 2 Advanced {isLv2Done ? '✓' : ''}
                    </button>
                  </div>

                  {kycStep === 'lv1' ? (
                    isLv1Done ? (
                      <div className="text-xs text-[var(--accent)] font-medium py-3">
                        Lv. 1 Standard Identity Verification is completed.
                      </div>
                    ) : (
                      <form onSubmit={handleLv1Submit} className="flex flex-col gap-3">
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Legal Full Name"
                          className="h-10 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                        />
                        <div className="grid grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            required
                            value={country}
                            onChange={(e) => setCountry(e.target.value)}
                            placeholder="Country"
                            className="h-10 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                          />
                          <select
                            value={documentType}
                            onChange={(e) =>
                              setDocumentType(
                                e.target.value as 'Passport' | 'National ID' | 'Drivers License'
                              )
                            }
                            className="h-10 px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                          >
                            <option value="National ID">National ID</option>
                            <option value="Passport">Passport</option>
                            <option value="Drivers License">Drivers License</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            required
                            value={documentNumber}
                            onChange={(e) => setDocumentNumber(e.target.value)}
                            placeholder="Document Number"
                            className="h-10 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                          />
                          <input
                            type="date"
                            required
                            value={dateOfBirth}
                            onChange={(e) => setDateOfBirth(e.target.value)}
                            className="h-10 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                          />
                        </div>
                        <button
                          type="submit"
                          className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer mt-1"
                        >
                          Submit Lv. 1 Verification
                        </button>
                      </form>
                    )
                  ) : isLv2Done ? (
                    <div className="text-xs text-[var(--accent)] font-medium py-3">
                      Lv. 2 Advanced Proof of Address is completed.
                    </div>
                  ) : (
                    <form onSubmit={handleLv2Submit} className="flex flex-col gap-3">
                      <input
                        type="text"
                        required
                        value={addressLine}
                        onChange={(e) => setAddressLine(e.target.value)}
                        placeholder="Residential Street Address"
                        className="h-10 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                      />
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          required
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="City / State"
                          className="h-10 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                        />
                        <select
                          value={proofOfAddressType}
                          onChange={(e) =>
                            setProofOfAddressType(
                              e.target.value as 'Utility Bill' | 'Bank Statement'
                            )
                          }
                          className="h-10 px-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)]"
                        >
                          <option value="Utility Bill">Utility Bill</option>
                          <option value="Bank Statement">Bank Statement</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={!isLv1Done}
                        className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-fg)] text-xs font-semibold cursor-pointer mt-1"
                      >
                        {isLv1Done ? 'Submit Lv. 2 Proof of Address' : 'Complete Lv. 1 First'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {activeDrawer === 'vip' && (
                <div className="flex flex-col gap-3 text-xs">
                  <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-[var(--text-secondary)]">Current Tier</span>
                    <span className="font-bold text-[var(--text-primary)]">
                      {profile.vipTier || 'Non-VIP'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)] font-mono tabular-nums">
                    <span className="font-sans text-[var(--text-secondary)]">
                      30-Day Trade Volume
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      ${formatUSD(totalVolumeUSD, 2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 font-mono tabular-nums">
                    <span className="font-sans text-[var(--text-secondary)]">
                      Completed Trades
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">{tradesCount}</span>
                  </div>
                </div>
              )}

              {activeDrawer === 'fees' && (
                <div className="flex flex-col gap-3 text-xs">
                  <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-[var(--text-secondary)]">Spot Maker / Taker</span>
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      0.10% / 0.10%
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-[var(--text-secondary)]">P2P Smart Vault</span>
                    <span className="font-mono font-semibold text-[var(--accent)]">0.00%</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-[var(--text-secondary)]">
                      Paystack Checkout Service Fee
                    </span>
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      ₦{PLATFORM_FEE_NGN}
                    </span>
                  </div>
                </div>
              )}

              {activeDrawer === 'additional_verification' && (
                <div className="flex flex-col gap-3 text-xs">
                  <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-[var(--text-secondary)]">Wallet Signature Check</span>
                    <span
                      className={
                        web3Wallet?.signatureVerified
                          ? 'text-[var(--accent)] font-semibold'
                          : 'text-[var(--warning)] font-semibold'
                      }
                    >
                      {web3Wallet?.signatureVerified ? 'Completed' : 'Pending'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
                    <span className="text-[var(--text-secondary)]">KYC Level</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {profile.kycLevel}
                    </span>
                  </div>
                  {!web3Wallet?.signatureVerified && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await onVerifySignature();
                        onNotify(res.message, res.ok ? 'success' : 'error');
                        if (res.ok) setActiveDrawer(null);
                      }}
                      className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer mt-1"
                    >
                      Sign &amp; Verify Wallet Now
                    </button>
                  )}
                </div>
              )}

              {activeDrawer === 'anti_phishing' && (
                <form onSubmit={handleSavePhishingCode} className="flex flex-col gap-4">
                  <label className="flex flex-col gap-1.5 text-xs">
                    <span className="text-[var(--text-secondary)] font-medium">
                      Anti-Phishing Code
                    </span>
                    <input
                      type="text"
                      value={phishingDraft}
                      onChange={(e) => setPhishingDraft(e.target.value)}
                      maxLength={24}
                      placeholder="e.g. SPRINT-SAFE-88"
                      className="h-11 px-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)]"
                    />
                  </label>
                  <button
                    type="submit"
                    className="w-full h-11 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold cursor-pointer"
                  >
                    Save Code
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
