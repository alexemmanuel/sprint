import React, { useEffect } from 'react';
import { FileText, ShieldCheck, X } from 'lucide-react';

export type LegalDocType = 'privacy' | 'terms';

interface LegalModalProps {
  doc: LegalDocType | null;
  onSelectDoc: (doc: LegalDocType) => void;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ doc, onSelectDoc, onClose }) => {
  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose]);

  if (!doc) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={doc === 'privacy' ? 'Sprint Privacy Policy' : 'Sprint Terms & Conditions'}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[86vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5">
            {doc === 'privacy' ? (
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            ) : (
              <FileText className="w-4 h-4 text-[var(--accent)]" />
            )}
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {doc === 'privacy' ? 'Privacy Policy' : 'Terms & Conditions'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal document"
            className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => onSelectDoc('privacy')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                doc === 'privacy'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onSelectDoc('terms')}
              className={`px-3 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                doc === 'terms'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Terms &amp; Conditions
            </button>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            Effective Date: December 2026
          </span>
        </div>

        {/* Scrollable Legal Content */}
        <div className="p-5 overflow-y-auto flex flex-col gap-4 text-xs leading-relaxed text-[var(--text-secondary)]">
          {doc === 'privacy' ? (
            <>
              <p className="text-[var(--text-primary)] font-medium">
                Sprint (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;) respects your financial privacy and self-custody sovereignty. This Privacy Policy explains what information is processed when you use the Sprint exchange interface, Self-Custody Wallet, Live Multi-User P2P Marketplace, Paystack Checkout, Instant Convert, and Jarvis Support Assistant.
              </p>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  1. Non-Custodial Keys &amp; AES-256-GCM Device Vault
                </h3>
                <p>
                  When you create or import a Sprint Wallet, your 12-word BIP-39 recovery phrase and derived multi-chain keys (Bitcoin Native SegWit <span className="font-mono">bc1q</span>, Solana, and EVM accounts) are generated locally in your browser. Private keys can be encrypted on your device using AES-256-GCM with a PBKDF2-derived key from your chosen vault passphrase. Sprint never transmits, receives, logs, or has the ability to view or recover your recovery phrase, private keys, or vault passphrase.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  2. Google Sign-In, Cloud Firestore &amp; Multi-User P2P Data
                </h3>
                <p>
                  Sprint uses Firebase Authentication (Google Sign-In) and Cloud Firestore to coordinate live multi-user features. Your private profile settings are restricted to your verified account, while published P2P advertisements, participant-scoped P2P orders, and real-time trade chat messages are isolated to the buyer and seller participating in each order under deployed Firestore security rules. Optional WebAuthn device lock checks never share raw biometric data outside your device.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  3. Paystack Fiat Checkout &amp; Public Blockchain RPCs
                </h3>
                <p>
                  When you initiate a fiat checkout via Paystack, your checkout email, fiat amount, and order reference are sent securely from our server to Paystack&apos;s API using server-side credentials. For live balance queries and client-signed mainnet broadcasts, Sprint communicates with public blockchain RPC nodes (Ethereum, Base, BNB Smart Chain, Arbitrum One, Polygon PoS, OP Mainnet, Solana) and Mempool.space (Bitcoin) using only public wallet addresses and signed raw transactions.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  4. Jarvis Support Assistant (AI Privacy)
                </h3>
                <p>
                  When you ask questions in Jarvis, your question and recent conversation turns—along with non-sensitive context such as active view, display currency, and wallet connection status—are routed through our server in stateless mode so your chat prompts are not retained on model servers. Never enter your 12-word recovery phrase, private keys, vault passphrase, or bank credentials into Jarvis chat.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  5. Local Preferences, History &amp; Data Deletion
                </h3>
                <p>
                  Theme preference (Light/Dark), selected fiat currency, local trading engine state, and security preferences (2FA toggle, anti-phishing code, withdrawal address whitelist) are stored locally in your browser. You can disconnect external wallets, remove your encrypted device vault, or clear browser storage at any time to permanently erase local data from your device.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  6. Security Responsibility &amp; Policy Updates
                </h3>
                <p>
                  Always back up your 12-word recovery phrase offline before sending or receiving real mainnet funds, and verify destination networks before signing any transfer. We may update this Privacy Policy as features evolve; continued use after updates constitutes acceptance of the revised policy.
                </p>
              </section>
            </>
          ) : (
            <>
              <p className="text-[var(--text-primary)] font-medium">
                By accessing Sprint, signing in with Google, connecting or creating a self-custody wallet, or placing any fiat checkout, on-chain transfer, P2P trade, or trading order, you agree to these Terms &amp; Conditions.
              </p>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  1. Eligibility &amp; Live vs. Local Platform Scope
                </h3>
                <p>
                  You confirm that you are of legal age in your jurisdiction and permitted to use digital asset services. Self-custody Wallet Deposits and Withdrawals, Live Multi-User P2P On-Chain Releases, and Paystack Fiat Checkouts execute real transactions. By contrast, Spot/Perpetual orderbook trading (up to 50x leverage) and Instant Convert operate on Sprint&apos;s local exchange engine state rather than settling on an external centralized liquidity venue.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  2. Self-Custody Wallet &amp; Irrevocable Key Responsibility
                </h3>
                <p>
                  Sprint Wallet is non-custodial. You are solely responsible for safeguarding your 12-word recovery phrase, private keys, and encrypted vault passphrase. Never share or screenshot your recovery phrase. If you lose your recovery phrase or reset your browser without an offline backup, Sprint cannot recover your wallet or any mainnet assets held at those addresses.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  3. Supported Networks, Gas Fees &amp; Mainnet Transfers
                </h3>
                <p>
                  Live self-custody transfers support USDT (Arbitrum One, BNB Smart Chain BEP20, Polygon PoS, OP Mainnet, Ethereum ERC20), USDC (Base, Arbitrum One, BNB Smart Chain BEP20, Polygon PoS, OP Mainnet, Ethereum ERC20), ETH (Base, Arbitrum One, OP Mainnet, Ethereum Mainnet), BTC (Bitcoin Native SegWit <span className="font-mono">bc1q</span> payment-only—no Taproot <span className="font-mono">bc1p</span> NFTs), SOL (Solana Mainnet), and BNB (BNB Smart Chain). Sending ERC-20 tokens requires a small balance of the destination chain&apos;s native gas token (ETH, BNB, or POL). All broadcast blockchain transactions are final and irreversible.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  4. Paystack Checkout &amp; Platform Service Fees
                </h3>
                <p>
                  A transparent platform service fee of ₦50 NGN (or its live equivalent in your selected display currency) applies to Paystack fiat checkouts and is displayed upfront before payment confirmation. On-chain transfers also incur live blockchain gas or miner fees paid directly to network validators/miners.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  5. Live Multi-User P2P Settlement &amp; Prohibited Conduct
                </h3>
                <p>
                  In the P2P Marketplace, fiat payments occur off-chain via supported payment rails, and crypto settlement executes on-chain when the seller signs and broadcasts funds directly to the buyer&apos;s registered wallet address. Self-trading on your own advertisement, third-party payments, chargeback fraud, forged receipts, or abusive activity are strictly prohibited.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  6. Risk Disclosure &amp; Limitation of Liability
                </h3>
                <p>
                  Digital assets carry substantial market volatility and technical risk. Responses from the Jarvis assistant are informational documentation guides only and do not constitute financial, legal, or investment advice. Sprint is provided on an &ldquo;as is&rdquo; basis and is not liable for losses caused by blockchain congestion, third-party RPC/payment outages, lost recovery phrases, or user-selected wrong networks or addresses.
                </p>
              </section>
            </>
          )}
        </div>

        {/* Footer Action */}
        <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-bold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] rounded-md transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
