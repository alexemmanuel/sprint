# Sprint Exchange

Multi-chain cryptocurrency exchange terminal, self-custody HD wallet, live multi-user P2P marketplace, Paystack fiat checkout, and grounded AI support assistant (**Jarvis**).

## Key Capabilities

- **Self-Custody Multi-Chain Wallet**: Local 12-word BIP-39 mnemonic derivation for Bitcoin Native SegWit (`bc1q`), Solana Mainnet (`Ed25519`), and EVM networks (`Ethereum`, `Base`, `BNB Smart Chain`, `Arbitrum One`, `Polygon PoS`, `OP Mainnet`), protected at rest in an AES-256-GCM PBKDF2 encrypted device vault.
- **Live Mainnet Deposits & Withdrawals**: Real blockchain receiving addresses/QR codes, live balance polling with multi-RPC failover (`server.ts`), and client-signed mainnet broadcasts with block explorer transaction links.
- **Live Multi-User P2P Marketplace**: Real-time P2P advertisements, participant-isolated orders, and peer chat backed by Cloud Firestore security rules, with direct on-chain crypto settlement signed by the seller's wallet.
- **Paystack Fiat Checkout**: Server-initialized Paystack payment sessions with transparent `₦50 NGN` platform service fee and server-side settlement verification.
- **Spot, Perpetuals & Instant Convert**: Real-time market charts, orderbook depth, local trading engine, and 8 switchable display currencies (`USD`, `NGN`, `GHS`, `KES`, `ZAR`, `GBP`, `EUR`, `CAD`).
- **Jarvis RAG Support Assistant**: Server-side Gemini Interactions API (`gemini-helium`, `store: false`) grounded in Sprint's curated knowledge base with source citations.

## Supported Mainnet Networks & Assets

| Asset | Supported Networks | Notes |
| --- | --- | --- |
| **USDT** | Arbitrum One, BNB Smart Chain (`BEP20`), Polygon PoS, OP Mainnet, Ethereum (`ERC20`) | Requires native gas (`ETH`, `BNB`, or `POL`) to send |
| **USDC** | Base, Arbitrum One, BNB Smart Chain (`BEP20`), Polygon PoS, OP Mainnet, Ethereum (`ERC20`) | Requires native gas (`ETH`, `BNB`, or `POL`) to send |
| **ETH** | Base, Arbitrum One, OP Mainnet, Ethereum Mainnet | Native gas asset |
| **BTC** | Bitcoin Native SegWit (`bc1q`) | Payment-only (no Taproot `bc1p` NFTs) |
| **SOL** | Solana Mainnet | Native gas asset |
| **BNB** | BNB Smart Chain (`BEP20`) | Native gas asset |

> **Transparency Note**: Wallet Deposits/Withdrawals, Multi-User P2P On-Chain Releases, and Paystack Fiat Checkout execute live transactions. Spot/Perpetual orderbook trading and Instant Convert operate on Sprint's local trading engine state. Always back up your 12-word recovery phrase offline before funding mainnet addresses.

## Security & Privacy Architecture

- **Server-Side Secret Isolation**: `GEMINI_API_KEY` and `PAYSTACK_SECRET_KEY` are read exclusively on the backend (`server.ts`) and never bundled to the browser.
- **Authenticated API Routes**: Protected endpoints (`/api/assistant/jarvis`, `/api/payments/paystack/*`, `/api/chain/*/broadcast`) verify Firebase Google Sign-In ID tokens server-side.
- **Firestore Security Rules**: Private user profiles, P2P orders, and P2P order messages are isolated to verified participants; self-trading on P2P offers is blocked.
- **Git & Deployment Hygiene**: `.gitignore` excludes `firebase-applet-config.json`, `.env*`, `public/`, `Screenshot_*`, and `.aistudio/`.

## Environment Variables (Vercel / Self-Hosting)

When deploying externally (e.g., Vercel) without `firebase-applet-config.json` committed to Git, configure these environment variables in your host dashboard:

- **Server Secrets**:
  - `GEMINI_API_KEY`
  - `PAYSTACK_SECRET_KEY`
  - `PAYSTACK_SUBACCOUNT_CODE` *(optional)*
  - `PLATFORM_FEE_NGN` *(default: `50`)*
  - `FIREBASE_PROJECT_ID`
- **Public Firebase Web Client Config**:
  - `VITE_FIREBASE_API_KEY`
  - `VITE_FIREBASE_AUTH_DOMAIN`
  - `VITE_FIREBASE_PROJECT_ID`
  - `VITE_FIREBASE_STORAGE_BUCKET`
  - `VITE_FIREBASE_MESSAGING_SENDER_ID`
  - `VITE_FIREBASE_APP_ID`
  - `VITE_FIREBASE_DATABASE_ID`

## Local Development & Scripts

```bash
npm install
npm run dev      # Starts Express + Vite dev server on port 3000
npm run lint     # TypeScript check (tsc --noEmit)
npm run build    # Production Vite + PWA build into dist/
npm start        # Starts production Node server (server.ts)
```
