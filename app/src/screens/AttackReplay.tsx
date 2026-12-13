/** Screen H — Attack Replay Center (rendered as a tab of the Security Center).
 *
 * Polished interactive security demonstration with reproducible
 * scenarios. Each scenario runs LOCALLY as a simulation: it steps
 * through the paymaster validation checks in order, shows the decision
 * at the first failing check, the typed rejection reason, and the
 * budget impact. No UserOp is built, nothing is sent on-chain, no
 * funds move, and no successful on-chain attack prevention is ever
 * claimed — every run is labelled SIMULATION. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ATTACK_SCENARIOS, type AttackScenario } from '../data/attackScenarios';
import { Badge, Card, CardHead, EmptyState, Icon, ProgressBar } from '../components/ui';
import { ProvenanceLine } from '../components/TrustStatus';
import { REJECTION_REASONS } from '../rejections';

function ScenarioRunner({ scenario, demo }: { scenario: AttackScenario; demo: boolean }) {
  const [step, setStep] = useState(0); // 0 = not started; 1..n = validation steps revealed; n+1 = decision
  const [running, setRunning] = useState(false);
  const timer = useRef<number | null>(null);
  const total = scenario.validation.length + 1;

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  function run() {
    if (running) return;
    // Reduced motion: reveal the full sequence immediately instead of
    // animating step by step.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStep(total);
      return;
    }
    setRunning(true);
    setStep(0);
    let i = 0;
    const advance = () => {
      i += 1;
      setStep(i);
      if (i < total) {
        timer.current = window.setTimeout(advance, 650);
      } else {
        setRunning(false);
      }
    };
    timer.current = window.setTimeout(advance, 450);
  }

  function stepBy(delta: number) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    setRunning(false);
    setStep((v) => Math.max(0, Math.min(total, v + delta)));
  }

  function reset() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    setRunning(false);
    setStep(0);
  }

  const reason = REJECTION_REASONS.find((r) => r.code === scenario.rejectionCode);
  const failedAt = scenario.validation.findIndex((s) => s.result === 'fail');
  const revealed = scenario.validation.slice(0, Math.max(0, Math.min(step, scenario.validation.length)));
  const decisionShown = step >= total;

  return (
    <Card>
      <CardHead
        title={scenario.title}
        sub={scenario.goal}
        right={<Badge tone="demo">SIMULATION{demo ? ' · DEMO' : ''}</Badge>}
      />
      <p style={{ fontSize: 13.5 }}>
        <strong>Attack attempt:</strong> {scenario.attack}
      </p>

      <div className="row-flex" style={{ marginTop: 12 }}>
        {/* Accessible names carry the scenario title: six runners on
            one page otherwise expose six identical "Run simulation" /
            "Previous step" buttons to assistive tech. */}
        <button type="button" className="btn primary" onClick={run} disabled={running} aria-label={`${step === 0 ? 'Run simulation' : running ? 'Running' : 'Run again'}: ${scenario.title}`}>
          <Icon name="play" size={14} /> {step === 0 ? 'Run simulation' : running ? 'Running…' : 'Run again'}
        </button>
        <button type="button" className="btn" onClick={reset} disabled={step === 0 && !running} aria-label={`Reset: ${scenario.title}`}>
          Reset
        </button>
        <button type="button" className="btn" onClick={() => stepBy(-1)} disabled={step === 0} aria-label={`Previous step: ${scenario.title}`}>
          ← Step back
        </button>
        <button type="button" className="btn" onClick={() => stepBy(1)} disabled={step >= total} aria-label={`Next step: ${scenario.title}`}>
          Step forward →
        </button>
        <span className="secondary" style={{ fontSize: 12.5 }}>
          Steps reveal in validation order (ARCHITECTURE.md §2.2). The run stops at the first failing check.
        </span>
      </div>

      <div style={{ marginTop: 12 }}>
        <ProgressBar value={(step / total) * 100} label={`Simulation progress: step ${step} of ${total}`} />
        <p className="secondary" role="status" style={{ fontSize: 12.5, marginTop: 6 }}>
          Step {step} of {total}
          {decisionShown ? ` — decision: rejected (${scenario.rejectionCode}), sponsor charged 0* (simulation)` : ''}
        </p>
        <ProvenanceLine provenance={{ kind: 'demo', detail: 'local simulation of the documented validation rules — not an on-chain event' }} />
      </div>

      {step > 0 ? (
        <div style={{ marginTop: 16 }}>
          <div className="flow" role="list" aria-label="Attack attempt, validation, decision, rejection, budget impact">
            <div className="flow-step" role="listitem">
              <div className="flow-label">Attack attempt</div>
              <div className="flow-value">Submitted</div>
              <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                A sponsored UserOp is constructed and offered to the paymaster.
              </div>
            </div>
            <div className="flow-step" role="listitem">
              <div className="flow-label">Validation</div>
              <div className="flow-value">
                {revealed.length === 0
                  ? '—'
                  : failedAt >= 0 && revealed.length > failedAt
                    ? `Failed at check ${scenario.validation[failedAt].check}`
                    : `Passed ${revealed.length} check(s)`}
              </div>
              <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                Checks run in §2.2 order; the first failure ends validation.
              </div>
            </div>
            <div className="flow-step" role="listitem">
              <div className="flow-label">Decision</div>
              <div className="flow-value">{decisionShown ? 'Rejected' : '—'}</div>
              <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                {decisionShown ? scenario.decision : 'Awaiting the validation outcome.'}
              </div>
            </div>
            <div className="flow-step" role="listitem">
              <div className="flow-label">Rejection reason</div>
              <div className="flow-value">
                {decisionShown ? <code className="mono">{scenario.rejectionCode}</code> : '—'}
              </div>
              <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                {decisionShown ? (reason?.title ?? 'Unmapped reason') : 'Revealed with the decision.'}
              </div>
            </div>
            <div className="flow-step" role="listitem">
              <div className="flow-label">Budget impact</div>
              <div className="flow-value">{decisionShown ? 'Sponsor charged 0*' : '—'}</div>
              <div className="secondary" style={{ fontSize: 12, marginTop: 4 }}>
                {decisionShown ? scenario.budgetImpact : 'Revealed with the decision.'}
              </div>
            </div>
          </div>

          <div className="divider" />
          <h2 style={{ marginBottom: 8 }}>Validation trace</h2>
          <ol className="list-plain">
            {revealed.map((s, i) => (
              <li key={`${s.check}-${i}`}>
                <Badge tone={s.result === 'fail' ? 'danger' : 'success'}>
                  {s.result === 'fail' ? 'FAIL' : 'PASS'}
                </Badge>{' '}
                <strong>
                  {s.check === 0 ? 'postOp' : `Check ${s.check}`}: {s.label}
                </strong>
                <span className="secondary"> — {s.detail}</span>
              </li>
            ))}
          </ol>
          {decisionShown ? (
            <>
              <div className="divider" />
              <dl className="kv">
                <dt>Worst case avoided</dt>
                <dd>{scenario.worstCaseAvoided}</dd>
                <dt>Reference</dt>
                <dd className="secondary">{scenario.reference}</dd>
              </dl>
              <p className="secondary" style={{ fontSize: 12, marginTop: 10 }}>
                * Except the cancelled-stream scenario, where the EntryPoint gas charge still applies but the spend
                is recorded in neither ledger — see its budget impact. This replay is a local simulation: it
                demonstrates the contract logic, it is not on-chain proof that an attack was prevented.
              </p>
            </>
          ) : null}
        </div>
      ) : (
        <p className="secondary" style={{ fontSize: 13, marginTop: 12 }}>
          Not run yet. Press “Run simulation” to step through the attack.
        </p>
      )}
    </Card>
  );
}

export function AttackReplay({ demo }: { demo: boolean }) {
  const [search, setSearch] = useState('');
  const scenarios = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ATTACK_SCENARIOS;
    return ATTACK_SCENARIOS.filter(
      (sc) =>
        sc.title.toLowerCase().includes(q) ||
        sc.goal.toLowerCase().includes(q) ||
        sc.rejectionCode.toLowerCase().includes(q),
    );
  }, [search]);
  return (
    <div>
      <div className="banner info" role="note">
        <span className="banner-icon"><Icon name="info" /></span>
        <span>
          <strong>SIMULATION — not on-chain proof.</strong> These scenarios replay the paymaster validation logic
          locally against scripted values. No real attack was executed, no UserOp was submitted, and no funds moved.
          A scenario showing “Rejected” demonstrates the contract rule, not a live prevention event.
        </span>
      </div>
      <div className="field" style={{ marginBottom: 14 }}>
        <label className="field-label" htmlFor="replay-search">Filter scenarios by title, goal, or rejection code</label>
        <input
          id="replay-search"
          className="input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="e.g. quota, replay, QUOTA_EXCEEDED…"
          spellCheck={false}
        />
        <p className="secondary" role="status" style={{ fontSize: 12.5, marginTop: 6 }}>
          {scenarios.length} of {ATTACK_SCENARIOS.length} scenario(s) shown.
        </p>
      </div>
      {scenarios.length === 0 ? (
        <EmptyState title="No scenarios match" body="Adjust the filter — every scenario is a local simulation, so nothing is hidden by filtering." />
      ) : (
        <div className="grid" style={{ gap: 16 }}>
          {scenarios.map((s) => (
            <ScenarioRunner key={s.id} scenario={s} demo={demo} />
          ))}
        </div>
      )}
    </div>
  );
}
