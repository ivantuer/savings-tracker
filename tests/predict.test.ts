import { describe, expect, it } from 'vitest';
import { netWorth } from '../src/calc';
import { assetValue, projectAsset, projectRate, scenarioAssets } from '../src/predict-core';
import type { Position } from '../src/types';
import { baseState, wallet } from './helpers';

const crypto = (id: string, walletId: string, quantity: number): Position => ({
  id, walletId, type: 'crypto', name: 'BTC', symbol: 'BTC', coingeckoId: 'bitcoin', quantity, updatedAt: '2026-01-01T00:00:00Z',
});

const twoWallets = () => baseState({
  wallets: [wallet('w1', 'crypto'), wallet('w2', 'crypto'), wallet('cash', 'cash')],
  positions: [
    crypto('a', 'w1', 0.1),
    crypto('b', 'w2', 0.05),
    { id: 'uah', walletId: 'cash', type: 'fiat', name: 'UAH', quantity: 4000, currency: 'UAH', updatedAt: '2026-01-01T00:00:00Z' },
  ],
  prices: { crypto: { bitcoin: 40000 }, stocks: {} },
});

describe('scenario assets', () => {
  it('groups the same coin held in two wallets into one asset', () => {
    const [btc] = scenarioAssets(twoWallets());
    expect(btc.key).toBe('crypto|bitcoin');
    expect(btc.quantity).toBeCloseTo(0.15);
    expect(btc.valueUsd).toBeCloseTo(6000);
    expect(btc.wallets).toEqual(['w1', 'w2']);
    expect(btc.unit).toBe('USD');
  });

  it('prices a fund in hryvnia', () => {
    const s = baseState({
      wallets: [wallet('i', 'inzhur')],
      positions: [
        { id: 'reit', walletId: 'i', type: 'manual', name: 'REIT', symbol: 'REIT', quantity: 10, currency: 'UAH', unitPrice: 11, updatedAt: '2026-01-01T00:00:00Z' },
      ],
    });
    const [fund] = scenarioAssets(s);
    expect(fund.key).toBe('manual|REIT');
    expect(fund.price).toBe(11);
    expect(fund.unit).toBe('UAH');
  });
});

describe('projections', () => {
  it('moves every position of the asset and leaves the rest alone', () => {
    const s = twoWallets();
    const key = scenarioAssets(s)[0].key;
    const projected = projectAsset(s, key, 80000);
    expect(assetValue(projected, key, 'USD')).toBeCloseTo(12000);
    expect(netWorth(projected, 'USD')).toBeCloseTo(12100); // 0.15 × 80,000 + the 4,000 UAH cash
    expect(netWorth(s, 'USD')).toBeCloseTo(6100); // the original state is not mutated
  });

  it('replaces a fund price through the Inzhur quote', () => {
    const s = baseState({
      wallets: [wallet('i', 'inzhur')],
      positions: [
        { id: 'reit', walletId: 'i', type: 'manual', name: 'REIT', symbol: 'REIT', quantity: 10, currency: 'UAH', unitPrice: 11, updatedAt: '2026-01-01T00:00:00Z' },
      ],
    });
    const key = scenarioAssets(s)[0].key;
    const projected = projectAsset(s, key, 20);
    expect(assetValue(projected, key, 'UAH')).toBeCloseTo(200);
  });

  it('changes the hryvnia value with the rate but not the dollar value', () => {
    const s = twoWallets();
    expect(netWorth(s, 'UAH')).toBeCloseTo(244000); // 6,100 USD × 40
    const projected = projectRate(s, 50);
    expect(netWorth(projected, 'UAH')).toBeCloseTo(304000); // 6,000 USD × 50 + 4,000 UAH
    expect(netWorth(projected, 'USD')).toBeCloseTo(6080); // the 4,000 UAH is worth 80 dollars, not 100
  });
});
