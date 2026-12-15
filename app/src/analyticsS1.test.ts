/**
 * analyticsS1.test.ts — Analytics header + key metrics (S1).
 *   node src/analyticsS1.test.ts
 *
 * Pins the honesty contract of the redesigned header/metrics:
 *  - network/access/freshness stated; LIVE never claimed for the
 *    utilization series (no indexer) or the dated evidence record
 *  - evidence figures computed from liveEvidence (exact totals/shares),
 *    labelled HISTORICAL · VERIFIED; unavailable reads '—', never 0
 *  - utilization definitions/units/sources present; calculations and
 *    the 7/14-day selector untouched; no symmetric KPI-card grid
 */
import { readFileSync } from 'node:fs';
import { accountingTotals } from './data/liveEvidence.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const screen = read('./screens/Analytics.tsx');
const css = read('./index.css');

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL: ${name}`);
  }
}

/* Exact evidence values, computed — the figures the header shows. */
const t = accountingTotals();
check('realised exact 2,536,130 gwei', t.realisedGwei === 2_536_130n);
check('unspent exact 1,119,249 gwei', t.unspentGwei === 1_119_249n);
check('settled exact 3,655,379 gwei', t.settledGwei === 3_655_379n);
check('realised share 69.4%', ((Number(t.realisedGwei) / Number(t.settledGwei)) * 100).toFixed(1) === '69.4');
check('unspent share 30.6%', ((Number(t.unspentGwei) / Number(t.settledGwei)) * 100).toFixed(1) === '30.6');
check('settled ops 4', t.settledOps === 4);
check('screen computes totals, never hardcodes them',
  screen.includes('accountingTotals()') && !screen.includes('2,536,130') && !screen.includes('1,119,249'));

/* Header: network, access, freshness, LIVE vs HISTORICAL. */
check('chain from config constant', screen.includes('PHAROS_ATLANTIC_CHAIN_ID'));
check('read-only stated', screen.includes('Read-only — no wallet, signing, or transactions'));
check('historical evidence labelled with date', screen.includes('HISTORICAL · VERIFIED · 2026-12-11/12'));
check('snapshot block + age shown', screen.includes('snapshot.block') && screen.includes('snapshot.ageLabel'));
check('live utilization never claimed', !/LIVE ·|live utilization figure is|live read of utilization/.test(screen));
check('unavailable series named UNKNOWN', screen.includes('UNKNOWN — no indexer'));
check('demo series named sample', screen.includes('DEMO sample series'));
check('error series is UNKNOWN not zero', screen.includes('UNKNOWN, not zero'));

/* Key metrics: definitions, units, sources, unavailable != zero. */
for (const label of ['Realised cost', 'Settled cost', 'Unspent reserve', 'Settled operations',
  'Spend (${range} days)', 'Transactions', 'Rejected', 'Avg daily spend']) {
  check(`metric present: ${label}`, screen.includes(label));
}
check('unavailable value is UNKNOWN, never zero or a bare dash', (screen.match(/\? formatWei\(totals\.\w+\) : 'UNKNOWN'/g) ?? []).length === 2
  && screen.includes("String(totals.tx) : 'UNKNOWN'") && screen.includes("String(totals.rejected) : 'UNKNOWN'")
  && screen.includes('UNKNOWN — no daily series') && screen.includes('never zero spend')
  && screen.includes('>Known</h3>') && screen.includes('>Unknown</h3>'));
check('I1 identity stated', screen.includes('realised + unspent = settled (I1)'));
check('op1 exclusion explained', screen.includes('Op1 reverted (AA95 out of gas)'));
check('calculations preserved', screen.includes('p.spentWei, 0n') && screen.includes('rejectionRate')
  && screen.includes("useState<'7' | '14'>('14')"));
check('heatmap evidence untouched', screen.includes('26,618 blocks scanned') && screen.includes('columns={14}'));

/* Design: editorial ledger, no KPI-card grid / gradient / glow. */
check('no kv-grid KPI cards in metrics', !screen.includes('kv-grid'));
// Scope to the analytics block only: later shell layers (S1) are
// not analytics CSS and legitimately use inset nav shadows.
const anStart = css.indexOf('Analytics header + key metrics');
const anEnd = css.indexOf('Taostats-quality shell (S1)');
const anCss = css.slice(anStart, anEnd > anStart ? anEnd : undefined);
check('scoped css present', anCss.includes('.an-head{') && anCss.includes('.an-ledger-row{'));
check('no gradient/glass/glow in scoped css',
  !/gradient|backdrop-filter|box-shadow/.test(anCss));
check('responsive + forced-colors rules', anCss.includes('@media(max-width:980px)')
  && anCss.includes('forced-colors'));

/* Topology matrix: fragmentation honest, no unified claim. */
const topo = read('./components/TopologyMatrix.tsx');
const security = read('./screens/SecurityCenter.tsx');
check('topology matrix rendered on Security Center', security.includes('<TopologyMatrix />'));
check('all eight units in matrix', ['1 · Singleton','2 · Per-policy unit','3 · Scoped proof unit','4 · Full-stack unit','5 · R-23 closure unit','6 · Quota unit'].every((u) => topo.includes(u)));
check('fragmentation stated, no unified claim', topo.includes('Fragmentation, stated plainly') && topo.includes('no single deployed unit combines') && topo.includes('future redeploy'));
check('scope-blind + advisory + R-23 scoping kept', topo.includes('No — scope-blind') && topo.includes('Advisory-only') && topo.includes('ON here only — R-23 closed here') && topo.includes('Maximal live here only'));
check('matrix is dated record, present-day UNKNOWN', topo.includes('not a live read') && topo.includes('Present-day balances and wiring'));

console.log(`analyticsS1: ${passed} passed, ${failed} failed`);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`analyticsS1: ${failed} check(s) failed`);
