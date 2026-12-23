import React from 'react';
import { CryptoSymbol } from '../types/exchange';

interface CoinIconProps {
  symbol: CryptoSymbol | 'NGN';
  size?: number;
}

const COIN_META: Record<CryptoSymbol | 'NGN', { bg: string; fg: string; glyph: string }> = {
  BTC: { bg: '#F7931A', fg: '#0B0E11', glyph: '₿' },
  ETH: { bg: '#627EEA', fg: '#FFFFFF', glyph: 'Ξ' },
  SOL: { bg: '#14F195', fg: '#0B0E11', glyph: 'S' },
  BNB: { bg: '#F3BA2F', fg: '#0B0E11', glyph: 'B' },
  XRP: { bg: '#2B7FF7', fg: '#FFFFFF', glyph: 'X' },
  TRX: { bg: '#EB0029', fg: '#FFFFFF', glyph: 'T' },
  USDT: { bg: '#26A17B', fg: '#FFFFFF', glyph: '₮' },
  USDC: { bg: '#2775CA', fg: '#FFFFFF', glyph: '$' },
  NGN: { bg: '#008751', fg: '#FFFFFF', glyph: '₦' },
};

export const CoinIcon: React.FC<CoinIconProps> = ({ symbol, size = 24 }) => {
  const meta = COIN_META[symbol] || COIN_META.USDT;
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundColor: meta.bg,
        color: meta.fg,
        fontSize: Math.max(10, Math.round(size * 0.52)),
      }}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-mono font-bold select-none leading-none"
    >
      {meta.glyph}
    </span>
  );
};
