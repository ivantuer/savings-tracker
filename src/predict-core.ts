// "What if" scenarios. Pure functions (no DOM) so they can be tested in Node.
import type { AppState, Display, Position } from './types';
import { positionValue, unitPriceOf } from './calc';

export type AssetKind = 'crypto' | 'stock' | 'manual' | 'bond';

const SEP = '|';

export const assetKey = (kind: AssetKind, id: string) => `${kind}${SEP}${id}`;

/** Stable key for the thing a price belongs to: a coin, a stock, an Inzhur fund or an ОВДП issue. */
export function keyOf(p: Position): string | null {
  if (p.type === 'crypto' && p.coingeckoId) return assetKey('crypto', p.coingeckoId);
  if (p.type === 'stock' && p.symbol) return assetKey('stock', p.symbol.trim().toUpperCase());
  if (p.type === 'manual' && p.symbol) return assetKey('manual', p.symbol.trim().toUpperCase());
  if (p.type === 'bond' && p.bond?.isin) return assetKey('bond', p.bond.isin.trim().toUpperCase());
  return null;
}

/**
 * The price a scenario starts from, in the position's own currency. Bonds use the catalog sell price, without the
 * broker spread: the target the user types replaces that catalog price, and each position still applies its spread.
 */
function basePrice(p: Position, s: AppState): number | undefined {
  switch (p.type) {
    case 'crypto': return p.coingeckoId ? s.prices.crypto[p.coingeckoId] : undefined;
    case 'stock': return (p.symbol ? s.prices.stocks[p.symbol.toUpperCase()] : undefined) ?? p.manualPrice;
    case 'manual': return unitPriceOf(p, s);
    case 'bond':
      if (!p.bond) return undefined;
      return (p.bond.isin ? s.prices.bonds?.[p.bond.isin.toUpperCase()]?.sell : undefined) ?? p.bond.unitValue ?? p.bond.face;
    default: return undefined;
  }
}

export interface ScenarioAsset {
  key: string;
  kind: AssetKind;
  /** ticker or fund key when there is one, else the position name */
  label: string;
  /** the full name, when it differs from the label */
  name?: string;
  /** USD for crypto and stocks, UAH for Inzhur funds and ОВДП */
  unit: 'USD' | 'UAH';
  price: number;
  /** units across every wallet that holds this asset */
  quantity: number;
  wallets: string[];
  /** USD, for ordering the list */
  valueUsd: number;
}

/** Everything that has a market price and can be put into a scenario, grouped by the asset (BTC in two wallets is one). */
export function scenarioAssets(s: AppState): ScenarioAsset[] {
  const out = new Map<string, ScenarioAsset>();
  for (const p of s.positions) {
    if (p.credit) continue;
    const key = keyOf(p);
    if (!key) continue;
    const price = basePrice(p, s);
    const valueUsd = positionValue(p, s, 'USD');
    if (price == null || !(price > 0) || valueUsd == null) continue;
    const wallet = s.wallets.find((w) => w.id === p.walletId);
    const label = p.type === 'bond' ? p.name : (p.symbol ?? p.name);
    const cur = out.get(key);
    if (cur) {
      cur.quantity += p.quantity;
      cur.valueUsd += valueUsd;
      if (wallet && !cur.wallets.includes(wallet.name)) cur.wallets.push(wallet.name);
    } else {
      out.set(key, {
        key,
        kind: key.slice(0, key.indexOf(SEP)) as AssetKind,
        label,
        name: p.name !== label ? p.name : undefined,
        unit: p.type === 'crypto' || p.type === 'stock' ? 'USD' : 'UAH',
        price,
        quantity: p.quantity,
        wallets: wallet ? [wallet.name] : [],
        valueUsd,
      });
    }
  }
  return [...out.values()].sort((a, b) => b.valueUsd - a.valueUsd);
}

/** Value of one scenario asset (all its positions) in the display currency. */
export function assetValue(s: AppState, key: string, to: Display): number {
  return s.positions.filter((p) => keyOf(p) === key).reduce((sum, p) => sum + (positionValue(p, s, to) ?? 0), 0);
}

/** The state with one asset priced at `target`, leaving every other price and balance alone. */
export function projectAsset(s: AppState, key: string, target: number): AppState {
  const cut = key.indexOf(SEP);
  const kind = key.slice(0, cut);
  const id = key.slice(cut + 1);
  const prices = { ...s.prices };
  if (kind === 'crypto') prices.crypto = { ...prices.crypto, [id]: target };
  else if (kind === 'stock') prices.stocks = { ...prices.stocks, [id]: target };
  else if (kind === 'manual') prices.inzhur = { ...(prices.inzhur ?? {}), [id]: target };
  else if (kind === 'bond') prices.bonds = { ...(prices.bonds ?? {}), [id]: { ...(prices.bonds?.[id] ?? { buy: target }), sell: target } };
  return { ...s, prices };
}

/**
 * The state with a different USD/UAH rate. The scenario rate wins even in market mode, so the result is exactly the
 * number the user typed rather than the Monobank mid-rate.
 */
export function projectRate(s: AppState, usdUah: number): AppState {
  return {
    ...s,
    settings: { ...s.settings, uahRate: 'nbu' },
    rates: { ...s.rates, usdUah, usdtUah: usdUah * s.rates.usdtUsd },
  };
}
