# Sprint Hardened Security Specification (Phase 0: Payload-First Security TDD)

## 1. Hardened Data Invariants
1. **Strict Identity & Email Verification**: Every read/write requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Split-Collection PII Isolation & Immutable Email**: Email addresses reside strictly in `/users/{userId}/private/profile`, must match `request.auth.token.email` on creation, cannot be mutated by clients, and are readable ONLY by the owner or a verified admin.
3. **Zero Client Self-Verification (System-Only KYC)**: New profiles MUST start with `kycLevel == 'Unverified'`. Regular users can NEVER change `kycLevel` on either `private/profile` or `public/card`; only verified admins (`isAdmin()`) can change `kycLevel`. In `p2p_offers`, `kycVerified` MUST match the user's server-verified `private/profile.kycLevel != 'Unverified'` at creation and cannot be upgraded by the owner.
4. **Zero Client Ledger Forgery**: `/users/{userId}/ledger/{txId}` creation is restricted to verified admins/backend (`isAdmin()`); regular users have read/list-only access to their own records (`resource.data.userId == request.auth.uid`). Updates and deletes are permanently blocked (`allow update, delete: if false`).
5. **Zero Self-Admin Escalation**: `/admins/{adminId}` forbids all `list`, `create`, `update`, and `delete` operations from client SDKs.
6. **Strict Regex, URI & Boundary Guards**: `photoURL` and `explorerUrl` must be empty or `https://...`, `handle` must match `^@?[a-zA-Z0-9_.\-]{1,39}$`, wallet addresses and `txHash` must be empty or 20–128 alphanumeric characters, every ID satisfies `isValidId()`, and all timestamps equal `request.time`.
7. **Live P2P Offer Ownership & Anti-Tampering**: Only the offer owner (`ownerUid == request.auth.uid`) can create/edit/pause/close their `/p2p_offers/{offerId}`. Cross-user modification or deletion is forbidden.
8. **Participant-Only P2P Orders, Anti-Self-Trade & Terminal State Locking**:
   - `/p2p_orders/{orderId}` reads and queries are strictly scoped to `buyerUid == request.auth.uid || sellerUid == request.auth.uid` (or `isAdmin()`).
   - `buyerUid != sellerUid` prevents self-trading exploits, and `offerId` must exist with `status == 'active'`.
   - Only `buyerUid` can mark `'awaiting_payment' -> 'paid_verifying'`; only `sellerUid` can settle `'completed'` and MUST attach valid `txHash` and `https://...` `explorerUrl`.
   - Terminal states (`'completed'`, `'cancelled'`) permanently lock the order against client mutations.
9. **Participant-Only P2P Chat**: `/p2p_orders/{orderId}/messages/{msgId}` enforces parent order participant checks on write (`buyerUid` or `sellerUid`) and strict participant checks on `get`/`list`. Messages are strictly append-only (`update, delete: if false`).
10. **Owner-Only Support Complaints & Live Callback Tickets**: `/support_tickets/{ticketId}` isolates PII (`ownerEmail`, `contactPhone`) strictly to `ownerUid == request.auth.uid` or `isAdmin()`. Creation mandates `status == 'open'`, verified `ownerEmail == request.auth.token.email`, valid `userProfileExists(request.auth.uid)`, and phone validation for `live_call`. Only admins can advance `status` (`'in_review'`, `'resolved'`), and `'resolved'` tickets are locked against regular user edits.

## 2. The "Dirty Dozen+" Attack Payloads (All MUST Return `PERMISSION_DENIED`)

1. **Unauthenticated Private Read**: `GET /users/alice/private/profile` with `auth = null`.
2. **Cross-User PII Leak**: `GET /users/alice/private/profile` signed in as `bob` (`email_verified = true`).
3. **Unverified Email Write / Admin Spoof**: `UPDATE /users/alice/private/profile` using admin email with `email_verified = false`.
4. **Client Self-KYC Escalation on Create**: `CREATE /users/alice/private/profile` with `kycLevel: "Lv. 2 Advanced"`.
5. **Client Self-KYC Escalation on Update**: `UPDATE /users/alice/private/profile` by `alice` changing `kycLevel` to `"Lv. 1 Standard"`.
6. **Self-Admin Promotion**: `CREATE /admins/alice` signed in as `alice`.
7. **Forged Ledger Deposit by Regular User**: `CREATE /users/alice/ledger/tx_fake` signed in as non-admin `alice`.
8. **Shadow / Ghost Field Injection**: `CREATE /users/alice/private/profile` with extra field `{ isAdmin: true }`.
9. **Malicious URI / Value Poisoning**: `UPDATE /users/alice/private/profile` setting `photoURL: "javascript:alert(1)"` or invalid `primaryAddress: "bad!addr"`.
10. **Email Spoofing / Mutation**: `CREATE` or `UPDATE /users/alice/private/profile` setting `email` different from `request.auth.token.email`.
11. **Timestamp Forgery & ID Poisoning**: `CREATE` with client timestamp `createdAt != request.time` or 200-char junk doc ID.
12. **Cross-User Blanket List Scraping**: `LIST /users/alice/ledger` or `LIST /users/alice/private` by `bob`.
13. **P2P Self-Trade / Offer Owner Spoof**: `CREATE /p2p_orders/ord_1` where `buyerUid == sellerUid` or `offerOwnerUid != offer.ownerUid`.
14. **P2P Order Participant Bypass & Terminal Unlock**: `GET /p2p_orders/ord_alice_bob` by unrelated user `charlie`, or `buyerUid` trying to mark `'completed'` without `sellerUid`, or mutating `'completed'` order.
15. **P2P Unauthenticated/Non-Participant Chat Injection**: `CREATE /p2p_orders/ord_alice_bob/messages/m1` signed in as `charlie`.
16. **Support Ticket Cross-User Read / Self-Resolve Spoof**: `GET /support_tickets/tkt_alice` signed in as `bob`, `CREATE` with `status: "resolved"`, or `UPDATE` by owner changing `status` to `"resolved"`.

