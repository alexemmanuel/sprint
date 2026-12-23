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
            Effective Date: November 2026
          </span>
        </div>

        {/* Scrollable Legal Content */}
        <div className="p-5 overflow-y-auto flex flex-col gap-4 text-xs leading-relaxed text-[var(--text-secondary)]">
          {doc === 'privacy' ? (
            <>
              <p className="text-[var(--text-primary)] font-medium">
                Sprint (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;) respects your financial privacy and self-custody sovereignty. This Privacy Policy explains what information is processed when you use the Sprint exchange interface, Sprint Wallet, Instant Convert, and P2P Smart Vault.
              </p>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  1. Non-Custodial Keys &amp; Local Wallet Data
                </h3>
                <p>
                  When you create or import a Sprint Wallet, your 12-word recovery seed phrase, derived multi-chain private keys (Bitcoin bc1q / 1... payment addresses, Solana, Ethereum, Base, and Robinhood EVM), and hashed 6-digit Wallet PIN are generated and stored locally in your browser&apos;s storage. Sprint never receives, logs, transmits, or has the technical ability to view or recover your seed phrase, private keys, or PIN.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  2. Biometrics &amp; Device Authentication
                </h3>
                <p>
                  Optional Touch ID, Face ID, fingerprint, or Windows Hello authentication uses your browser&apos;s WebAuthn platform authenticator standard. Raw biometric templates never leave your device&apos;s secure enclave and are never accessible to Sprint.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  3. Identity Verification (KYC) &amp; Profile Details
                </h3>
                <p>
                  To unlock regulated payment rails, P2P trading, and higher daily limits, you may submit optional account profile details (display name, email, handle) and Identity Verification (Lv. 1 Standard or Lv. 2 Advanced) records such as legal name, country, government ID reference, and proof of address. This data is used solely to determine verification tier eligibility, prevent fraud, and support Smart Vault dispute resolution.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  4. Market Data &amp; Network Requests
                </h3>
                <p>
                  Sprint fetches live cryptocurrency market tickers and orderbook quotes from public exchange feeds and interacts with browser wallet extensions (such as MetaMask, Phantom, Solflare, Robinhood, Coinbase, and Trust Wallet) only when you explicitly initiate a connection or signature request.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  5. Local Storage, Preferences &amp; Data Deletion
                </h3>
                <p>
                  Theme preference (Light/Dark), display currency, wallet session state, and security preferences (2FA toggle, anti-phishing code, withdrawal address whitelist) are stored in your device&apos;s local storage. You may disconnect your wallet, reset your local Sprint Wallet, or clear browser storage at any time to permanently erase local data from your device.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  6. Security Responsibility &amp; Updates
                </h3>
                <p>
                  Always protect your device, back up your recovery phrase offline, and never share your private keys or PIN with anyone claiming to represent Sprint. We may update this Privacy Policy periodically; continued use of Sprint after updates constitutes acceptance of the revised policy.
                </p>
              </section>
            </>
          ) : (
            <>
              <p className="text-[var(--text-primary)] font-medium">
                By accessing Sprint, connecting or creating a wallet, or placing any conversion, spot, perpetual, or P2P Smart Vault order, you agree to be bound by these Terms &amp; Conditions.
              </p>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  1. Eligibility &amp; Verification Tiers
                </h3>
                <p>
                  You confirm that you are of legal age in your jurisdiction and permitted to use digital asset services. Certain platform features—including Card/Fiat rails, P2P Smart Vault orders, spot/perpetual execution, and posting P2P merchant ads—require a connected wallet and completion of applicable Identity Verification levels (Lv. 1 Standard or Lv. 2 Advanced).
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  2. Self-Custody Wallet &amp; Irrevocable Key Responsibility
                </h3>
                <p>
                  Sprint Wallet is a self-custody multi-chain wallet. You are solely responsible for safeguarding your 12-word recovery phrase, private keys, and 6-digit PIN. Never show, screenshot, or share your seed phrase or private keys with anybody. If you lose your recovery phrase or reset your device without an offline backup, Sprint cannot recover your wallet or funds.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  3. Cryptocurrency Addresses &amp; On-Chain Transfers
                </h3>
                <p>
                  Bitcoin receiving addresses generated in Sprint Wallet are payment-only addresses (Native SegWit bc1q or Legacy 1...) and do not support Ordinals or Taproot NFTs. Always verify destination addresses and network selections (TRC20, ERC20, Base, Robinhood EVM, BEP20, SOL, BTC, XRP) before sending funds. Blockchain transactions are irreversible once broadcast.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  4. Platform Service Fees, Trading &amp; Leverage Risk Disclosure
                </h3>
                <p>
                  A transparent platform service fee of ₦50 NGN (or its live equivalent in your selected display currency) applies to Paystack checkouts, fiat sales, and crypto conversions and is displayed upfront in every order summary before confirmation. Digital asset prices are highly volatile; spot trades and leveraged perpetual contracts (up to 50x) carry substantial risk of financial loss, including full liquidation of margin collateral. Nothing on Sprint constitutes financial, investment, or tax advice.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  5. P2P Smart Vault &amp; Prohibited Conduct
                </h3>
                <p>
                  P2P buyers and sellers must transfer exact order amounts using verified payment accounts matching their registered identity. Third-party payments, chargeback fraud, forged payment receipts, money laundering, or attempting to circumvent Smart Vault protections are strictly prohibited and may result in permanent account suspension.
                </p>
              </section>

              <section className="flex flex-col gap-1.5">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  6. Limitation of Liability
                </h3>
                <p>
                  Sprint is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of any kind. To the fullest extent permitted by law, Sprint is not liable for losses arising from market volatility, third-party wallet extensions, network congestion, unauthorized access due to compromised keys or PINs, or user input errors.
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
