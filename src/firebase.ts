import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ConnectedWeb3Wallet,
  KycLevel,
  NigerianPaymentMethod,
  P2PChatMessage,
  P2PCryptoAsset,
  P2POffer,
  P2POrder,
  P2PSettlementNetwork,
  SupportTicketCategory,
  SupportTicketRecord,
  SupportTicketStatus,
  SupportTicketType,
  SupportTicketWindow,
  UserProfile,
} from './types/exchange';

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const localConfigModules = import.meta.glob<{ default?: FirebaseAppletConfig }>(
  '/firebase-applet-config.json',
  { eager: true }
);
const rawLocalModule = Object.values(localConfigModules)[0];
const localFileConfig =
  rawLocalModule?.default ?? (rawLocalModule as unknown as FirebaseAppletConfig | undefined);

const firebaseConfig: FirebaseAppletConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || localFileConfig?.apiKey || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || localFileConfig?.authDomain || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || localFileConfig?.projectId || '',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || localFileConfig?.storageBucket || '',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || localFileConfig?.messagingSenderId || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || localFileConfig?.appId || '',
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_DATABASE_ID || localFileConfig?.firestoreDatabaseId || '',
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const HANDLE_REGEX = /^@?[a-zA-Z0-9_.-]{1,39}$/;
const WALLET_ADDR_REGEX = /^[a-zA-Z0-9]{20,128}$/;

const clampStr = (val: string | null | undefined, max: number): string =>
  (val || '').trim().slice(0, max);

const sanitizeHandle = (val: string | null | undefined): string => {
  const trimmed = clampStr(val, 40);
  if (!trimmed) return '';
  return HANDLE_REGEX.test(trimmed) ? trimmed : '';
};

const sanitizeHttpsUrl = (val: string | null | undefined): string => {
  const trimmed = clampStr(val, 512);
  if (!trimmed || !trimmed.startsWith('https://')) return '';
  return trimmed;
};

const sanitizeWalletAddress = (val: string | null | undefined): string => {
  const trimmed = clampStr(val, 128);
  if (!trimmed || !WALLET_ADDR_REGEX.test(trimmed)) return '';
  return trimmed;
};

const sanitizeTxHash = (val: string | null | undefined): string => {
  const trimmed = clampStr(val, 128);
  if (!trimmed || !WALLET_ADDR_REGEX.test(trimmed)) return '';
  return trimmed;
};

const normalizeKycLevel = (level?: KycLevel): KycLevel => {
  if (level === 'Lv. 1 Standard' || level === 'Lv. 2 Advanced') return level;
  return 'Unverified';
};

const timestampToMs = (val: unknown): number => {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
};

export interface SyncedFirestoreProfile {
  displayName: string;
  handle: string;
  email: string;
  kycLevel: KycLevel;
  walletProvider: string;
  primaryAddress: string;
}

export async function fetchUserProfileFromFirestore(
  user: User
): Promise<SyncedFirestoreProfile | null> {
  if (!user.uid || !VALID_ID_REGEX.test(user.uid) || !user.emailVerified) return null;
  const path = `users/${user.uid}/private/profile`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid, 'private', 'profile'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      displayName: typeof data.displayName === 'string' ? data.displayName : '',
      handle: typeof data.handle === 'string' ? data.handle : '',
      email: typeof data.email === 'string' ? data.email : user.email || '',
      kycLevel: normalizeKycLevel(data.kycLevel),
      walletProvider: typeof data.walletProvider === 'string' ? data.walletProvider : '',
      primaryAddress: typeof data.primaryAddress === 'string' ? data.primaryAddress : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncUserProfileToFirestore(
  user: User,
  profile: UserProfile,
  wallet: ConnectedWeb3Wallet | null
): Promise<void> {
  if (!user.uid || !VALID_ID_REGEX.test(user.uid) || !user.emailVerified) return;
  const verifiedEmail = clampStr(user.email, 254);
  if (verifiedEmail.length < 3) return;

  const displayName = clampStr(profile.displayName || user.displayName, 80);
  const handle = sanitizeHandle(profile.handle);
  const photoURL = sanitizeHttpsUrl(user.photoURL);
  const walletProvider = clampStr(wallet?.providerName, 40);
  const primaryAddress = sanitizeWalletAddress(wallet?.address);

  const privateRef = doc(db, 'users', user.uid, 'private', 'profile');
  const publicRef = doc(db, 'users', user.uid, 'public', 'card');
  const privatePath = `users/${user.uid}/private/profile`;
  const publicPath = `users/${user.uid}/public/card`;

  let privateExists = false;
  try {
    const existingPrivate = await getDoc(privateRef);
    privateExists = existingPrivate.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, privatePath);
  }

  if (!privateExists) {
    try {
      await setDoc(privateRef, {
        uid: user.uid,
        email: verifiedEmail,
        displayName,
        handle,
        photoURL,
        kycLevel: 'Unverified',
        walletProvider,
        primaryAddress,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, privatePath);
    }
  } else {
    try {
      await updateDoc(privateRef, {
        displayName,
        handle,
        photoURL,
        walletProvider,
        primaryAddress,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, privatePath);
    }
  }

  let publicExists = false;
  try {
    const existingPublic = await getDoc(publicRef);
    publicExists = existingPublic.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, publicPath);
  }

  if (!publicExists) {
    try {
      await setDoc(publicRef, {
        uid: user.uid,
        displayName,
        handle,
        kycLevel: 'Unverified',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, publicPath);
    }
  } else {
    try {
      await updateDoc(publicRef, {
        displayName,
        handle,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, publicPath);
    }
  }
}

// ============================================================================
// Live Multi-User P2P Marketplace Firestore Helpers (Bounded & Schema-Validated)
// ============================================================================

export function subscribeToP2POffers(
  user: User,
  onOffers: (offers: P2POffer[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!user.uid || !user.emailVerified) {
    onOffers([]);
    return () => {};
  }
  const offersQuery = query(
    collection(db, 'p2p_offers'),
    where('status', '==', 'active'),
    limit(50)
  );
  return onSnapshot(
    offersQuery,
    (snap) => {
      const items: P2POffer[] = [];
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const paymentMethods = Array.isArray(d.paymentMethods)
          ? (d.paymentMethods.filter((m) => typeof m === 'string') as NigerianPaymentMethod[])
          : ['Opay' as NigerianPaymentMethod];
        items.push({
          id: String(d.id || docSnap.id),
          ownerUid: String(d.ownerUid || ''),
          merchantName: String(d.advertiserName || 'Trader'),
          advertiserHandle: typeof d.advertiserHandle === 'string' ? d.advertiserHandle : '',
          advertiserEvmAddress: String(d.advertiserEvmAddress || ''),
          advertiserSolAddress: String(d.advertiserSolAddress || ''),
          advertiserBtcAddress: String(d.advertiserBtcAddress || ''),
          verified: Boolean(d.kycVerified),
          ordersCount: Number(d.ordersCount ?? 0),
          completionRate: Number(d.completionRate ?? 100),
          avgReleaseMins: Number(d.avgReleaseMins ?? 5),
          side: d.side === 'sell' ? 'sell' : 'buy',
          asset: (d.asset as P2PCryptoAsset) || 'USDT',
          network: (d.network as P2PSettlementNetwork) || 'arbitrum',
          priceNGN: Number(d.priceNGN ?? 1645),
          availableCrypto: Number(d.availableCrypto ?? 0),
          minNGN: Number(d.minNGN ?? 1000),
          maxNGN: Number(d.maxNGN ?? 250000),
          paymentMethods,
          bankAccount: {
            bankName: (d.bankName as NigerianPaymentMethod) || paymentMethods[0] || 'Opay',
            accountNumber: String(d.accountNumber || ''),
            accountHolder: String(d.accountHolder || ''),
          },
          terms: String(d.terms || ''),
          status: (d.status as P2POffer['status']) || 'active',
          createdAt: timestampToMs(d.createdAt),
          isUserAd: String(d.ownerUid || '') === user.uid,
        });
      }
      items.sort((a, b) => b.createdAt - a.createdAt);
      onOffers(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'p2p_offers');
      } catch {
        // Error surfaced cleanly via onError callback without crashing listeners
      }
    }
  );
}

export async function createP2POfferInFirestore(
  user: User,
  profile: UserProfile,
  wallet: ConnectedWeb3Wallet,
  ad: {
    side: 'buy' | 'sell';
    asset: P2PCryptoAsset;
    network: P2PSettlementNetwork;
    priceNGN: number;
    availableCrypto: number;
    minNGN: number;
    maxNGN: number;
    paymentMethods: NigerianPaymentMethod[];
    accountNumber: string;
    accountHolder: string;
    terms: string;
  }
): Promise<string> {
  if (!user.uid || !VALID_ID_REGEX.test(user.uid) || !user.emailVerified) {
    throw new Error('Sign in with a verified Google account to publish P2P ads.');
  }

  // Ensure parent private profile exists and read authoritative kycLevel
  const profilePath = `users/${user.uid}/private/profile`;
  let kycVerified = false;
  try {
    const profSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'profile'));
    if (!profSnap.exists()) {
      await syncUserProfileToFirestore(user, profile, wallet);
      kycVerified = false;
    } else {
      kycVerified = normalizeKycLevel(profSnap.data().kycLevel) !== 'Unverified';
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  const offerId = `p2poff-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const evmAddr = sanitizeWalletAddress(wallet.accounts.evmAddress);
  const solAddr = sanitizeWalletAddress(wallet.accounts.solAddress);
  const btcAddr = sanitizeWalletAddress(wallet.accounts.btcNativeSegwit);
  const advertiserName =
    clampStr(profile.displayName || user.displayName || ad.accountHolder, 80) || 'Sprint Trader';
  const offerPath = `p2p_offers/${offerId}`;

  try {
    await setDoc(doc(db, 'p2p_offers', offerId), {
      id: offerId,
      ownerUid: user.uid,
      advertiserName,
      advertiserHandle: sanitizeHandle(profile.handle),
      advertiserEvmAddress: evmAddr,
      advertiserSolAddress: solAddr,
      advertiserBtcAddress: btcAddr,
      kycVerified,
      side: ad.side,
      asset: ad.asset,
      network: ad.network,
      priceNGN: Number(ad.priceNGN),
      availableCrypto: Number(ad.availableCrypto),
      minNGN: Math.max(1000, Number(ad.minNGN)),
      maxNGN: Math.max(1000, Number(ad.minNGN), Number(ad.maxNGN)),
      paymentMethods: ad.paymentMethods.slice(0, 7),
      bankName: ad.paymentMethods[0],
      accountNumber: clampStr(ad.accountNumber, 32),
      accountHolder: clampStr(ad.accountHolder, 80),
      terms: clampStr(ad.terms, 400),
      ordersCount: 0,
      completionRate: 100,
      avgReleaseMins: 5,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return offerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, offerPath);
  }
}

export async function closeP2POfferInFirestore(offerId: string): Promise<void> {
  if (!VALID_ID_REGEX.test(offerId)) throw new Error('Invalid offer ID.');
  const path = `p2p_offers/${offerId}`;
  try {
    await updateDoc(doc(db, 'p2p_offers', offerId), {
      status: 'closed',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function mapOrderDoc(id: string, d: Record<string, unknown>): P2POrder {
  const bankName = (d.bankName as NigerianPaymentMethod) || 'Opay';
  const side = d.side === 'sell' ? 'sell' : 'buy';
  return {
    id: String(d.id || id),
    offerId: String(d.offerId || ''),
    offerOwnerUid: String(d.offerOwnerUid || ''),
    takerUid: String(d.takerUid || ''),
    buyerUid: String(d.buyerUid || ''),
    sellerUid: String(d.sellerUid || ''),
    buyerName: String(d.buyerName || 'Buyer'),
    sellerName: String(d.sellerName || 'Seller'),
    merchantName:
      String(d.offerOwnerUid || '') === String(d.sellerUid || '')
        ? String(d.sellerName || 'Seller')
        : String(d.buyerName || 'Buyer'),
    buyerWalletAddress: String(d.buyerWalletAddress || ''),
    sellerWalletAddress: String(d.sellerWalletAddress || ''),
    side,
    asset: (d.asset as P2PCryptoAsset) || 'USDT',
    network: (d.network as P2PSettlementNetwork) || 'arbitrum',
    fiatNGN: Number(d.fiatNGN ?? 0),
    cryptoAmount: Number(d.cryptoAmount ?? 0),
    unitPriceNGN: Number(d.unitPriceNGN ?? 0),
    paymentMethod: (d.paymentMethod as NigerianPaymentMethod) || bankName,
    bankAccount: {
      bankName,
      accountNumber: String(d.accountNumber || ''),
      accountHolder: String(d.accountHolder || ''),
    },
    status: (d.status as P2POrder['status']) || 'awaiting_payment',
    txHash: typeof d.txHash === 'string' && d.txHash ? d.txHash : undefined,
    explorerUrl: typeof d.explorerUrl === 'string' && d.explorerUrl ? d.explorerUrl : undefined,
    createdAt: timestampToMs(d.createdAt),
    expiresAt: Number(d.expiresAtMs ?? Date.now() + 15 * 60 * 1000),
    messages: [],
  };
}

export function subscribeToMyP2POrders(
  user: User,
  onOrders: (orders: P2POrder[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!user.uid || !user.emailVerified) {
    onOrders([]);
    return () => {};
  }

  let buyerOrders: P2POrder[] = [];
  let sellerOrders: P2POrder[] = [];

  const emitMerged = () => {
    const byId = new Map<string, P2POrder>();
    for (const o of buyerOrders) byId.set(o.id, o);
    for (const o of sellerOrders) byId.set(o.id, o);
    const merged = Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
    onOrders(merged);
  };

  const buyerQuery = query(
    collection(db, 'p2p_orders'),
    where('buyerUid', '==', user.uid),
    limit(30)
  );
  const sellerQuery = query(
    collection(db, 'p2p_orders'),
    where('sellerUid', '==', user.uid),
    limit(30)
  );

  const unsubBuyer = onSnapshot(
    buyerQuery,
    (snap) => {
      buyerOrders = snap.docs.map((docSnap) => mapOrderDoc(docSnap.id, docSnap.data()));
      emitMerged();
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'p2p_orders(buyerUid)');
      } catch {
        // Error surfaced cleanly via onError callback
      }
    }
  );

  const unsubSeller = onSnapshot(
    sellerQuery,
    (snap) => {
      sellerOrders = snap.docs.map((docSnap) => mapOrderDoc(docSnap.id, docSnap.data()));
      emitMerged();
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'p2p_orders(sellerUid)');
      } catch {
        // Error surfaced cleanly via onError callback
      }
    }
  );

  return () => {
    unsubBuyer();
    unsubSeller();
  };
}

export async function createP2POrderInFirestore(
  user: User,
  profile: UserProfile,
  wallet: ConnectedWeb3Wallet,
  offer: P2POffer,
  fiatNGN: number,
  cryptoAmount: number,
  paymentMethod: NigerianPaymentMethod,
  sellerPayoutAccount?: { accountNumber: string; accountHolder: string }
): Promise<P2POrder> {
  if (!user.uid || !VALID_ID_REGEX.test(user.uid) || !user.emailVerified) {
    throw new Error('Sign in with a verified Google account first.');
  }

  const takerName = clampStr(profile.displayName || user.displayName || 'Trader', 80) || 'Trader';
  const pickWalletForNet = (
    evm: string,
    sol: string,
    btc: string,
    net: P2PSettlementNetwork
  ): string => {
    if (net === 'solana') return sanitizeWalletAddress(sol);
    if (net === 'bitcoin') return sanitizeWalletAddress(btc);
    return sanitizeWalletAddress(evm);
  };

  const takerWallet = pickWalletForNet(
    wallet.accounts.evmAddress,
    wallet.accounts.solAddress,
    wallet.accounts.btcNativeSegwit,
    offer.network
  );
  const ownerWallet = pickWalletForNet(
    offer.advertiserEvmAddress,
    offer.advertiserSolAddress,
    offer.advertiserBtcAddress,
    offer.network
  );

  if (!takerWallet || !ownerWallet) {
    throw new Error(`Both counterparties must have a valid ${offer.network} wallet address.`);
  }

  const isTakerBuyingCrypto = offer.side === 'buy';
  const buyerUid = isTakerBuyingCrypto ? user.uid : offer.ownerUid;
  const sellerUid = isTakerBuyingCrypto ? offer.ownerUid : user.uid;
  const buyerName = isTakerBuyingCrypto ? takerName : offer.merchantName;
  const sellerName = isTakerBuyingCrypto ? offer.merchantName : takerName;
  const buyerWalletAddress = isTakerBuyingCrypto ? takerWallet : ownerWallet;
  const sellerWalletAddress = isTakerBuyingCrypto ? ownerWallet : takerWallet;

  const acctNumber = isTakerBuyingCrypto
    ? clampStr(offer.bankAccount.accountNumber, 32)
    : clampStr(sellerPayoutAccount?.accountNumber || offer.bankAccount.accountNumber, 32);
  const acctHolder = isTakerBuyingCrypto
    ? clampStr(offer.bankAccount.accountHolder, 80)
    : clampStr(sellerPayoutAccount?.accountHolder || takerName, 80);

  const now = Date.now();
  const orderId = `p2pord-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const expiresAtMs = now + 15 * 60 * 1000;
  const orderPath = `p2p_orders/${orderId}`;

  // Ensure profile exists for Firestore Master Gate
  const profSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'profile'));
  if (!profSnap.exists()) {
    await syncUserProfileToFirestore(user, profile, wallet);
  }

  const payload = {
    id: orderId,
    offerId: offer.id,
    offerOwnerUid: offer.ownerUid,
    takerUid: user.uid,
    buyerUid,
    sellerUid,
    buyerName,
    sellerName,
    buyerWalletAddress,
    sellerWalletAddress,
    side: offer.side,
    asset: offer.asset,
    network: offer.network,
    fiatNGN: Math.round(fiatNGN),
    cryptoAmount: Number(cryptoAmount),
    unitPriceNGN: Number(offer.priceNGN),
    paymentMethod,
    bankName: isTakerBuyingCrypto ? offer.bankAccount.bankName : paymentMethod,
    accountNumber: acctNumber,
    accountHolder: acctHolder,
    status: 'awaiting_payment' as const,
    txHash: '',
    explorerUrl: '',
    expiresAtMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'p2p_orders', orderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, orderPath);
  }

  // Write initial room notice in messages subcollection
  const sysMsgId = `sys-${now}`;
  const dec = offer.asset === 'USDT' || offer.asset === 'USDC' ? 4 : 6;
  const introText = clampStr(
    `Order opened (${cryptoAmount.toFixed(dec)} ${offer.asset} on ${offer.network}). Buyer transfers fiat to ${acctHolder} (${paymentMethod}), then seller signs direct mainnet transfer to ${buyerWalletAddress.slice(0, 8)}...`,
    500
  );
  try {
    await setDoc(doc(db, 'p2p_orders', orderId, 'messages', sysMsgId), {
      id: sysMsgId,
      orderId,
      buyerUid,
      sellerUid,
      senderUid: user.uid,
      senderName: takerName,
      senderRole: 'system',
      text: introText,
      txHash: '',
      explorerUrl: '',
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if intro message fails
  }

  return mapOrderDoc(orderId, { ...payload, createdAt: now });
}

export function subscribeToP2POrderMessages(
  user: User,
  order: P2POrder,
  onMessages: (messages: P2PChatMessage[]) => void
): () => void {
  if (!user.uid || !user.emailVerified) {
    onMessages([]);
    return () => {};
  }
  const roleField = order.buyerUid === user.uid ? 'buyerUid' : 'sellerUid';
  const msgQuery = query(
    collection(db, 'p2p_orders', order.id, 'messages'),
    where(roleField, '==', user.uid),
    limit(100)
  );
  return onSnapshot(
    msgQuery,
    (snap) => {
      const list: P2PChatMessage[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id || docSnap.id),
          orderId: String(d.orderId || order.id),
          senderUid: String(d.senderUid || ''),
          senderName: String(d.senderName || 'User'),
          sender:
            d.senderRole === 'buyer' || d.senderRole === 'seller' ? d.senderRole : 'system',
          text: String(d.text || ''),
          txHash: typeof d.txHash === 'string' && d.txHash ? d.txHash : undefined,
          explorerUrl:
            typeof d.explorerUrl === 'string' && d.explorerUrl ? d.explorerUrl : undefined,
          timestamp: timestampToMs(d.createdAt),
        };
      });
      list.sort((a, b) => a.timestamp - b.timestamp);
      onMessages(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `p2p_orders/${order.id}/messages`);
      } catch {
        // Ignore transient disconnect
      }
    }
  );
}

export async function sendP2PMessageInFirestore(
  user: User,
  order: P2POrder,
  senderName: string,
  text: string,
  options?: { role?: 'buyer' | 'seller' | 'system'; txHash?: string; explorerUrl?: string }
): Promise<void> {
  const cleanText = clampStr(text, 500);
  if (!cleanText || !user.uid || !user.emailVerified) return;
  const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const inferredRole: 'buyer' | 'seller' | 'system' =
    options?.role || (order.buyerUid === user.uid ? 'buyer' : 'seller');
  const path = `p2p_orders/${order.id}/messages/${msgId}`;

  try {
    await setDoc(doc(db, 'p2p_orders', order.id, 'messages', msgId), {
      id: msgId,
      orderId: order.id,
      buyerUid: order.buyerUid,
      sellerUid: order.sellerUid,
      senderUid: user.uid,
      senderName: clampStr(senderName, 80) || 'Trader',
      senderRole: inferredRole,
      text: cleanText,
      txHash: sanitizeTxHash(options?.txHash),
      explorerUrl: sanitizeHttpsUrl(options?.explorerUrl),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markP2POrderPaidInFirestore(
  user: User,
  order: P2POrder,
  senderName: string
): Promise<void> {
  const path = `p2p_orders/${order.id}`;
  try {
    await updateDoc(doc(db, 'p2p_orders', order.id), {
      status: 'paid_verifying',
      updatedAt: serverTimestamp(),
    });
    await sendP2PMessageInFirestore(
      user,
      order,
      senderName,
      'Buyer marked fiat transfer as sent. Waiting for seller to verify bank receipt and broadcast crypto on-chain.',
      { role: 'system' }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function settleP2POrderOnChainInFirestore(
  user: User,
  order: P2POrder,
  senderName: string,
  txHash: string,
  explorerUrl: string
): Promise<void> {
  const cleanHash = sanitizeTxHash(txHash);
  const cleanExplorer = sanitizeHttpsUrl(explorerUrl);
  if (!cleanHash || !cleanExplorer) {
    throw new Error('A valid mainnet transaction hash and block explorer URL are required.');
  }
  const path = `p2p_orders/${order.id}`;
  try {
    await updateDoc(doc(db, 'p2p_orders', order.id), {
      status: 'completed',
      txHash: cleanHash,
      explorerUrl: cleanExplorer,
      updatedAt: serverTimestamp(),
    });
    await sendP2PMessageInFirestore(
      user,
      order,
      senderName,
      `On-chain crypto transfer broadcast (${cleanHash.slice(0, 12)}...). Order settled.`,
      { role: 'system', txHash: cleanHash, explorerUrl: cleanExplorer }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelP2POrderInFirestore(
  user: User,
  order: P2POrder,
  senderName: string
): Promise<void> {
  const path = `p2p_orders/${order.id}`;
  try {
    await updateDoc(doc(db, 'p2p_orders', order.id), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    await sendP2PMessageInFirestore(
      user,
      order,
      senderName,
      `Order cancelled by ${order.buyerUid === user.uid ? 'buyer' : 'seller'}.`,
      { role: 'system' }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function mapSupportTicketDoc(id: string, d: Record<string, unknown>): SupportTicketRecord {
  const ticketType: SupportTicketType = d.ticketType === 'live_call' ? 'live_call' : 'complaint';
  const status: SupportTicketStatus =
    d.status === 'resolved' || d.status === 'in_review' ? d.status : 'open';
  const category = (d.category as SupportTicketCategory) || 'P2P Dispute';
  const preferredWindow = (d.preferredWindow as SupportTicketWindow) || 'Written Ticket';

  return {
    id: String(d.id || id),
    ownerUid: String(d.ownerUid || ''),
    ownerName: String(d.ownerName || 'User'),
    ownerEmail: String(d.ownerEmail || ''),
    ticketType,
    category,
    referenceId: String(d.referenceId || ''),
    contactPhone: String(d.contactPhone || ''),
    preferredWindow,
    subject: String(d.subject || ''),
    details: String(d.details || ''),
    status,
    createdAt: timestampToMs(d.createdAt),
    updatedAt: timestampToMs(d.updatedAt),
  };
}

export function subscribeToMySupportTickets(
  user: User,
  onTickets: (tickets: SupportTicketRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!user.uid || !user.emailVerified) {
    onTickets([]);
    return () => {};
  }

  const ticketsQuery = query(
    collection(db, 'support_tickets'),
    where('ownerUid', '==', user.uid),
    limit(50)
  );

  return onSnapshot(
    ticketsQuery,
    (snap) => {
      const list = snap.docs
        .map((docSnap) => mapSupportTicketDoc(docSnap.id, docSnap.data()))
        .sort((a, b) => b.createdAt - a.createdAt);
      onTickets(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'support_tickets');
      } catch {
        // Error surfaced cleanly via onError callback
      }
    }
  );
}

export async function createSupportTicketInFirestore(
  user: User,
  profile: UserProfile,
  wallet: ConnectedWeb3Wallet | null,
  input: {
    ticketType: SupportTicketType;
    category: SupportTicketCategory;
    referenceId?: string;
    contactPhone?: string;
    preferredWindow: SupportTicketWindow;
    subject: string;
    details: string;
  }
): Promise<SupportTicketRecord> {
  if (!user.uid || !VALID_ID_REGEX.test(user.uid) || !user.emailVerified || !user.email) {
    throw new Error('Verified Google sign-in is required to submit a support ticket.');
  }

  const ownerEmail = clampStr(user.email, 254);
  const ownerName = clampStr(profile.displayName || user.displayName || 'Sprint Trader', 80) || 'Sprint Trader';
  const subject = clampStr(input.subject, 120);
  const details = clampStr(input.details, 1000);
  const referenceId = clampStr(input.referenceId, 128);
  const contactPhone = clampStr(input.contactPhone, 40);

  if (subject.length < 3) {
    throw new Error('Subject must be at least 3 characters.');
  }
  if (details.length < 5) {
    throw new Error('Please provide at least 5 characters of details.');
  }
  if (input.ticketType === 'live_call' && contactPhone.length < 6) {
    throw new Error('Please enter a valid phone number or WhatsApp contact for a callback.');
  }

  // Ensure private profile exists to satisfy Firestore security gate
  const profSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'profile'));
  if (!profSnap.exists()) {
    await syncUserProfileToFirestore(user, profile, wallet);
  }

  const now = Date.now();
  const prefix = input.ticketType === 'live_call' ? 'call' : 'tkt';
  const ticketId = `${prefix}-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `support_tickets/${ticketId}`;

  const payload = {
    id: ticketId,
    ownerUid: user.uid,
    ownerName,
    ownerEmail,
    ticketType: input.ticketType,
    category: input.category,
    referenceId,
    contactPhone,
    preferredWindow: input.preferredWindow,
    subject,
    details,
    status: 'open' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'support_tickets', ticketId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return mapSupportTicketDoc(ticketId, { ...payload, createdAt: now, updatedAt: now });
}

