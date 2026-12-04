import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchKlines } from '../ecosystem/js/data.js';
const ok = (body) => async () => ({ ok: true, json: async () => body });
test('fetchKlines returns closes oldest first from Strike rows', async () => {
  const rows = [[1, '1', '2', '0', '78404', '1', 2, '1', 1, '0', '0', '0'], [2, '1', '2', '0', '78758', '1', 3, '1', 1, '0', '0', '0']];
  assert.deepEqual(await fetchKlines('BTC-USD', '1h', 25, ok(rows)), [78404, 78758]);
});
test('fetchKlines is empty on a bad body or a failed fetch', async () => {
  assert.deepEqual(await fetchKlines('BTC-USD', '1h', 25, ok({ error: 'x' })), []);
  assert.deepEqual(await fetchKlines('BTC-USD', '1h', 25, async () => { throw new Error('down'); }), []);
  assert.deepEqual(await fetchKlines('BTC-USD', '1h', 25, async () => ({ ok: false, json: async () => [] })), []);
});

// ── Funding windsocks ──
import { fetchFunding } from '../ecosystem/js/data.js';
test('fetchFunding returns the comparison body on ok, null otherwise', async () => {
  const body = { data: [{ symbol: 'BTC-USD', strike: { rate: '0.0001', timestamp: 1 } }] };
  assert.deepEqual(await fetchFunding(async () => ({ ok: true, json: async () => body })), body);
  assert.equal(await fetchFunding(async () => ({ ok: true, json: async () => ({ error: 'x' }) })), null);
  assert.equal(await fetchFunding(async () => ({ ok: false, json: async () => body })), null);
  assert.equal(await fetchFunding(async () => { throw new Error('down'); }), null);
});

// ── APRs as Strike states them (Ben, 4 Dec 2026) ──
import { aprValues, yieldKey } from '../ecosystem/js/data.js';
test("aprValues: SLP's vault APR and each measured collateral yield, two decimals as the app shows them", () => {
  const vaults = { vaults: [{ type: 'user', apr: '147.789' }, { type: 'protocol', apr: '33.3428' }] };
  const credit = { assets: {
    ADA: { yield_apr: '0', yield_apr_method: 'none' },
    enzoBTC: { yield_apr: '0', yield_apr_method: 'lorenzo_published_apr_7d' },
    SCALED_AAVE_V3_ETH_aUSDC: { yield_apr: '0.035525770087871486', yield_apr_method: 'aave_liquidity_rate' },
    sUSDrf: { yield_apr: '0.1176', yield_apr_method: 'realfi_exchange_rate_growth_28d' },
  } };
  const { values, labels } = aprValues(vaults, credit);
  assert.deepEqual(values, { slpApr: '33.34%', [yieldKey('SCALED_AAVE_V3_ETH_aUSDC')]: '3.55%', [yieldKey('sUSDrf')]: '11.76%' });
  assert.equal(labels[yieldKey('sUSDrf')], "Token's own yield, APR");
  assert.ok(!(yieldKey('ADA') in values) && !(yieldKey('enzoBTC') in values), 'no yield figure where the token earns none');
});
test('aprValues: a negative vault APR is shown as Strike states it; missing or broken bodies give nothing', () => {
  assert.deepEqual(aprValues({ vaults: [{ type: 'protocol', apr: '-4.5' }] }, null).values, { slpApr: '-4.50%' });
  for (const [v, c] of [[null, null], [{}, {}], [{ vaults: 'x' }, { assets: null }], [{ vaults: [{ type: 'protocol', apr: '' }] }, { assets: { ADA: null } }], [{ vaults: [{ type: 'protocol' }] }, { assets: { X: { yield_apr: 'n/a', yield_apr_method: 'x' } } }]])
    assert.deepEqual(aprValues(v, c).values, {});
});
test('the SLP, Borrow & Earn and yield-bearing collateral stops show the APR figures', async () => {
  const { STOPS } = await import('../ecosystem/js/stops.js');
  const live = (k) => STOPS.find((s) => s.key === k).live;
  assert.ok(live('slp').includes('slpApr') && live('borrow-earn').includes('slpApr'));
  for (const [k, a] of [['ausdc', 'SCALED_AAVE_V3_ETH_aUSDC'], ['aave-v3', 'SCALED_AAVE_V3_ETH_aUSDC'], ['susdrf', 'sUSDrf'], ['realfi', 'sUSDrf'], ['usdcx-usdm-lp', 'LP_SUNDAE_USDCx_USDM'], ['sundaeswap', 'LP_SUNDAE_USDCx_USDM']]) assert.ok(live(k).includes(yieldKey(a)), k);
  assert.ok(!live('ada').some((x) => x.startsWith('yield:')) && !live('enzobtc').some((x) => x.startsWith('yield:')), 'ADA and enzoBTC earn no yield of their own');
});
test('labelFor names the per-asset families before the first fetch', async () => {
  const { labelFor } = await import('../ecosystem/js/data.js');
  assert.equal(labelFor('yield:sUSDrf'), "Token's own yield, APR");
  assert.equal(labelFor('lines:ADA'), 'Open credit lines');
  assert.equal(labelFor('slpApr'), 'SLP vault APR');
});
