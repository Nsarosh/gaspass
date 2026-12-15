/** playground.test.ts — node src/playground.test.ts
 *  Pins the Developer Playground simulation to the real SDK handler
 *  semantics (sdk/src/paymasterRpc.ts) and to exact BigInt money math.
 *  Simulation honesty is part of the contract: outputs must never
 *  claim live state. */
import {
  PG_CHAIN_ID,
  PG_ENTRYPOINT,
  PG_ERROR_CATALOGUE,
  PG_FORECAST_PRESETS,
  PG_PRESETS,
  parseCapField,
  buildCapabilitySnippet,
  buildCurlSnippet,
  buildFetchSnippet,
  buildHandlerSnippet,
  buildRpcRequest,
  chainIdToHex,
  encodePaymasterDataSim,
  explainRpcError,
  forecastSim,
  formatPhrs,
  optimizerSim,
  parsePhrsToWei,
  parsePlaygroundNumbers,
  shellQuote,
  simulatePaymasterRpc,
  type PgRequestInput,
  type PgServiceConfig,
} from './playground.ts';
import { policyDraftChanges, stageTrustTarget, validatePolicyDraft } from './controls.ts';
import { copyText } from './clipboard.ts';
import { readFileSync } from 'node:fs';

let passed = 0, failed = 0;
const check = (n: string, c: boolean) => { if (c) passed++; else { failed++; console.log('FAIL', n); } };

const POLICY = '0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e';
const PAYMASTER = '0x0430bd041cFdc7b151b306644afcc7a9af0af5Fc';
const SENDER = '0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa';
const NOW = 1_800_000_000n;
const baseReq: PgRequestInput = {
  method: 'pm_getPaymasterStubData', sender: SENDER, entryPoint: PG_ENTRYPOINT,
  chainIdHex: chainIdToHex(PG_CHAIN_ID), nonceHex: '0x0', callDataHex: '0x',
};
const baseCfg: PgServiceConfig = {
  paymasterAddress: PAYMASTER, policyId: POLICY, validityWindowSeconds: 900,
  authorize: true, sponsorName: 'GasPass',
};
const sim = (r: PgRequestInput, c: PgServiceConfig = baseCfg) =>
  simulatePaymasterRpc(buildRpcRequest(r), c, NOW);

/* --- constants mirror the SDK --- */
check('chain id 688689 = 0xa8231', PG_CHAIN_ID === 688689 && chainIdToHex(PG_CHAIN_ID) === '0xa8231');
check('entrypoint is canonical v0.7', PG_ENTRYPOINT === '0x0000000071727De22E5E9d8BAf0edAc6f37da032');

/* --- happy paths --- */
const stub = sim(baseReq);
check('stub succeeds', 'result' in stub);
if ('result' in stub) {
  check('stub isFinal true (no signature in paymasterData)', stub.result.isFinal === true);
  check('paymaster echoed', stub.result.paymaster === PAYMASTER);
  check('verification gas floor 300k hex', stub.result.paymasterVerificationGasLimit === '0x493e0');
  check('postOp gas floor 650k hex', stub.result.paymasterPostOpGasLimit === '0x9eb10');
  const data = stub.result.paymasterData as string;
  check('paymasterData is 64 bytes', data.length === 2 + 128);
  check('paymasterData = policyId ++ validUntil',
    data === POLICY + (NOW + 900n).toString(16).padStart(64, '0'));
  check('sponsor name passed through', (stub.result.sponsor as { name: string }).name === 'GasPass');
}
const fin = sim({ ...baseReq, method: 'pm_getPaymasterData' });
check('final succeeds without isFinal', 'result' in fin && !('isFinal' in fin.result));
check('stub and final paymasterData byte-identical',
  'result' in stub && 'result' in fin && stub.result.paymasterData === fin.result.paymasterData);
check('matching context.policyId accepted', 'result' in sim({ ...baseReq, contextPolicyId: POLICY }));
check('context.policyId case-insensitive', 'result' in sim({ ...baseReq, contextPolicyId: POLICY.toUpperCase().replace('0X', '0x') }));

/* --- error branches, same codes as the SDK handler --- */
const errCode = (r: unknown, c: PgServiceConfig = baseCfg) => {
  const res = simulatePaymasterRpc(r, c, NOW);
  return 'error' in res ? res.error.code : 0;
};
check('non-object request -> -32600', errCode('nope') === -32600);
check('missing jsonrpc -> -32600', errCode({ method: 'pm_getPaymasterStubData', params: [] }) === -32600);
check('unknown method -> -32601',
  errCode({ ...buildRpcRequest(baseReq), method: 'pm_sponsorUserOperation' }) === -32601);
check('wrong chain -> -32602', errCode(buildRpcRequest({ ...baseReq, chainIdHex: '0x1' })) === -32602);
check('decimal chainId -> -32602',
  errCode({ jsonrpc: '2.0', id: 1, method: 'pm_getPaymasterStubData', params: [{ sender: SENDER }, PG_ENTRYPOINT, 688689] }) === -32602);
check('v0.6 entrypoint -> -32602',
  errCode(buildRpcRequest({ ...baseReq, entryPoint: '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789' })) === -32602);
check('policy mismatch -> -32602',
  errCode(buildRpcRequest({ ...baseReq, contextPolicyId: '0x' + 'ab'.repeat(32) })) === -32602);
check('zero sender -> -32602',
  errCode(buildRpcRequest({ ...baseReq, sender: '0x0000000000000000000000000000000000000000' })) === -32602);
check('malformed sender -> -32602', errCode(buildRpcRequest({ ...baseReq, sender: '0x123' })) === -32602);
check('odd-length callData -> -32602', errCode(buildRpcRequest({ ...baseReq, callDataHex: '0xabc' })) === -32602);
check('authorize false -> -32000', errCode(buildRpcRequest(baseReq), { ...baseCfg, authorize: false }) === -32000);
check('validity below SDK bound -> -32603 (config error)',
  errCode(buildRpcRequest(baseReq), { ...baseCfg, validityWindowSeconds: 30 }) === -32603);
check('validity above SDK bound -> -32603',
  errCode(buildRpcRequest(baseReq), { ...baseCfg, validityWindowSeconds: 7200 }) === -32603);
check('bad pinned policy -> -32603', errCode(buildRpcRequest(baseReq), { ...baseCfg, policyId: '0x12' }) === -32603);
check('params too short -> -32602',
  errCode({ jsonrpc: '2.0', id: 1, method: 'pm_getPaymasterStubData', params: [{ sender: SENDER }] }) === -32602);
check('id echoed on error', (() => {
  const res = simulatePaymasterRpc({ jsonrpc: '2.0', id: 'abc', method: 'x', params: [] }, baseCfg, NOW);
  return res.id === 'abc';
})());

/* --- encodePaymasterDataSim --- */
check('encode rejects bad policy', encodePaymasterDataSim('0x12', 1n) === null);
check('encode rejects validUntil > uint48', encodePaymasterDataSim(POLICY, 1n << 48n) === null);
check('encode zero validUntil pads', encodePaymasterDataSim(POLICY, 0n) === POLICY + '0'.repeat(64));

/* --- explanations cover every branch with a fix --- */
for (const [code, msg] of [
  [-32600, ''], [-32601, ''], [-32000, ''], [-32603, ''],
  [-32602, 'Unsupported chainId'], [-32602, 'Unsupported EntryPoint'],
  [-32602, 'context.policyId does not match'], [-32602, 'sender'],
  [-32602, 'params must be'],
] as const) {
  const e = explainRpcError(code, msg);
  check(`explanation ${code} ${msg.slice(0, 18)}`, e.title.length > 0 && e.meaning.length > 20 && e.fix.length > 10);
}
check('catalogue has 9 entries, all explained',
  PG_ERROR_CATALOGUE.length === 9 && PG_ERROR_CATALOGUE.every((e) => e.fix.length > 10));

/* --- presets: each produces its advertised outcome --- */
check('12 presets (8 Round 4 + 4 Round 7)', PG_PRESETS.length === 12);
for (const p of PG_PRESETS) {
  const applied = p.apply(baseReq, baseCfg);
  const request = applied.rawMethod
    ? { ...buildRpcRequest(applied.request), method: applied.rawMethod }
    : buildRpcRequest(applied.request);
  const res = simulatePaymasterRpc(request, applied.config, NOW);
  const expectOk = p.id.startsWith('valid-') || p.id === 'matching-context';
  check(`preset ${p.id} ${expectOk ? 'succeeds' : 'errors'}`, expectOk === ('result' in res));
}

/* --- snippets carry the typed values, invent no endpoint --- */
const reqObj = buildRpcRequest(baseReq);
check('curl snippet has url + method',
  buildCurlSnippet('https://x.example/pm', reqObj).includes('https://x.example/pm') &&
  buildCurlSnippet('https://x.example/pm', reqObj).includes('pm_getPaymasterStubData'));
check('fetch snippet handles error + isFinal',
  buildFetchSnippet('https://x.example/pm', reqObj).includes('isFinal'));
check('capability snippet uses real SDK export',
  buildCapabilitySnippet('https://x.example/pm', POLICY).includes('buildPaymasterServiceCapability') &&
  buildCapabilitySnippet('https://x.example/pm', POLICY).includes(POLICY));
check('handler snippet uses real SDK export + typed config',
  buildHandlerSnippet(PAYMASTER, POLICY, 900).includes('createPaymasterRpcHandler') &&
  buildHandlerSnippet(PAYMASTER, POLICY, 900).includes(PAYMASTER));

/* --- PHRS parse/format exactness --- */
check('parse 2 PHRS', parsePhrsToWei('2') === 2n * 10n ** 18n);
check('parse 0.0011 exact', parsePhrsToWei('0.0011') === 11n * 10n ** 14n);
check('parse rejects >18dp (no silent rounding)', parsePhrsToWei('0.0000000000000000001') === null);
check('parse rejects negative / exponent / junk',
  parsePhrsToWei('-1') === null && parsePhrsToWei('1e3') === null && parsePhrsToWei('') === null);
check('format trims zeros', formatPhrs(15n * 10n ** 17n) === '1.5');
check('format half-up', formatPhrs(123456n * 10n ** 13n, 4) === '1.2346');
check('format zero', formatPhrs(0n) === '0');

/* --- forecast --- */
const E = 10n ** 18n;
const f1 = forecastSim({ depositWei: 2n * E, opsPerDay: 100, meanCostPerOpWei: E / 1000n, growthBpsPerDay: 0, horizonDays: 30 });
check('daily burn exact', f1.dailyBurnWei === E / 10n);
check('horizon spend exact (flat)', f1.horizonSpendWei === 3n * E);
check('exhaustion day 21 (2 PHRS / 0.1 per day, exceed on 21)', f1.exhaustionDay === 21);
check('status critical when exhaustion inside horizon', f1.status === 'critical');
check('ops supported floor', f1.opsSupported === 2000n);
check('alert 50% day 10, 100% day 20',
  f1.alerts.find((a) => a.pct === 50)?.day === 10 && f1.alerts.find((a) => a.pct === 100)?.day === 20);
check('series covers horizon + day 0', f1.series.length === 31 && f1.series[0].cumulativeWei === 0n);
check('assumptions label simulation', f1.assumptions.some((a) => /Simulation/.test(a)));

const f2 = forecastSim({ depositWei: 100n * E, opsPerDay: 10, meanCostPerOpWei: E / 1000n, growthBpsPerDay: 0, horizonDays: 30 });
check('healthy + fast-forward exhaustion exact', f2.status === 'healthy' && f2.exhaustionDay === 10001);
const f3 = forecastSim({ depositWei: 0n, opsPerDay: 10, meanCostPerOpWei: E / 1000n, growthBpsPerDay: 0, horizonDays: 30 });
check('zero deposit exhausted day 0', f3.status === 'exhausted' && f3.exhaustionDay === 0);
const f4 = forecastSim({ depositWei: E, opsPerDay: 0, meanCostPerOpWei: E / 1000n, growthBpsPerDay: 0, horizonDays: 30 });
check('zero ops = no-burn, no fake runway', f4.status === 'no-burn' && f4.exhaustionDay === null && f4.opsSupported === null);
const f5 = forecastSim({ depositWei: 2n * E, opsPerDay: 100, meanCostPerOpWei: E / 1000n, growthBpsPerDay: 500, horizonDays: 30 });
check('growth exhausts sooner than flat', (f5.exhaustionDay ?? 999) < 21);
const f6 = forecastSim({ depositWei: E, opsPerDay: 1, meanCostPerOpWei: 1n, growthBpsPerDay: 0, horizonDays: 365 });
check('tiny burn survives, alerts null-or-far', f6.status === 'healthy' && (f6.exhaustionDay ?? 0) > 365);

/* --- optimizer: tighten-only, warnings honest --- */
const opt = optimizerSim({
  meanCostPerOpWei: E / 1000n, opsPerDay: 100, users: 40, horizonDays: 30,
  spentWei: E / 4n,
  current: { maxSpendPerTxWei: null, dailySpendLimitWei: E / 2n, perUserCapWei: null, sponsorBudgetWei: 2n * E },
});
const row = (field: string) => opt.rows.find((r) => r.field === field)!;
check('per-tx ideal 2x mean (0.002) ceiled to 0.01', row('maxSpendPerTx').recommendedWei === 10n ** 16n);
check('unlimited -> set-cap', row('maxSpendPerTx').action === 'set-cap');
check('daily ideal 1.25x burn = 0.13 (ceil 0.01)', row('dailySpendLimit').recommendedWei === 13n * 10n ** 16n);
check('daily tightens from 0.5', row('dailySpendLimit').action === 'tighten');
check('budget never loosens (ideal > current -> keep)',
  row('sponsorBudget').action === 'keep-current' && row('sponsorBudget').recommendedWei === 2n * E);
check('unlimited warnings present', opt.warnings.some((w) => /UNLIMITED/.test(w)));
check('budget-shortfall warning present', opt.warnings.some((w) => /exhausts before the horizon/.test(w)));
check('horizon spend exact', opt.horizonSpendWei === 3n * E);

const opt2 = optimizerSim({
  meanCostPerOpWei: E / 100n, opsPerDay: 100, users: 10, horizonDays: 30, spentWei: 0n,
  current: { maxSpendPerTxWei: E / 1000n, dailySpendLimitWei: E / 10n, perUserCapWei: E, sponsorBudgetWei: 100n * E },
});
check('per-tx below mean cost warns', opt2.warnings.some((w) => /below the mean cost/.test(w)));
check('daily below burn warns', opt2.warnings.some((w) => /throttle/.test(w)));
check('no row ever loosens',
  [...opt.rows, ...opt2.rows].every((r) => r.currentWei === null || r.recommendedWei <= r.currentWei));
const opt3 = optimizerSim({
  meanCostPerOpWei: 0n, opsPerDay: 0, users: 1, horizonDays: 30, spentWei: 0n,
  current: { maxSpendPerTxWei: null, dailySpendLimitWei: null, perUserCapWei: null, sponsorBudgetWei: null },
});
check('zero run-rate warns instead of confident caps', opt3.warnings.some((w) => /zero/.test(w)));


/* --- Round 7 S3: new RPC presets behave as labelled --- */
const presetById = (id: string) => PG_PRESETS.find((p) => p.id === id)!;
const runPreset = (id: string) => {
  const a = presetById(id).apply(baseReq, baseCfg);
  const req = buildRpcRequest(a.request);
  return simulatePaymasterRpc(a.rawMethod ? { ...req, method: a.rawMethod } : req, a.config, NOW);
};
check('R7 matching-context preset succeeds', 'result' in runPreset('matching-context'));
check('R7 decimal-chain preset = -32602 chainId', (() => { const r = runPreset('decimal-chain'); return 'error' in r && r.error.code === -32602 && /chainId/.test(r.error.message); })());
check('R7 malformed-calldata preset = -32602 callData', (() => { const r = runPreset('malformed-calldata'); return 'error' in r && r.error.code === -32602 && /callData/.test(r.error.message); })());
check('R7 malformed-nonce preset = -32602 nonce', (() => { const r = runPreset('malformed-nonce'); return 'error' in r && r.error.code === -32602 && /nonce/.test(r.error.message); })());
check('R7 every preset id unique', new Set(PG_PRESETS.map((p) => p.id)).size === PG_PRESETS.length);

/* --- Round 7 S3: forecast presets demonstrate their label --- */
for (const p of PG_FORECAST_PRESETS) {
  const f = p.fields;
  const r = forecastSim({
    depositWei: parsePhrsToWei(f.deposit)!,
    opsPerDay: Number(f.opsPerDay),
    meanCostPerOpWei: parsePhrsToWei(f.costPerOp)!,
    growthBpsPerDay: Math.round(Number(f.growthPct) * 100),
    horizonDays: Number(f.horizon),
  });
  check(`R7 forecast preset ${p.id} status=${p.expectedStatus}`, r.status === p.expectedStatus);
}
check('R7 forecast preset ids unique', new Set(PG_FORECAST_PRESETS.map((p) => p.id)).size === PG_FORECAST_PRESETS.length);

/* --- Round 7 S3: cap parsing never collapses invalid to unlimited --- */
check('R7 blank cap = unlimited', parseCapField('  ').kind === 'unlimited');
check('R7 valid cap = capped wei', (() => { const c = parseCapField('0.5'); return c.kind === 'capped' && c.wei === 500_000_000_000_000_000n; })());
check('R7 typo cap = invalid, NOT unlimited', parseCapField('0.5 PHRS').kind === 'invalid' && parseCapField('-1').kind === 'invalid' && parseCapField('1e3').kind === 'invalid');

/* --- bughunt 2026-12-12: decimal/format guards --- */
check('formatPhrs dp>18 clamps instead of RangeError', (() => { try { return formatPhrs(10n ** 18n, 19) === '1'; } catch { return false; } })());
check('optimizerSim never recommends negative caps', optimizerSim({
  meanCostPerOpWei: -5n, opsPerDay: 10, users: 2, horizonDays: 30, spentWei: -1n,
  current: { maxSpendPerTxWei: null, dailySpendLimitWei: null, perUserCapWei: null, sponsorBudgetWei: null },
}).rows.every((r) => r.recommendedWei >= 0n));
check('forecastSim negative mean cost is no-burn, not negative burn', forecastSim({
  depositWei: 10n ** 18n, opsPerDay: 10, meanCostPerOpWei: -5n, growthBpsPerDay: 0, horizonDays: 30,
}).dailyBurnWei >= 0n);

/* --- bughunt S2 (2026-12-14): controls validation --- */
// Playground numeric fields: out-of-range is an error, never a clamp.
check('S2 pg numbers valid baseline', parsePlaygroundNumbers({ opsPerDay: '120', growthPct: '5', horizon: '30', users: '40' }).ok);
check('S2 pg horizon 1000 rejected (was silently 365)', !parsePlaygroundNumbers({ opsPerDay: '1', growthPct: '0', horizon: '1000', users: '1' }).ok);
check('S2 pg negative ops rejected (was no-burn labelled -5)', !parsePlaygroundNumbers({ opsPerDay: '-5', growthPct: '0', horizon: '30', users: '1' }).ok);
check('S2 pg empty horizon rejected (was silently 30)', !parsePlaygroundNumbers({ opsPerDay: '1', growthPct: '0', horizon: '', users: '1' }).ok);
check('S2 pg fractional ops rejected (was floored)', !parsePlaygroundNumbers({ opsPerDay: '1.9', growthPct: '0', horizon: '30', users: '1' }).ok);
check('S2 pg growth 200% rejected (was clamped to 100)', !parsePlaygroundNumbers({ opsPerDay: '1', growthPct: '200', horizon: '30', users: '1' }).ok);
check('S2 pg growth -90..100 bounds accepted', parsePlaygroundNumbers({ opsPerDay: '0', growthPct: '-90', horizon: '365', users: '1' }).ok
  && parsePlaygroundNumbers({ opsPerDay: '0', growthPct: '100', horizon: '1', users: '1' }).ok);
check('S2 pg users 0 rejected (was silently 1)', !parsePlaygroundNumbers({ opsPerDay: '1', growthPct: '0', horizon: '30', users: '0' }).ok);
check('S2 pg every forecast preset passes validation', PG_FORECAST_PRESETS.every((p) => parsePlaygroundNumbers(p.fields).ok));
// Curl snippet shell-quoting: typed quote/semicolon stays one argument.
check('S2 shellQuote escapes single quote', shellQuote("a'b") === `'a'\\''b'`);
check('S2 curl snippet quotes url and body', (() => {
  const out = buildCurlSnippet('https://x.example/a b; rm -rf ~', { method: "x'; evil; echo '" });
  return out.includes(`curl -s 'https://x.example/a b; rm -rf ~'`) && !out.includes(`-d '{"method":"x';`);
})());
// Policy draft validation: BigInt('')/hex/sign no longer pass.
const goodDraft = { maxGasPerTx: '150000', maxSpendPerTx: '0.5', dailySpendLimit: '1', dailyTxLimit: '10', status: 'ACTIVE' };
check('S2 policy draft valid baseline', validatePolicyDraft(goodDraft) === null);
check('S2 policy draft empty gas rejected (BigInt("")===0n trap)', validatePolicyDraft({ ...goodDraft, maxGasPerTx: '' }) !== null);
check('S2 policy draft hex gas rejected (BigInt("0x10")===16n trap)', validatePolicyDraft({ ...goodDraft, maxGasPerTx: '0x10' }) !== null);
check('S2 policy draft signed/spaced gas rejected', validatePolicyDraft({ ...goodDraft, maxGasPerTx: '+5' }) !== null
  && validatePolicyDraft({ ...goodDraft, maxGasPerTx: ' 5 ' }) !== null);
check('S2 policy draft negative/exponent PHRS rejected', validatePolicyDraft({ ...goodDraft, maxSpendPerTx: '-1' }) !== null
  && validatePolicyDraft({ ...goodDraft, dailySpendLimit: '1e3' }) !== null);
check('S2 policy draft >18dp PHRS rejected, .5 accepted', validatePolicyDraft({ ...goodDraft, maxSpendPerTx: '0.1234567890123456789' }) !== null
  && validatePolicyDraft({ ...goodDraft, maxSpendPerTx: '.5' }) === null);
check('S2 policy draft bad status rejected', validatePolicyDraft({ ...goodDraft, status: 'active' }) !== null);
check('S2 policy draft respelling is not a change', policyDraftChanges(goodDraft, { ...goodDraft, maxSpendPerTx: '0.50', maxGasPerTx: '0150000' }).length === 0);
check('S2 policy draft real change detected', policyDraftChanges(goodDraft, { ...goodDraft, dailyTxLimit: '11' }).length === 1);
// Trust staging: checksum, case-duplicate, allow+deny conflict.
const ADDR = '0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa';
check('S2 trust stage valid address', stageTrustTarget({ allow: [], deny: [] }, 'allow', ADDR).ok);
check('S2 trust stage bad checksum rejected', !stageTrustTarget({ allow: [], deny: [] }, 'allow', '0x715e18f252cBC78b4855a0b01e6E7AEC648fBDDa').ok);
check('S2 trust stage case-variant duplicate rejected', !stageTrustTarget({ allow: [ADDR], deny: [] }, 'allow', ADDR.toLowerCase()).ok);
check('S2 trust stage moves off other list', (() => {
  const r = stageTrustTarget({ allow: [ADDR], deny: [] }, 'deny', ADDR.toLowerCase());
  return r.ok && r.movedFromOther && r.draft.allow.length === 0 && r.draft.deny.length === 1;
})());
// Clipboard guard: undefined clipboard resolves false, never throws.
check('S2 copyText no clipboard -> false', await copyText('x', {}) === false);
check('S2 copyText rejecting clipboard -> false', await copyText('x', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } }) === false);
check('S2 copyText working clipboard -> true; empty text is not a copy',
  await copyText('x', { clipboard: { writeText: () => Promise.resolve() } }) === true
  && await copyText('', { clipboard: { writeText: () => Promise.resolve() } }) === false);
// Source pins for the stale-state fixes (keyed by policy+environment).
const srcOf = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
check('S2 Policies draft keyed to policy', srcOf('./screens/Policies.tsx').includes('draftState?.key === draftKey'));
check('S2 Trust draft keyed to policy', srcOf('./screens/Trust.tsx').includes('draftState?.key === draftKey'));
check('S2 Tx selected/lookup keyed + race guard', srcOf('./screens/TransactionExplorer.tsx').includes('lookupSeq')
  && srcOf('./screens/TransactionExplorer.tsx').includes('selectedState?.key === ctxKey'));
check('S2 Reservations/Security selected keyed', srcOf('./screens/Reservations.tsx').includes('selectedState?.key === ctxKey')
  && srcOf('./screens/SecurityCenter.tsx').includes('selectedState?.key === ctxKey'));
check('S2 Optimizer rejection keyed, badge source-aware', srcOf('./screens/PolicyOptimizer.tsx').includes('rejectedKey === ctxKey')
  && !srcOf('./screens/PolicyOptimizer.tsx').includes('DEMO-ONLY DRAFT'));
check('S2 global search placeholder does not promise policy/address search',
  !srcOf('./components/Layout.tsx').includes('Search UserOp, tx, policy, address, screen'));
check('S2 no direct navigator.clipboard outside clipboard.ts',
  ['./components/Layout.tsx', './components/VerifyAllPanel.tsx', './components/ui.tsx', './screens/ProofVerification.tsx']
    .every((f) => !srcOf(f).includes('navigator.clipboard')));


console.log(`playground: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(failed + ' playground test(s) failed');
