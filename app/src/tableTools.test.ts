/**
 * tableTools.test.ts — exact units, column persistence rules, honest
 * deltas, sparkline insufficient-data rule.
 *   node src/tableTools.test.ts
 */
import {
  computeDelta,
  defaultVisibleColumns,
  formatAmountWei,
  formatDelta,
  isAmountUnit,
  nextSortDirection,
  parsePersistedColumns,
  sanitizeVisibleColumns,
  sparklinePoints,
  toggleVisibleColumn,
  UNLIMITED_WEI,
  type ColumnDef,
} from './tableTools.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    failures.push(`FAIL: ${name}`);
  }
}

/* ---- exact units: nothing rounded, ever ---- */
check('wei exact grouped', formatAmountWei(1_234_567_890_123n, 'wei') === '1,234,567,890,123 wei');
check('wei zero', formatAmountWei(0n, 'wei') === '0 wei');
check('gwei exact fraction', formatAmountWei(1_500_000_000n, 'gwei') === '1.5 gwei');
check('gwei dust exact, not 0', formatAmountWei(1n, 'gwei') === '0.000000001 gwei');
check('gwei whole grouped', formatAmountWei(1_170_000_000_000_000n, 'gwei') === '1,170,000 gwei');
check('PHRS exact', formatAmountWei(1_500_000_000_000_000_000n, 'PHRS') === '1.5 PHRS');
check('PHRS dust exact, not <0.0001', formatAmountWei(1n, 'PHRS') === '0.000000000000000001 PHRS');
check('PHRS grouped whole', formatAmountWei(25_000_000_000_000_000_000n, 'PHRS') === '25 PHRS');
check('negative PHRS sign-safe', formatAmountWei(-1_500_000_000_000_000_000n, 'PHRS') === '-1.5 PHRS');
check('negative gwei sign-safe', formatAmountWei(-2_500_000_000n, 'gwei') === '-2.5 gwei');
check('unlimited sentinel in every unit',
  formatAmountWei(UNLIMITED_WEI, 'PHRS') === 'Unlimited' &&
  formatAmountWei(UNLIMITED_WEI, 'gwei') === 'Unlimited' &&
  formatAmountWei(UNLIMITED_WEI, 'wei') === 'Unlimited');
check('unit guard', isAmountUnit('gwei') && !isAmountUnit('USD') && !isAmountUnit(null));

/* ---- column visibility ---- */
const defs: ColumnDef[] = [
  { id: 'entity', label: 'Entity', locked: true },
  { id: 'value', label: 'Value', locked: true },
  { id: 'status', label: 'Status' },
  { id: 'detail', label: 'Detail', defaultVisible: false },
];
check('defaults: locked + defaultVisible, opt-in hidden',
  JSON.stringify(defaultVisibleColumns(defs)) === JSON.stringify(['entity', 'value', 'status']));
check('sanitize drops unknown ids, forces locked, keeps order',
  JSON.stringify(sanitizeVisibleColumns(defs, ['detail', 'bogus'])) ===
  JSON.stringify(['entity', 'value', 'detail']));
check('sanitize non-array -> defaults',
  JSON.stringify(sanitizeVisibleColumns(defs, 'nope')) ===
  JSON.stringify(defaultVisibleColumns(defs)));
check('sanitize empty -> locked still shown (never columnless)',
  JSON.stringify(sanitizeVisibleColumns(defs, [])) === JSON.stringify(['entity', 'value']));
check('toggle hides and shows',
  JSON.stringify(toggleVisibleColumn(defs, ['entity', 'value', 'status'], 'status')) ===
    JSON.stringify(['entity', 'value']) &&
  JSON.stringify(toggleVisibleColumn(defs, ['entity', 'value'], 'detail')) ===
    JSON.stringify(['entity', 'value', 'detail']));
check('locked column cannot be toggled off',
  JSON.stringify(toggleVisibleColumn(defs, ['entity', 'value'], 'entity')) ===
  JSON.stringify(['entity', 'value']));
check('unknown toggle is a no-op',
  JSON.stringify(toggleVisibleColumn(defs, ['entity'], 'bogus')) === JSON.stringify(['entity']));
check('corrupt persisted JSON -> defaults',
  JSON.stringify(parsePersistedColumns(defs, '{broken')) ===
  JSON.stringify(defaultVisibleColumns(defs)));
check('persisted round-trip',
  JSON.stringify(parsePersistedColumns(defs, '["entity","value","detail"]')) ===
  JSON.stringify(['entity', 'value', 'detail']));

/* ---- honest deltas ---- */
check('no basis -> null -> em dash',
  computeDelta(100n, null) === null && formatDelta(null) === '—');
check('zero basis -> null (undefined %, even 0->0)',
  computeDelta(100n, 0n) === null && computeDelta(0n, 0n) === null);
check('up delta', formatDelta(computeDelta(110n, 100n)) === '▲ 10.0%');
check('down delta', formatDelta(computeDelta(90n, 100n)) === '▼ 10.0%');
check('flat delta is real 0.0%', formatDelta(computeDelta(100n, 100n)) === '0.0%');
check('huge wei delta keeps sign/precision',
  formatDelta(computeDelta(3n * 10n ** 30n, 2n * 10n ** 30n)) === '▲ 50.0%');
check('number delta', formatDelta(computeDelta(1.05, 1)) === '▲ 5.0%');
check('non-finite -> null', computeDelta(Number.NaN, 1) === null && computeDelta(1, Number.POSITIVE_INFINITY) === null);
check('tiny real move is ▲ <0.1%, never ▲ 0.0% (A-Z S2)',
  formatDelta(computeDelta(100_001n, 100_000n)) === '▲ <0.1%' &&
  formatDelta(computeDelta(99_999n, 100_000n)) === '▼ <0.1%');

/* ---- sparkline rule ---- */
check('sparkline <2 points -> null', sparklinePoints([5], 96, 28) === null && sparklinePoints([], 96, 28) === null);
check('sparkline non-finite -> null', sparklinePoints([1, Number.NaN, 3], 96, 28) === null);
const sp = sparklinePoints([1, 3, 2], 96, 28);
check('sparkline points + end dot + range',
  sp !== null && sp.min === 1 && sp.max === 3 && sp.points.split(' ').length === 3 && sp.lastX > 90);
check('sparkline flat real series still draws (range guard)',
  sparklinePoints([2, 2], 96, 28) !== null);
check('sparkline degenerate geometry -> null, no NaN points (A-Z S2)',
  sparklinePoints([1, 2], 0, 28) === null &&
  sparklinePoints([1, 2], 96, Number.NaN) === null &&
  sparklinePoints([1, 2], 96, 28, -1) === null &&
  sparklinePoints([1, 2], 4, 28, 2) === null);

/* ---- sorting ---- */
check('sort direction flips on active, natural on new',
  nextSortDirection(true, 'descending') === 'ascending' &&
  nextSortDirection(true, 'ascending') === 'descending' &&
  nextSortDirection(false, 'ascending') === 'descending');

console.log(`tableTools: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
if (failed > 0) throw new Error(failures.join('\n'));
