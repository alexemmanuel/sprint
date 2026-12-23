/**
 * Phase 0: Hardened Security Rules Test Specification (Dirty Dozen+ Verification)
 * Verifies all adversarial payloads documented in security_spec.md against firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated private profile read',
    operation: 'get',
    path: '/users/alice/private/profile',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user PII read by non-owner',
    operation: 'get',
    path: '/users/alice/private/profile',
    auth: { uid: 'bob', email: 'bob@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Admin email spoof with email_verified = false',
    operation: 'update',
    path: '/users/alice/private/profile',
    auth: { uid: 'attacker', email: 'everythinghts@gmail.com', email_verified: false },
    payload: { kycLevel: 'Lv. 2 Advanced' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Client self-KYC escalation on profile creation',
    operation: 'create',
    path: '/users/alice/private/profile',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'alice',
      email: 'alice@example.com',
      displayName: 'Alice',
      handle: '@alice',
      photoURL: '',
      kycLevel: 'Lv. 2 Advanced',
      walletProvider: '',
      primaryAddress: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Client self-KYC escalation on profile update',
    operation: 'update',
    path: '/users/alice/private/profile',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { kycLevel: 'Lv. 1 Standard' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Self-admin privilege escalation write to /admins',
    operation: 'create',
    path: '/admins/alice',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { uid: 'alice' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Regular user forging deposit entry in /ledger',
    operation: 'create',
    path: '/users/alice/ledger/tx_forged_1',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      id: 'tx_forged_1',
      userId: 'alice',
      type: 'deposit',
      asset: 'USDT',
      amount: 999999,
      network: 'ERC20',
      status: 'Completed',
      note: 'forged',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Shadow / ghost field injection (isAdmin)',
    operation: 'create',
    path: '/users/alice/private/profile',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      uid: 'alice',
      email: 'alice@example.com',
      displayName: 'Alice',
      handle: '@alice',
      photoURL: '',
      kycLevel: 'Unverified',
      walletProvider: '',
      primaryAddress: '',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'JavaScript URI injection in photoURL and malformed wallet address',
    operation: 'update',
    path: '/users/alice/private/profile',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { photoURL: 'javascript:alert(1)', primaryAddress: 'bad!addr' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Email mismatch / spoofing on profile creation',
    operation: 'create',
    path: '/users/alice/private/profile',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { uid: 'alice', email: 'victim@example.com', kycLevel: 'Unverified' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'ID poisoning with 200-char junk document ID',
    operation: 'create',
    path: `/users/alice/ledger/${'x'.repeat(200)}`,
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: { id: 'x'.repeat(200), userId: 'alice' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-user blanket list scraping on ledger',
    operation: 'list',
    path: '/users/alice/ledger',
    auth: { uid: 'bob', email: 'bob@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'P2P self-trading order exploit (buyerUid == sellerUid)',
    operation: 'create',
    path: '/p2p_orders/ord_self_1',
    auth: { uid: 'alice', email: 'alice@example.com', email_verified: true },
    payload: {
      id: 'ord_self_1',
      offerId: 'offer_alice',
      offerOwnerUid: 'alice',
      takerUid: 'alice',
      buyerUid: 'alice',
      sellerUid: 'alice',
      status: 'awaiting_payment',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Non-participant reading private P2P order or buyer completing order without seller txHash',
    operation: 'get',
    path: '/p2p_orders/ord_alice_bob',
    auth: { uid: 'charlie', email: 'charlie@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Non-participant injecting chat message into someone else P2P order',
    operation: 'create',
    path: '/p2p_orders/ord_alice_bob/messages/msg_1',
    auth: { uid: 'charlie', email: 'charlie@example.com', email_verified: true },
    payload: {
      id: 'msg_1',
      orderId: 'ord_alice_bob',
      senderUid: 'charlie',
      text: 'send funds to my address instead',
    },
    expected: 'PERMISSION_DENIED',
  },
];
