/** DeveloperPlayground — interactive ERC-7677 + forecast/optimizer
 *  simulator for the Developer Hub (Round 4, Sergeant 2).
 *
 * SIMULATION ONLY: every value is computed in the browser from typed
 * assumptions by src/playground.ts. No RPC is called, no wallet is
 * touched, nothing is signed or sent. Defaults for paymaster/policy
 * are the verified Atlantic deployment addresses (editable) so the
 * copyable code is realistic; the simulated response is still just
 * the SDK handler's logic replayed locally. */
import { useMemo, useState } from 'react';
import { Badge, Card, CardHead, CodeBlock, EmptyState, Stat } from './ui';
import { LIVE_ADDRESSES } from '../data/liveEvidence';
import {
  PG_CHAIN_ID,
  PG_ENTRYPOINT,
  PG_ERROR_CATALOGUE,
  PG_FORECAST_PRESETS,
  PG_PRESETS,
  parseCapField,
  parsePlaygroundNumbers,
  buildCapabilitySnippet,
  buildCurlSnippet,
  buildFetchSnippet,
  buildHandlerSnippet,
  buildRpcRequest,
  chainIdToHex,
  explainRpcError,
  forecastSim,
  formatPhrs,
  optimizerSim,
  parsePhrsToWei,
  simulatePaymasterRpc,
  type PgMethod,
  type PgRequestInput,
  type PgServiceConfig,
} from '../playground';

const DEFAULT_REQUEST: PgRequestInput = {
  method: 'pm_getPaymasterStubData',
  sender: LIVE_ADDRESSES.liveAccount,
  entryPoint: PG_ENTRYPOINT,
  chainIdHex: chainIdToHex(PG_CHAIN_ID),
  contextPolicyId: '',
  nonceHex: '0x0',
  callDataHex: '0x',
};
const DEFAULT_CONFIG: PgServiceConfig = {
  paymasterAddress: LIVE_ADDRESSES.unitPaymaster,
  policyId: LIVE_ADDRESSES.unitPolicy,
  validityWindowSeconds: 900,
  authorize: true,
  sponsorName: 'GasPass',
};

function Field({
  id, label, value, onChange, hint, mono = true, type = 'text',
}: {
  id: string; label: string; value: string; onChange: (v: string) => void;
  hint?: string; mono?: boolean; type?: string;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <input
        id={id}
        className={`input${mono ? ' mono' : ''}`}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        autoComplete="off"
      />
      {hint ? <p className="secondary" style={{ fontSize: 12, marginTop: 4 }}>{hint}</p> : null}
    </div>
  );
}

export function DeveloperPlayground() {
  const [req, setReq] = useState<PgRequestInput>(DEFAULT_REQUEST);
  const [cfg, setCfg] = useState<PgServiceConfig>(DEFAULT_CONFIG);
  const [rawMethod, setRawMethod] = useState<string | null>(null);
  const [presetId, setPresetId] = useState('valid-stub');
  const [serviceUrl, setServiceUrl] = useState('https://paymaster.example.com/erc7677');
  const [snippetKind, setSnippetKind] = useState<'curl' | 'fetch' | 'capability' | 'handler'>('curl');

  // Forecast / optimizer assumptions (typed, never read from chain).
  const [deposit, setDeposit] = useState('2');
  const [opsPerDay, setOpsPerDay] = useState('120');
  const [costPerOp, setCostPerOp] = useState('0.0011');
  const [growthPct, setGrowthPct] = useState('0');
  const [horizon, setHorizon] = useState('30');
  const [users, setUsers] = useState('40');
  const [spent, setSpent] = useState('0.25');
  const [curPerTx, setCurPerTx] = useState('');
  const [curDaily, setCurDaily] = useState('0.5');
  const [curPerUser, setCurPerUser] = useState('');
  const [curBudget, setCurBudget] = useState('2');
  const [forecastPresetId, setForecastPresetId] = useState<string | null>(null);

  const requestObj = useMemo(() => {
    const base = buildRpcRequest(req);
    return rawMethod ? { ...base, method: rawMethod } : base;
  }, [req, rawMethod]);
  // Wall-clock anchor, recomputed per render of the inputs; on-chain
  // validUntil is judged against chain time (AA32) — said in the UI.
  const nowSeconds = BigInt(Math.floor(Date.now() / 1000));
  const response = useMemo(
    () => simulatePaymasterRpc(requestObj, cfg, nowSeconds),
    // nowSeconds intentionally excluded: re-simulating every second
    // would churn the JSON; inputs drive recomputation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [requestObj, cfg],
  );
  const isError = 'error' in response;
  const explanation = isError ? explainRpcError(response.error.code, response.error.message) : null;
  const validUntil =
    !isError && typeof response.result.paymasterData === 'string'
      ? BigInt('0x' + (response.result.paymasterData as string).slice(66))
      : null;

  const depositWei = parsePhrsToWei(deposit);
  const costWei = parsePhrsToWei(costPerOp);
  const spentWei = parsePhrsToWei(spent);
  const capFields = [
    ['maxSpendPerTx', curPerTx], ['dailySpendLimit', curDaily],
    ['perUserCap', curPerUser], ['sponsorBudget', curBudget],
  ] as const;
  const parsedCaps = capFields.map(([name, raw]) => ({ name, parse: parseCapField(raw) }));
  const invalidCaps = parsedCaps.filter((c) => c.parse.kind === 'invalid').map((c) => c.name);
  // Typed numeric fields are validated against the sims' own bounds:
  // an out-of-range value is an inline error, never a silent clamp
  // with a label that disagrees with the computation (bughunt S2).
  const pgNumbers = parsePlaygroundNumbers({ opsPerDay, growthPct, horizon, users });
  const forecast = useMemo(
    () =>
      depositWei !== null && costWei !== null && pgNumbers.ok
        ? forecastSim({
            depositWei,
            opsPerDay: pgNumbers.values.opsPerDay,
            meanCostPerOpWei: costWei,
            growthBpsPerDay: pgNumbers.values.growthBpsPerDay,
            horizonDays: pgNumbers.values.horizonDays,
          })
        : null,
    // pgNumbers derives from the four numeric strings below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [depositWei, costWei, opsPerDay, growthPct, horizon, users],
  );
  const optimizer = useMemo(() => {
    if (costWei === null || spentWei === null || invalidCaps.length > 0 || !pgNumbers.ok) return null;
    const cap = (name: string) => {
      const c = parsedCaps.find((x) => x.name === name)!.parse;
      return c.kind === 'capped' ? c.wei : null;
    };
    return optimizerSim({
      meanCostPerOpWei: costWei,
      opsPerDay: pgNumbers.values.opsPerDay,
      users: pgNumbers.values.users,
      horizonDays: pgNumbers.values.horizonDays,
      spentWei,
      current: {
        maxSpendPerTxWei: cap('maxSpendPerTx'),
        dailySpendLimitWei: cap('dailySpendLimit'),
        perUserCapWei: cap('perUserCap'),
        sponsorBudgetWei: cap('sponsorBudget'),
      },
    });
    // parsedCaps/invalidCaps derive from the four cap strings below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costWei, spentWei, opsPerDay, users, horizon, growthPct, curPerTx, curDaily, curPerUser, curBudget]);

  /** Any manual edit after a preset means the highlighted preset no
   *  longer describes the fields — say Custom instead of lying. */
  const editReq = (r: PgRequestInput) => { setPresetId('custom'); setReq(r); };
  const editCfg = (c: PgServiceConfig) => { setPresetId('custom'); setCfg(c); };
  const applyForecastPreset = (id: string) => {
    const preset = PG_FORECAST_PRESETS.find((x) => x.id === id);
    if (!preset) return;
    const f = preset.fields;
    setForecastPresetId(id);
    setDeposit(f.deposit); setOpsPerDay(f.opsPerDay); setCostPerOp(f.costPerOp);
    setGrowthPct(f.growthPct); setHorizon(f.horizon); setUsers(f.users);
    setSpent(f.spent); setCurPerTx(f.curPerTx); setCurDaily(f.curDaily);
    setCurPerUser(f.curPerUser); setCurBudget(f.curBudget);
  };
  const editForecast = (setter: (v: string) => void) => (v: string) => {
    setForecastPresetId('custom');
    setter(v);
  };

  const snippet =
    snippetKind === 'curl' ? buildCurlSnippet(serviceUrl, requestObj)
    : snippetKind === 'fetch' ? buildFetchSnippet(serviceUrl, requestObj)
    : snippetKind === 'capability' ? buildCapabilitySnippet(serviceUrl, cfg.policyId)
    : buildHandlerSnippet(cfg.paymasterAddress, cfg.policyId, cfg.validityWindowSeconds);

  const applyPreset = (id: string) => {
    const preset = PG_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const applied = preset.apply(DEFAULT_REQUEST, DEFAULT_CONFIG);
    setPresetId(id);
    setReq(applied.request);
    setCfg(applied.config);
    setRawMethod(applied.rawMethod ?? null);
  };

  // Cumulative-spend chart geometry (simulation series only).
  const chart = useMemo(() => {
    if (!forecast || depositWei === null || forecast.series.length < 2) return null;
    const W = 640, H = 180, PAD = 8;
    const maxDay = forecast.series[forecast.series.length - 1].day || 1;
    const maxWei = forecast.series.reduce(
      (m, p) => (p.cumulativeWei > m ? p.cumulativeWei : m),
      depositWei,
    );
    const x = (d: number) => PAD + (d / maxDay) * (W - 2 * PAD);
    const y = (w: bigint) =>
      maxWei === 0n ? H - PAD : H - PAD - Number((w * 10000n) / maxWei) / 10000 * (H - 2 * PAD);
    return {
      W, H,
      points: forecast.series.map((p) => `${x(p.day).toFixed(1)},${y(p.cumulativeWei).toFixed(1)}`).join(' '),
      depositY: y(depositWei),
    };
  }, [forecast, depositWei]);

  return (
    <div>
      <div className="banner demo" role="note">
        <span>
          <strong>SIMULATION — not live.</strong> The Playground replays the SDK&apos;s ERC-7677 handler
          logic and the optimizer&apos;s documented multipliers in your browser, over numbers you type.
          It calls no RPC, reads no chain state, touches no wallet, and signs nothing. A simulated
          success does <em>not</em> mean the on-chain policy would sponsor the op — that decision is
          made by the paymaster at validation time.
        </span>
      </div>

      <Card className="section-gap">
        <CardHead
          title="1 · ERC-7677 paymaster RPC simulator"
          sub="pm_getPaymasterStubData / pm_getPaymasterData — mirrors sdk/src/paymasterRpc.ts branch for branch"
          right={<Badge tone="demo">Simulation</Badge>}
        />
        <div className="field">
          <span className="field-label" id="pg-presets-label">Try a scenario</span>
          <div className="row-flex" role="group" aria-labelledby="pg-presets-label" style={{ flexWrap: 'wrap', gap: 8 }}>
            {PG_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`btn sm${presetId === p.id ? ' primary' : ''}`}
                aria-pressed={presetId === p.id}
                title={p.description}
                onClick={() => applyPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="secondary" style={{ fontSize: 12.5, marginTop: 6 }}>
            {presetId === 'custom'
              ? 'Custom — edited from a preset; the fields below are exactly what is simulated.'
              : PG_PRESETS.find((p) => p.id === presetId)?.description}{' '}
            Edit any field below — the request, response, explanation, and code update together.
          </p>
        </div>

        <div className="grid cols-3 section-gap">
          <div className="field">
            <label className="field-label" htmlFor="pg-method">Method</label>
            <select
              id="pg-method"
              className="input mono"
              value={rawMethod ?? req.method}
              onChange={(e) => { setRawMethod(null); editReq({ ...req, method: e.target.value as PgMethod }); }}
            >
              <option value="pm_getPaymasterStubData">pm_getPaymasterStubData</option>
              <option value="pm_getPaymasterData">pm_getPaymasterData</option>
              {rawMethod ? <option value={rawMethod}>{rawMethod} (preset)</option> : null}
            </select>
          </div>
          <Field id="pg-sender" label="userOperation.sender" value={req.sender} onChange={(v) => editReq({ ...req, sender: v })} />
          <Field id="pg-entrypoint" label="params[1] entryPoint" value={req.entryPoint} onChange={(v) => editReq({ ...req, entryPoint: v })} />
          <Field id="pg-chain" label="params[2] chainId (hex)" value={req.chainIdHex} onChange={(v) => editReq({ ...req, chainIdHex: v })} hint={`${PG_CHAIN_ID} = ${chainIdToHex(PG_CHAIN_ID)} (Pharos Atlantic)`} />
          <Field id="pg-ctx-policy" label="context.policyId (optional)" value={req.contextPolicyId ?? ''} onChange={(v) => editReq({ ...req, contextPolicyId: v })} hint="Blank = let the service pin its policy" />
          <Field id="pg-nonce" label="userOperation.nonce (hex)" value={req.nonceHex ?? ''} onChange={(v) => editReq({ ...req, nonceHex: v })} />
          <Field id="pg-paymaster" label="Service paymasterAddress" value={cfg.paymasterAddress} onChange={(v) => editCfg({ ...cfg, paymasterAddress: v })} hint="Default: verified Atlantic per-policy unit (editable)" />
          <Field id="pg-policy" label="Service pinned policyId" value={cfg.policyId} onChange={(v) => editCfg({ ...cfg, policyId: v })} hint="Default: the unit's policy (editable)" />
          <div className="field">
            <label className="field-label" htmlFor="pg-validity">
              validityWindowSeconds: {cfg.validityWindowSeconds}s
            </label>
            <input
              id="pg-validity"
              type="range"
              min={60}
              max={3600}
              step={60}
              value={cfg.validityWindowSeconds}
              onChange={(e) => editCfg({ ...cfg, validityWindowSeconds: Number(e.target.value) })}
              style={{ width: '100%' }}
            />
            <p className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
              SDK bounds 60..3600. validUntil is anchored to wall time here; on-chain it is judged
              against chain time.
            </p>
          </div>
        </div>
        <label className="row-flex" style={{ gap: 8, marginTop: 4 }}>
          <input
            type="checkbox"
            checked={cfg.authorize}
            onChange={(e) => editCfg({ ...cfg, authorize: e.target.checked })}
          />
          <span>Sponsor <code className="mono">authorize()</code> gate approves this op</span>
        </label>

        <div className="grid cols-2 section-gap">
          <CodeBlock code={JSON.stringify(requestObj, null, 2)} label="Request — what the wallet POSTs" />
          <CodeBlock
            code={JSON.stringify(response, null, 2)}
            label={isError ? 'Simulated response — JSON-RPC error' : 'Simulated response — result'}
          />
        </div>

        {explanation ? (
          <div className="banner danger section-gap" role="alert">
            <span>
              <strong>{explanation.title}.</strong> {explanation.meaning}{' '}
              <strong>Fix:</strong> {explanation.fix}
            </span>
          </div>
        ) : (
          <div className="banner info section-gap" role="note">
            <span>
              <strong>Simulated success.</strong> paymasterData is exactly{' '}
              <code className="mono">abi.encode(policyId, validUntil)</code> — policy{' '}
              <code className="mono">{cfg.policyId.slice(0, 10)}…</code>, validUntil{' '}
              <span className="num">{validUntil?.toString()}</span>
              {validUntil ? ` (${new Date(Number(validUntil) * 1000).toISOString()})` : ''}. Gas floors
              are the contract&apos;s: verification 300,000 / postOp 650,000.
              {req.method === 'pm_getPaymasterStubData' && !rawMethod
                ? ' isFinal: true is honest here — paymasterData carries no signature, so the stub IS the final data and ERC-7677 lets the wallet skip the second call.'
                : ''}{' '}
              This does not prove on-chain sponsorship: caps, budget, allowlists, and reservations are
              still enforced by the paymaster at validation.
            </span>
          </div>
        )}

        <div className="grid cols-2 section-gap">
          <Field id="pg-url" label="Your hosted service URL (for code samples)" value={serviceUrl} onChange={setServiceUrl} hint="Placeholder — GasPass ships the handler, you host it" />
          <div className="field">
            <label className="field-label" htmlFor="pg-snippet">Copyable code</label>
            <select
              id="pg-snippet"
              className="input"
              value={snippetKind}
              onChange={(e) => setSnippetKind(e.target.value as typeof snippetKind)}
            >
              <option value="curl">curl — raw JSON-RPC</option>
              <option value="fetch">fetch — from your app</option>
              <option value="capability">EIP-5792 paymasterService capability (SDK)</option>
              <option value="handler">Host the handler (SDK)</option>
            </select>
          </div>
        </div>
        <CodeBlock code={snippet} label="Generated from the fields above — copy and adapt" />

        <details className="section-gap">
          <summary>Every error this service can return — and what to do about it</summary>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data">
              <thead><tr><th scope="col">Error</th><th scope="col">Meaning</th><th scope="col">Fix</th></tr></thead>
              <tbody>
                {PG_ERROR_CATALOGUE.map((e) => (
                  <tr key={e.title}>
                    <td><strong>{e.title}</strong></td>
                    <td>{e.meaning}</td>
                    <td>{e.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>

      <Card className="section-gap">
        <CardHead
          title="2 · Sponsorship forecast"
          sub="How long a deposit lasts at your assumed run-rate — exact BigInt wei math over typed assumptions"
          right={<Badge tone="demo">Simulation</Badge>}
        />
        <div className="field" style={{ marginBottom: 12 }}>
          <span className="field-label" id="pg-forecast-presets-label">Try a scenario (typed assumptions)</span>
          <div className="row-flex" role="group" aria-labelledby="pg-forecast-presets-label" style={{ flexWrap: 'wrap', gap: 8 }}>
            {PG_FORECAST_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`btn sm${forecastPresetId === p.id ? ' primary' : ''}`}
                aria-pressed={forecastPresetId === p.id}
                title={p.description}
                onClick={() => applyForecastPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="secondary" style={{ fontSize: 12.5, marginTop: 6 }}>
            {forecastPresetId === 'custom'
              ? 'Custom — edited from a scenario; sections 2 and 3 simulate exactly the fields below.'
              : forecastPresetId
                ? PG_FORECAST_PRESETS.find((p) => p.id === forecastPresetId)?.description
                : 'Presets fill every field in sections 2 and 3; nothing is read from chain.'}
          </p>
        </div>
        <div className="grid cols-3">
          <Field id="pg-deposit" label="Deposit (PHRS)" value={deposit} onChange={editForecast(setDeposit)} />
          <Field id="pg-ops" label="Sponsored ops / day" value={opsPerDay} onChange={editForecast(setOpsPerDay)} type="number" />
          <Field id="pg-cost" label="Mean settled cost / op (PHRS)" value={costPerOp} onChange={editForecast(setCostPerOp)} hint="Realised live ops settled ≈0.00068–0.00117 PHRS" />
          <Field id="pg-growth" label="Growth (%/day)" value={growthPct} onChange={editForecast(setGrowthPct)} type="number" />
          <Field id="pg-horizon" label="Horizon (days)" value={horizon} onChange={editForecast(setHorizon)} type="number" />
          <Field id="pg-users" label="Users (for optimizer)" value={users} onChange={editForecast(setUsers)} type="number" />
        </div>
        {!pgNumbers.ok ? (
          <p className="inline-error" role="alert">
            {pgNumbers.errors.join(' ')} Nothing is clamped or defaulted silently.
          </p>
        ) : depositWei === null || costWei === null ? (
          <p className="inline-error" role="alert">
            Deposit and mean cost must be plain decimal PHRS amounts (max 18 decimal places) — nothing
            is rounded silently.
          </p>
        ) : forecast ? (
          <>
            <div className="grid cols-3 section-gap">
              <Card><Stat label="Daily burn (simulated)" value={`${formatPhrs(forecast.dailyBurnWei, 6)} PHRS`} sub={`${pgNumbers.ok ? pgNumbers.values.opsPerDay : opsPerDay} ops/day × ${costPerOp || 0} PHRS`} /></Card>
              <Card><Stat label={`Spend over ${pgNumbers.ok ? pgNumbers.values.horizonDays : horizon} days`} value={`${formatPhrs(forecast.horizonSpendWei)} PHRS`} sub={`Deposit ${deposit} PHRS`} /></Card>
              <Card>
                <Stat
                  label="Runway"
                  value={
                    forecast.status === 'no-burn' ? 'No burn'
                    : forecast.exhaustionDay === null ? '> 10 years'
                    : forecast.exhaustionDay === 0 ? 'Exhausted'
                    : `Day ${forecast.exhaustionDay}`
                  }
                  sub={
                    forecast.opsSupported !== null
                      ? `≈${forecast.opsSupported.toString()} ops at today's mean cost · status ${forecast.status}`
                      : `status ${forecast.status}`
                  }
                />
              </Card>
            </div>
            {chart ? (
              <figure style={{ margin: '16px 0 0' }}>
                <svg
                  viewBox={`0 0 ${chart.W} ${chart.H}`}
                  style={{ width: '100%', height: 'auto' }}
                  role="img"
                  aria-label={`Simulated cumulative spend over ${pgNumbers.ok ? pgNumbers.values.horizonDays : horizon} days against a ${deposit} PHRS deposit; exhaustion ${forecast.exhaustionDay === null ? 'beyond the search window' : `on day ${forecast.exhaustionDay}`}.`}
                >
                  <line x1={8} x2={chart.W - 8} y1={chart.depositY} y2={chart.depositY} stroke="currentColor" strokeDasharray="5 4" opacity={0.55} />
                  <polyline points={chart.points} fill="none" stroke="var(--brand, currentColor)" strokeWidth={2.5} />
                </svg>
                <figcaption className="secondary" style={{ fontSize: 12.5 }}>
                  Cumulative simulated spend (solid) vs deposit (dashed). Crossing the dashed line is
                  the exhaustion day.
                </figcaption>
              </figure>
            ) : null}
            <div className="table-wrap section-gap">
              <table className="data" style={{ minWidth: 0 }}>
                <thead><tr><th scope="col" className="num-right">Deposit consumed</th><th scope="col">Reached on</th></tr></thead>
                <tbody>
                  {forecast.alerts.map((a) => (
                    <tr key={a.pct}>
                      <td className="num">{a.pct}%</td>
                      <td>{a.day === null ? 'Not within 10 years at this run-rate' : a.day === 0 ? 'Already' : `Day ${a.day}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="list-plain section-gap">
              {forecast.assumptions.map((a) => (<li key={a}>{a}</li>))}
            </ul>
          </>
        ) : null}
      </Card>

      <Card className="section-gap">
        <CardHead
          title="3 · Policy-cap optimizer"
          sub="Tighten-only recommendations using the Policy Optimizer engine's documented multipliers — a draft, never applied for you"
          right={<Badge tone="demo">Simulation</Badge>}
        />
        <div className="grid cols-3">
          <Field id="pg-spent" label="Already spent (PHRS)" value={spent} onChange={editForecast(setSpent)} />
          <Field id="pg-cur-pertx" label="Current maxSpendPerTx (blank = unlimited)" value={curPerTx} onChange={editForecast(setCurPerTx)} />
          <Field id="pg-cur-daily" label="Current dailySpendLimit (blank = unlimited)" value={curDaily} onChange={editForecast(setCurDaily)} />
          <Field id="pg-cur-peruser" label="Current perUserCap (blank = unlimited)" value={curPerUser} onChange={editForecast(setCurPerUser)} />
          <Field id="pg-cur-budget" label="Current sponsorBudget (blank = unlimited)" value={curBudget} onChange={editForecast(setCurBudget)} />
        </div>
        {optimizer ? (
          <>
            {optimizer.warnings.length > 0 ? (
              <div className="banner danger section-gap" role="alert">
                <span>
                  {optimizer.warnings.map((w) => (
                    <span key={w} style={{ display: 'block' }}>⚠ {w}</span>
                  ))}
                </span>
              </div>
            ) : null}
            <div className="table-wrap section-gap">
              <table className="data" style={{ minWidth: 780 }}>
                <thead>
                  <tr><th scope="col">Field</th><th scope="col" className="num-right">Current</th><th scope="col" className="num-right">Recommended</th><th scope="col">Action</th><th scope="col">Why</th></tr>
                </thead>
                <tbody>
                  {optimizer.rows.map((r) => (
                    <tr key={r.field}>
                      <td><code className="mono">{r.field}</code></td>
                      <td className="num">{r.currentWei === null ? 'Unlimited' : `${formatPhrs(r.currentWei)} PHRS`}</td>
                      <td className="num"><strong>{formatPhrs(r.recommendedWei)} PHRS</strong></td>
                      <td>
                        <Badge tone={r.action === 'keep-current' ? 'neutral' : r.action === 'set-cap' ? 'warning' : 'info'}>
                          {r.action}
                        </Badge>
                      </td>
                      <td>{r.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <CodeBlock
              label="Copyable policy draft (wei) — review before any on-chain change"
              code={[
                `// Simulated draft from the Developer Playground — assumptions:`,
                `// ${pgNumbers.ok ? pgNumbers.values.opsPerDay : opsPerDay} ops/day × ${costPerOp || 0} PHRS/op, ${pgNumbers.ok ? pgNumbers.values.users : users} users, ${pgNumbers.ok ? pgNumbers.values.horizonDays : horizon}-day horizon.`,
                `// Tighten-only; nothing here has been applied on-chain.`,
                `const policyCaps = {`,
                ...optimizer.rows.map(
                  (r) => `  ${r.field}: ${r.recommendedWei.toString()}n, // ${formatPhrs(r.recommendedWei)} PHRS`,
                ),
                `};`,
              ].join('\n')}
            />
          </>
        ) : (
          <EmptyState
            title="Optimizer not run — check the fields above"
            body={
              !pgNumbers.ok
                ? `Fix the numeric fields in section 2 first: ${pgNumbers.errors.join(' ')}`
                : invalidCaps.length > 0
                ? `Invalid cap value for ${invalidCaps.join(', ')}: use a plain decimal PHRS amount, or leave blank for unlimited. A typo is never treated as unlimited.`
                : spentWei === null
                  ? 'Already-spent must be a plain decimal PHRS amount (max 18 decimal places) — it is never silently treated as zero.'
                  : 'Enter a valid mean cost per op above to run the optimizer.'
            }
          />
        )}
      </Card>
    </div>
  );
}
