import { useEffect, useMemo, useState } from 'preact/hooks';
import { state } from './store';
import { convert, counts, exposure, fmt, fmtQty, netWorth, positionValue, ratesOf, walletTotal } from './calc';
import type { Display, Rates } from './types';
import { assetValue, projectAsset, projectRate, scenarioAssets } from './predict-core';

const num = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
const trim = (n: number) => Number(n.toPrecision(8));
const pct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`;
const preset = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100)}%`;
const price = (n: number, unit: 'USD' | 'UAH') =>
  `${unit === 'USD' ? '$' : '₴'}${n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : unit === 'UAH' ? 4 : 2 })}`;

/** The two display currencies the app is not currently showing, so a result reads the same way from any of them. */
function otherCurrencies(value: number, d: Display, r: Rates): string {
  return (['UAH', 'USD', 'USDT'] as Display[])
    .filter((x) => x !== d)
    .map((x) => `${value < 0 ? '−' : ''}${fmt(Math.abs(convert(value, d, x, r)), x)}`)
    .join(' · ');
}

const PRESETS = [-0.5, -0.2, -0.1, 0.1, 0.2, 0.5, 1];

export function PredictView() {
  const [mode, setMode] = useState<'asset' | 'wallet' | 'rate'>('asset');
  return (
    <>
      <div class="card">
        <h2 style="margin:0">Try a scenario</h2>
        <p class="muted small" style="margin:6px 0 10px">
          Try a price or an exchange rate and see how it moves your net worth. The scenario only changes the numbers on
          this screen — nothing is saved.
        </p>
        <div class="seg" style="display:flex">
          <button style="flex:1" class={mode === 'asset' ? 'on' : ''} onClick={() => setMode('asset')}>Asset</button>
          <button style="flex:1" class={mode === 'wallet' ? 'on' : ''} onClick={() => setMode('wallet')}>Wallet</button>
          <button style="flex:1" class={mode === 'rate' ? 'on' : ''} onClick={() => setMode('rate')}>Rate</button>
        </div>
      </div>
      {mode === 'asset' ? <AssetScenario /> : mode === 'wallet' ? <WalletScenario /> : <RateScenario />}
      <p class="muted small" style="text-align:center;margin:4px 0 0">A scenario is a guess, not a forecast.</p>
    </>
  );
}

/** One coin, stock, fund or bond priced at a target. The same asset held in several wallets moves together. */
function AssetScenario() {
  const s = state.value;
  const d = s.settings.display;
  const r = ratesOf(s);
  const assets = useMemo(() => scenarioAssets(s), [s]);
  const [key, setKey] = useState(assets[0]?.key ?? '');
  const [target, setTarget] = useState('');
  const picked = assets.find((a) => a.key === key) ?? assets[0];
  const pickedKey = picked?.key;

  // Start each new pick at its current price, so the screen opens on "no change" and the user moves it from there.
  useEffect(() => {
    if (picked) setTarget(String(trim(picked.price)));
  }, [pickedKey]);

  if (!picked)
    return (
      <div class="card">
        <p class="muted small" style="margin:0">
          Nothing has a live price yet. Add a coin, stock, Inzhur fund or ОВДП in Wallets, then come back.
        </p>
      </div>
    );

  const typed = num(target);
  const at = typed != null && Number.isFinite(typed) && typed > 0 ? typed : picked.price;
  const change = picked.price > 0 ? at / picked.price - 1 : 0;
  const projected = projectAsset(s, picked.key, at);
  const nowTotal = netWorth(s, d), nextTotal = netWorth(projected, d);
  const delta = nextTotal - nowTotal;
  const nowValue = assetValue(s, picked.key, d), nextValue = assetValue(projected, picked.key, d);
  const shareNow = nowTotal > 0 ? nowValue / nowTotal : 0;
  const shareNext = nextTotal > 0 ? nextValue / nextTotal : 0;
  const qtyUnit = picked.kind === 'bond' ? 'bonds' : picked.kind === 'manual' ? 'certificates' : 'units';

  return (
    <>
      <div class="card">
        <label>Asset</label>
        <select value={picked.key} onChange={(e) => setKey(e.currentTarget.value)}>
          {assets.map((a) => <option value={a.key}>{a.label} — {price(a.price, a.unit)}</option>)}
        </select>
        <div class="muted small" style="margin-top:8px">
          {picked.wallets.join(' · ') || 'No wallet'} · {fmtQty(picked.quantity)} {qtyUnit}
          {picked.name && picked.name !== picked.label ? ` · ${picked.name}` : ''}
        </div>
        <label>Target price ({picked.unit})</label>
        <input
          inputMode="decimal"
          value={target}
          placeholder={String(trim(picked.price))}
          onInput={(e) => setTarget(e.currentTarget.value)}
        />
        <div class="chips">
          {PRESETS.map((x) => (
            <button class="chip" onClick={() => setTarget(String(trim(picked.price * (1 + x))))}>{preset(x)}</button>
          ))}
        </div>
        <p class="muted small" style="margin:8px 0 0">
          Now {price(picked.price, picked.unit)} · target {price(at, picked.unit)} ({pct(change)})
        </p>
      </div>

      <div class="card">
        <div class="item" style="cursor:default">
          <div class="l"><div>{picked.label}</div><div class="muted small">{picked.wallets.join(' · ')}</div></div>
          <div class="r num"><b>{fmt(nextValue, d)}</b><div class="small muted">was {fmt(nowValue, d)}</div></div>
        </div>
        <div class="item" style="cursor:default">
          <div class="l"><div>Net worth</div><div class="muted small">share {(shareNow * 100).toFixed(1)}% → {(shareNext * 100).toFixed(1)}%</div></div>
          <div class="r num"><b>{fmt(nextTotal, d)}</b><div class="small muted">was {fmt(nowTotal, d)}</div></div>
        </div>
        <div class="row" style="margin-top:12px;gap:10px;flex-wrap:wrap">
          <span class={`delta ${delta >= 0 ? 'up' : 'down'}`}>
            {delta >= 0 ? '▲ +' : '▼ −'}{fmt(Math.abs(delta), d)}
          </span>
          <span class="small muted num">{pct(nowTotal > 0 ? delta / nowTotal : 0)} of net worth</span>
        </div>
        <div class="muted small num" style="margin-top:6px">{otherCurrencies(delta, d, r)}</div>
      </div>
    </>
  );
}

/** A whole wallet scaled by a percentage: rough, but useful for "what if all my crypto halves". */
function WalletScenario() {
  const s = state.value;
  const d = s.settings.display;
  const r = ratesOf(s);
  const wallets = useMemo(
    () => s.wallets.map((w) => ({ w, usd: walletTotal(w.id, s, 'USD') })).filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd),
    [s],
  );
  const [id, setId] = useState(wallets[0]?.w.id ?? '');
  const [pctIn, setPctIn] = useState('');
  const wallet = wallets.find((x) => x.w.id === id)?.w ?? wallets[0]?.w;

  if (!wallet)
    return (
      <div class="card">
        <p class="muted small" style="margin:0">No wallet with a priced balance yet.</p>
      </div>
    );

  const typed = num(pctIn);
  const factor = typed != null && Number.isFinite(typed) ? 1 + typed / 100 : 1;
  const total = walletTotal(wallet.id, s, d);
  const nowTotal = netWorth(s, d);
  const nextTotal = nowTotal - total + total * factor;
  const delta = nextTotal - nowTotal;
  const positions = s.positions
    .filter((p) => p.walletId === wallet.id && counts(p))
    .map((p) => ({ p, value: positionValue(p, s, d) ?? 0 }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  return (
    <>
      <div class="card">
        <label>Wallet</label>
        <select value={wallet.id} onChange={(e) => setId(e.currentTarget.value)}>
          {wallets.map(({ w }) => <option value={w.id}>{w.name}</option>)}
        </select>
        <label>Change in this wallet, %</label>
        <input inputMode="decimal" value={pctIn} placeholder="e.g. -20" onInput={(e) => setPctIn(e.currentTarget.value)} />
        <div class="chips">
          {[-50, -25, -10, 10, 25, 50, 100].map((x) => (
            <button class="chip" onClick={() => setPctIn(String(x))}>{x > 0 ? `+${x}%` : `−${Math.abs(x)}%`}</button>
          ))}
        </div>
      </div>

      <div class="card">
        <div class="item" style="cursor:default">
          <div class="l"><div>{wallet.name}</div><div class="muted small">{positions.length} positions</div></div>
          <div class="r num"><b>{fmt(total * factor, d)}</b><div class="small muted">was {fmt(total, d)}</div></div>
        </div>
        <div class="item" style="cursor:default">
          <div class="l"><div>Net worth</div><div class="muted small">if the whole wallet moves {preset(factor - 1)}</div></div>
          <div class="r num"><b>{fmt(nextTotal, d)}</b><div class="small muted">was {fmt(nowTotal, d)}</div></div>
        </div>
        <div class="row" style="margin-top:12px;gap:10px;flex-wrap:wrap">
          <span class={`delta ${delta >= 0 ? 'up' : 'down'}`}>
            {delta >= 0 ? '▲ +' : '▼ −'}{fmt(Math.abs(delta), d)}
          </span>
          <span class="small muted num">{pct(nowTotal > 0 ? delta / nowTotal : 0)} of net worth</span>
        </div>
        <div class="muted small num" style="margin-top:6px">{otherCurrencies(delta, d, r)}</div>
        {positions.map(({ p, value }) => (
          <div class="item" style="cursor:default">
            <div class="l">
              <div>{p.symbol ?? p.name}</div>
              {p.type === 'bond' ? <div class="muted small">{p.bond?.isin}</div> : p.name.toLowerCase() !== (p.symbol ?? p.name).toLowerCase() ? <div class="muted small">{p.name}</div> : null}
            </div>
            <div class="r num">{fmt(value * factor, d)}<div class="small muted">was {fmt(value, d)}</div></div>
          </div>
        ))}
      </div>
    </>
  );
}

/** What a weaker or stronger hryvnia does to the hryvnia value of the portfolio. Dollar values do not move. */
function RateScenario() {
  const s = state.value;
  const d = s.settings.display;
  const r = ratesOf(s);
  const [rateIn, setRateIn] = useState(String(Number(r.usdUah.toFixed(4))));
  const typed = num(rateIn);
  const at = typed != null && Number.isFinite(typed) && typed > 0 ? typed : r.usdUah;
  const projected = projectRate(s, at);
  const nowUah = netWorth(s, 'UAH'), nextUah = netWorth(projected, 'UAH');
  const nowUsd = netWorth(s, 'USD'), nextUsd = netWorth(projected, 'USD');
  const delta = nextUah - nowUah;
  const exp = exposure(s, 'UAH');
  const usdShare = nowUah > 0 ? exp.usd / nowUah : 0;

  return (
    <>
      <div class="card">
        <label>USD → UAH</label>
        <input inputMode="decimal" value={rateIn} placeholder="e.g. 50" onInput={(e) => setRateIn(e.currentTarget.value)} />
        <div class="chips">
          {[-0.2, -0.1, -0.05, 0.05, 0.1, 0.2].map((x) => (
            <button class="chip" onClick={() => setRateIn(String(Number((r.usdUah * (1 + x)).toFixed(2))))}>{preset(x)}</button>
          ))}
        </div>
        <p class="muted small" style="margin:8px 0 0">
          Now ₴{r.usdUah.toFixed(2)} per $1 · {(usdShare * 100).toFixed(1)}% of your wealth is dollar-linked, so it moves with this rate.
        </p>
      </div>

      <div class="card">
        <div class="item" style="cursor:default">
          <div class="l"><div>Net worth in hryvnia</div><div class="muted small">at ₴{at.toFixed(2)} per $1</div></div>
          <div class="r num"><b>{fmt(nextUah, 'UAH')}</b><div class="small muted">was {fmt(nowUah, 'UAH')}</div></div>
        </div>
        <div class="row" style="margin-top:12px;gap:10px;flex-wrap:wrap">
          <span class={`delta ${delta >= 0 ? 'up' : 'down'}`}>
            {delta >= 0 ? '▲ +' : '▼ −'}{fmt(Math.abs(delta), 'UAH')}
          </span>
          <span class="small muted num">{pct(nowUah > 0 ? delta / nowUah : 0)}</span>
        </div>
        <div class="item" style="cursor:default;margin-top:6px">
          <div class="l"><div>Net worth in dollars</div><div class="muted small">measured at the same prices</div></div>
          <div class="r num">{fmt(nextUsd, 'USD')}<div class="small muted">was {fmt(nowUsd, 'USD')}</div></div>
        </div>
        <div class="muted small num" style="margin-top:2px">
          {nextUsd - nowUsd >= 0 ? '+' : '−'}{fmt(Math.abs(nextUsd - nowUsd), 'USD')} in dollars
        </div>
        <p class="muted small" style="margin:8px 0 0">
          Dollar-linked holdings keep their dollar value — a stronger hryvnia only lowers what they are worth in
          hryvnia. Your hryvnia cash moves the other way when measured in dollars.
        </p>
      </div>
    </>
  );
}
