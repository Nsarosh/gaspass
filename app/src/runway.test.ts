/** runway.test.ts — node src/runway.test.ts */
import { computeRunway, recordedBurnSamplesWei, recordedDeposits } from './runway.ts';
let passed = 0, failed = 0;
const check = (n: string, c: boolean) => { if (c) passed++; else { failed++; console.log('FAIL', n); } };
check('unknown when deposit unread', computeRunway(null, [10n]).status === 'unknown');
check('unknown when no burn sample', computeRunway(100n, []).opsRemaining === null);
check('unknown on zero/negative samples only', computeRunway(100n, [0n]).status === 'unknown');
check('floor division at mean burn', computeRunway(100n, [30n, 30n]).opsRemaining === 3n);
check('mean is exact bigint floor', computeRunway(100n, [10n, 21n]).meanBurnWei === 15n);
check('zero deposit = 0 ops, known', computeRunway(0n, [10n]).opsRemaining === 0n);
check('basis labels estimate/UNKNOWN honestly',
  /Estimate only/.test(computeRunway(100n, [10n]).basis) && /UNKNOWN/.test(computeRunway(null, []).basis));
const samples = recordedBurnSamplesWei();
check('4 settled burn samples (op2-op5)', samples.length === 4);
check('samples are realised costs in wei', samples.includes(680_425_000_000_000n));
const deps = recordedDeposits();
check('3 topologies with recorded deposits', deps.length === 3);
check('full-stack recorded deposit 99,319,575,000,000,000 wei',
  deps.some((d) => d.topology === 'full-stack' && d.depositWei === 99_319_575_000_000_000n));
check('recorded runway computable + positive',
  deps.every((d) => (computeRunway(d.depositWei, samples).opsRemaining ?? 0n) > 0n));
console.log(`runway: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(failed + " runway test(s) failed");
