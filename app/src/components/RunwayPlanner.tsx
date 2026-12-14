/**
 * RunwayPlanner — "how long does this sponsorship last, and what
 * top-up covers my horizon?" answered from the two ceilings that both
 * bind a sponsored op: budget available to the queried user and the
 * EntryPoint deposit. Planning against only one overstates runway
 * whenever the other is tighter, so the panel names the binding one.
 *
 * Evidence rules: ceilings come from the adapter reads Overview
 * already made (live chain reads or labelled DEMO samples); an unread
 * ceiling renders UNKNOWN with the missing read named, never a
 * number. Volume/horizon are the sponsor's assumptions; cost per op
 * is pre-filled from the mean realised burn of the settled verified
 * ops (op2–op5) and labelled as that record, editable, with half /
 * recorded / double presets. All math is the pure bigint planner in
 * src/runwayPlanner.ts. Read-only: copying a summary is the only
 * action; nothing is sent or signed.
 */
import { useEffect, useMemo, useState } from 'react';
import { copyText } from '../clipboard';
import { Badge, Card, CardHead } from './ui';
import { ProvenanceLine } from './TrustStatus';
import { formatWei } from '../format';
import { recordedBurnSamplesWei } from '../runway';
import {
  meanBurnWei, parseGweiToWei, parsePositiveInt, planRunway,
  sensitivityRows, weiToGweiString, type BindingConstraint,
} from '../runwayPlanner';

const BINDING_LABEL: Record<BindingConstraint, string> = {
  budget: 'Budget available to the queried user binds first',
  deposit: 'EntryPoint deposit binds first',
  equal: 'Budget and deposit bind together (equal)',
  'deposit-unlimited-budget': 'Budget is unlimited — the EntryPoint deposit alone binds',
};

export function RunwayPlanner({
  source,
  availableWei,
  budgetUnlimited,
  depositWei,
  readsLoading,
}: {
  source: 'live' | 'demo';
  availableWei: bigint | null;
  budgetUnlimited: boolean;
  depositWei: bigint | null;
  readsLoading: boolean;
}) {
  const samples = useMemo(() => recordedBurnSamplesWei(), []);
  const recordedMean = useMemo(() => meanBurnWei(samples), [samples]);

  const [opsPerDayRaw, setOpsPerDayRaw] = useState('100');
  const [horizonRaw, setHorizonRaw] = useState('30');
  const [costRaw, setCostRaw] = useState(
    recordedMean !== null ? weiToGweiString(recordedMean) : '',
  );
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');

  const opsPerDay = parsePositiveInt(opsPerDayRaw, 10_000_000n);
  const horizonDays = parsePositiveInt(horizonRaw, 3_650n);
  const costPerOpWei = parseGweiToWei(costRaw);
  const inputsValid = opsPerDay !== null && horizonDays !== null && costPerOpWei !== null;

  const planInput = useMemo(
    () =>
      inputsValid
        ? {
            availableWei, budgetUnlimited, depositWei,
            opsPerDay, costPerOpWei, horizonDays,
          }
        : null,
    [inputsValid, availableWei, budgetUnlimited, depositWei, opsPerDay, costPerOpWei, horizonDays],
  );
  const plan = planInput ? planRunway(planInput) : null;
  const sensitivity = planInput ? sensitivityRows(planInput) : [];

  const summary = useMemo(() => {
    if (!plan || plan.status !== 'known' || !planInput) return null;
    const lines = [
      `GasPass runway plan (${source === 'demo' ? 'DEMO sample ceilings' : 'live chain reads'}, read-only estimate)`,
      `Assumptions: ${planInput.opsPerDay.toString()} ops/day · ${weiToGweiString(planInput.costPerOpWei)} gwei/op · ${planInput.horizonDays.toString()}-day horizon`,
      `Binding constraint: ${plan.binding ? BINDING_LABEL[plan.binding] : 'UNKNOWN'}`,
      `Effective ceiling: ${plan.effectiveWei !== null ? formatWei(plan.effectiveWei) : 'UNKNOWN'} (${plan.effectiveWei?.toString() ?? 'UNKNOWN'} wei)`,
      `Covers: ${plan.fullDaysCovered?.toString() ?? 'UNKNOWN'} full day(s) · ${plan.opsCovered?.toString() ?? 'UNKNOWN'} op(s)`,
      plan.coversHorizon
        ? `Horizon covered — no top-up needed at these assumptions.`
        : `Top-up to cover the horizon: ${plan.topUpWei !== null ? formatWei(plan.topUpWei) : 'UNKNOWN'} (${plan.topUpWei?.toString() ?? 'UNKNOWN'} wei)`,
      'Estimate only: future ops declaring larger gas limits burn faster (Pharos charges by limit). Budget availability is per queried user, not policy-wide free budget.',
    ];
    return lines.join('\n');
  }, [plan, planInput, source]);

  // "Copied" describes the summary as it was: when the ceilings or
  // environment change, the plan on screen is no longer the copied
  // one (bughunt S2).
  useEffect(() => { setCopied('idle'); }, [availableWei, depositWei, budgetUnlimited, source]);

  const copySummary = async () => {
    if (!summary) return;
    setCopied((await copyText(summary)) ? 'done' : 'failed');
  };

  const setCostPreset = (wei: bigint) => {
    setCostRaw(weiToGweiString(wei));
    setCopied('idle');
  };

  return (
    <Card className="section-gap runway-planner">
      <div id="runway-planner" tabIndex={-1} className="planner-anchor">
        <CardHead
          title="Sponsor runway planner"
          sub="How long the current sponsorship lasts at your volume — and the exact top-up that covers your horizon. Both ceilings that bind an op are planned against; the tighter one is named."
          right={
            source === 'demo'
              ? <Badge tone="demo">DEMO ceilings</Badge>
              : <Badge tone="info">Live reads</Badge>
          }
        />
      </div>

      <div className="planner-grid">
        <div className="planner-inputs">
          <div className="field">
            <label className="field-label" htmlFor="planner-ops">Expected ops per day</label>
            <input
              id="planner-ops" className="input num" inputMode="numeric"
              value={opsPerDayRaw} autoComplete="off"
              onChange={(e) => { setOpsPerDayRaw(e.target.value); setCopied('idle'); }}
              aria-invalid={opsPerDay === null ? true : undefined}
              aria-describedby={opsPerDay === null ? 'planner-ops-error' : undefined}
            />
            {opsPerDay === null
              ? <div className="inline-error" id="planner-ops-error" role="alert">Enter a whole number between 1 and 10,000,000.</div>
              : null}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="planner-cost">Assumed realised cost per op (gwei)</label>
            <input
              id="planner-cost" className="input num" inputMode="decimal"
              value={costRaw} autoComplete="off"
              onChange={(e) => { setCostRaw(e.target.value); setCopied('idle'); }}
              aria-invalid={costPerOpWei === null ? true : undefined}
              aria-describedby={costPerOpWei === null ? 'planner-cost-error' : 'planner-cost-hint'}
            />
            {costPerOpWei === null
              ? <div className="inline-error" id="planner-cost-error" role="alert">Enter a positive gwei amount (up to 9 decimal places).</div>
              : (
                <p className="secondary text-125 planner-hint" id="planner-cost-hint">
                  {recordedMean !== null
                    ? `Pre-filled with the mean realised burn of the ${samples.length} settled verified ops (op2–op5): ${weiToGweiString(recordedMean)} gwei. Edit it — the plan is only as good as this assumption.`
                    : 'No settled-op burn sample exists, so no cost is pre-filled.'}
                </p>
              )}
            {recordedMean !== null ? (
              <div className="planner-presets" role="group" aria-label="Cost per op presets">
                <button type="button" className="btn sm" onClick={() => setCostPreset((recordedMean + 1n) / 2n)}>
                  Half recorded mean
                </button>
                <button type="button" className="btn sm" onClick={() => setCostPreset(recordedMean)}>
                  Recorded mean
                </button>
                <button type="button" className="btn sm" onClick={() => setCostPreset(recordedMean * 2n)}>
                  Double recorded mean
                </button>
              </div>
            ) : null}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="planner-horizon">Horizon (days)</label>
            <input
              id="planner-horizon" className="input num" inputMode="numeric"
              value={horizonRaw} autoComplete="off"
              onChange={(e) => { setHorizonRaw(e.target.value); setCopied('idle'); }}
              aria-invalid={horizonDays === null ? true : undefined}
              aria-describedby={horizonDays === null ? 'planner-horizon-error' : undefined}
            />
            {horizonDays === null
              ? <div className="inline-error" id="planner-horizon-error" role="alert">Enter a whole number between 1 and 3,650.</div>
              : null}
          </div>
        </div>

        <div className="planner-result" aria-live="polite">
          {!inputsValid ? (
            <>
              <Badge tone="warning">UNKNOWN</Badge>
              <p className="secondary text-135">
                Fix the highlighted assumption above — no plan is stated from invalid inputs.
              </p>
            </>
          ) : plan === null || plan.status === 'unknown' ? (
            <>
              <Badge tone="warning">UNKNOWN</Badge>
              <p className="secondary text-135">
                {readsLoading
                  ? 'Reading the budget and EntryPoint deposit ceilings…'
                  : `No plan can be stated: ${plan?.unknownReasons.join('; ') ?? 'ceilings unread'}. UNKNOWN here means unjudged, never zero or infinite — check the query above and Refresh.`}
              </p>
            </>
          ) : (
            <>
              <div className="planner-verdict">
                <span className="stat-label">Full days covered</span>
                <span className="stat-value num">{plan.fullDaysCovered?.toLocaleString('en-US')}</span>
                <span className="stat-sub">
                  {plan.opsCovered?.toLocaleString('en-US')} op(s) at the assumed cost ·{' '}
                  {plan.binding ? BINDING_LABEL[plan.binding] : ''}
                </span>
              </div>
              <dl className="kv planner-kv">
                <dt>Effective ceiling</dt>
                <dd className="num">{plan.effectiveWei !== null ? formatWei(plan.effectiveWei) : 'UNKNOWN'}</dd>
                <dt>Daily burn (assumed)</dt>
                <dd className="num">{plan.dailyBurnWei !== null ? formatWei(plan.dailyBurnWei) : 'UNKNOWN'}</dd>
                <dt>{horizonDays?.toString()}-day horizon cost</dt>
                <dd className="num">{plan.horizonCostWei !== null ? formatWei(plan.horizonCostWei) : 'UNKNOWN'}</dd>
                <dt>Top-up to cover horizon</dt>
                <dd className="num">
                  {plan.coversHorizon
                    ? <Badge tone="success">Covered — no top-up</Badge>
                    : plan.topUpWei !== null ? formatWei(plan.topUpWei) : 'UNKNOWN'}
                </dd>
              </dl>
              <div className="table-wrap">
                <table className="data planner-sensitivity">
                  <caption className="secondary text-125">
                    Sensitivity — same ceilings and volume, cost per op varied
                  </caption>
                  <thead>
                    <tr><th scope="col">Scenario</th><th scope="col" className="num-right">Cost / op</th><th scope="col" className="num-right">Full days</th><th scope="col" className="num-right">Horizon top-up</th></tr>
                  </thead>
                  <tbody>
                    {sensitivity.map((row) => (
                      <tr key={row.label}>
                        <td>{row.label}</td>
                        <td className="num">{weiToGweiString(row.costPerOpWei)} gwei</td>
                        <td className="num">{row.fullDaysCovered?.toLocaleString('en-US') ?? 'UNKNOWN'}</td>
                        <td className="num">{row.topUpWei === null ? 'UNKNOWN' : row.topUpWei === 0n ? 'Covered' : formatWei(row.topUpWei)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="planner-actions no-print">
                <button type="button" className="btn sm" onClick={copySummary} disabled={!summary}>
                  Copy plan summary
                </button>
                <span className="secondary text-125" role="status">
                  {copied === 'done'
                    ? 'Copied — assumptions and limits travel with the numbers.'
                    : copied === 'failed'
                      ? 'Copy failed in this browser; the figures above are the plan.'
                      : ''}
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      <p className="secondary text-125 planner-note">
        Estimate only. Budget availability is per queried user (total − spent − reserved for
        that user; other users’ reservations are not subtracted), so this plans that user’s
        runway, not a policy-wide guarantee. Future ops declaring larger gas limits burn
        faster — Pharos charges by declared limit. Nothing here sends, signs, or tops up;
        it sizes the decision, the sponsor makes it.
      </p>
      <ProvenanceLine
        provenance={{
          kind: source === 'demo' ? 'demo' : 'onchain',
          detail: source === 'demo'
            ? 'ceilings are demo sample values; cost preset is the verified-record mean'
            : 'ceilings from this refresh’s budget + deposit reads; cost preset is the verified-record mean',
        }}
      />
    </Card>
  );
}
