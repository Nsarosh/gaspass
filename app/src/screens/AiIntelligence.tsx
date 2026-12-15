/** Screen — AI Intelligence (AI Sponsorship Intelligence Suite, S3).
 *
 * AI Intelligence Overview + Attack Investigation + Copilot panel.
 *
 * What powers it (no rebuilt features, no new data sources):
 * - Adapter reads only: getSponsorIntelligence (budget/quota/stream/
 *   I1/defender/history/security events/detector section),
 *   getPolicy, getUtilizationSeries — the same seam every screen uses.
 * - Deterministic derivations in src/aiIntelligence.ts (transparent
 *   rules with evidence + confidence) and the Copilot engine in
 *   src/copilot.ts (explainability service + rejection reference).
 * - Live detector feed (src/detectorFeed.ts): bounded browser-local
 *   read-only eth_getLogs scan of the singleton paymaster plus unit/
 *   proof paymasters when configured, registry, defender, EntryPoint over a
 *   labelled block window, cursor-checkpointed in localStorage.
 *   Trend/forecast/findings derive from observed events only; an
 *   empty or failed scan renders UNKNOWN, never zero-as-live.
 *
 * Honesty: LIVE/DEMO labelled per evidence ref; historical/simulated
 * data is never presented as live (this screen shows none); missing
 * data is UNKNOWN with the reason; overall risk is never LOW while a
 * signal is unknown. Recommend-only: no sign/transfer/freeze/quota
 * change, no wallet surface.
 */
import { useMemo, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import { formatTimestamp, formatWei } from '../format';
import {
  Badge,
  Card,
  CardHead,
  EmptyState,
  ErrorCard,
  Icon,
  SkeletonCard,
  type BadgeTone,
} from '../components/ui';
import { ProvenanceLine } from '../components/TrustStatus';
import { CopilotPanel } from '../components/CopilotPanel';
import {
  buildIncidentReport,
  buildInvestigation,
  deriveAnomalies,
  deriveExhaustionForecast,
  deriveRiskSignals,
  deriveRiskTrend,
  overallRisk,
  type IntelligenceContext,
  type RiskLevel,
} from '../aiIntelligence';
import {
  deriveFeedFindings,
  loadLiveDetectorFeed,
  type DetectorFeedResult,
} from '../detectorFeed';
import { config } from '../config';
import type { ScreenProps } from './common';

const LEVEL_TONE: Record<RiskLevel, BadgeTone> = {
  low: 'success',
  elevated: 'warning',
  high: 'danger',
  critical: 'danger',
  unknown: 'neutral',
};

interface LoadedParts {
  ctx: IntelligenceContext;
  partialErrors: string[];
}

export function AiIntelligence({ adapter, query, refreshTick }: ScreenProps) {
  const [exportNote, setExportNote] = useState<string | null>(null);

  const loaded = useLoad<LoadedParts>(async () => {
    if (!query.policyId || !query.user) {
      throw new NoQueryError('Enter a valid policy ID and user address above.');
    }
    // Partial failure is preserved per-source: one failed read must
    // not blank the signals the other reads can still support, and
    // the failed source renders UNKNOWN with its error.
    const [intelR, policyR, utilR, feedR] = await Promise.allSettled([
      adapter.getSponsorIntelligence(query.policyId, query.user),
      adapter.getPolicy(query.policyId),
      adapter.getUtilizationSeries(query.policyId),
      // Live detector feed: bounded read-only eth_getLogs scan in this
      // browser (detectorFeed.ts). Demo never touches the network.
      adapter.source === 'live'
        ? loadLiveDetectorFeed(adapter.rpcUrl ? { ...config, rpcUrl: adapter.rpcUrl } : config)
        : Promise.resolve<DetectorFeedResult | null>(null),
    ]);
    const partialErrors: string[] = [];
    const errText = (r: PromiseRejectedResult) =>
      r.reason instanceof Error ? r.reason.message : String(r.reason);
    if (intelR.status === 'rejected') partialErrors.push(`Sponsor intelligence: ${errText(intelR)}`);
    if (policyR.status === 'rejected') partialErrors.push(`Policy inspection: ${errText(policyR)}`);
    if (utilR.status === 'rejected') partialErrors.push(`Utilization series: ${errText(utilR)}`);
    if (feedR.status === 'rejected') partialErrors.push(`Detector feed: ${errText(feedR)}`);
    return {
      partialErrors,
      ctx: {
        source: adapter.source,
        intel: intelR.status === 'fulfilled' ? intelR.value : null,
        policy: policyR.status === 'fulfilled' ? policyR.value : null,
        utilization: utilR.status === 'fulfilled' ? utilR.value : null,
        loadError: intelR.status === 'rejected' ? errText(intelR) : null,
        detectorFeed: feedR.status === 'fulfilled' ? feedR.value : null,
        partialErrors,
      },
    };
  }, [adapter, query.policyId, query.user, refreshTick]);

  const ctx: IntelligenceContext = useMemo(
    () =>
      loaded.data?.ctx ?? {
        source: adapter.source,
        intel: null,
        policy: null,
        utilization: null,
        loadError: loaded.error && !loaded.needsQuery ? loaded.error.message : null,
      },
    [loaded.data, adapter.source, loaded.error, loaded.needsQuery],
  );

  const signals = useMemo(() => deriveRiskSignals(ctx), [ctx]);
  const overall = useMemo(() => overallRisk([...signals]), [signals]);
  const anomalies = useMemo(() => deriveAnomalies(ctx), [ctx]);
  const trend = useMemo(() => deriveRiskTrend(ctx), [ctx]);
  const forecast = useMemo(() => deriveExhaustionForecast(ctx), [ctx]);
  const investigation = useMemo(() => buildInvestigation(ctx), [ctx]);
  const highRisk = anomalies.items.filter((a) => a.severity === 'critical');
  const feed = ctx.detectorFeed ?? null;
  const feedFindings = useMemo(() => deriveFeedFindings(feed), [feed]);
  // O(1) node-label lookup for edges (was a linear find per edge).
  const nodeLabelById = useMemo(
    () => new Map(investigation.nodes.map((n) => [n.id, n.label])),
    [investigation.nodes],
  );

  const exportReport = () => {
    const report = buildIncidentReport(ctx, investigation, signals, new Date().toISOString());
    const blob = new Blob([report], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gaspass-incident-report-${ctx.source}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Delayed revoke: synchronous revoke can cancel the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNote(
      'Incident report downloaded (Markdown). It contains only the loaded evidence, facts separated from hypotheses, and unavailable sources — verify hashes before acting.',
    );
  };

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Risk Signals <span className="badge ai">deterministic · no LLM</span></h1>
        <p>
          Deterministic risk signals, anomaly investigation, and an evidence-linked Copilot over
          the inspected policy/user — recommend-only, no LLM connected.
        </p>
      </div>

      <div className="banner" role="note">
        <span>
          <strong>How to read this screen.</strong> Every signal is a transparent rule over adapter data, with evidence and confidence shown.{' '}
          {adapter.source === 'demo'
            ? 'You are in the DEMO environment: values are labelled samples, not chain reads.'
            : 'You are in the LIVE environment: values are adapter chain reads from this refresh, and the detector feed below is a bounded browser-local read-only log scan (singleton plus unit/proof paymasters when configured, registry, defender, EntryPoint) over a labelled block window — no hosted backend or indexer.'}{' '}
          Sections without an observed source show UNKNOWN with the reason — never simulated,
          never zero-as-live. Nothing here signs, transfers,
          freezes, or changes quota.
        </span>
      </div>

      {loaded.loading ? (
        <div className="grid cols-4 section-gap" role="status" aria-label="Loading risk signals">
          <span className="sr-only">Loading risk signals…</span>
          <span aria-hidden="true"><SkeletonCard /></span>
          <span aria-hidden="true"><SkeletonCard /></span>
          <span aria-hidden="true"><SkeletonCard /></span>
          <span aria-hidden="true"><SkeletonCard /></span>
        </div>
      ) : loaded.needsQuery ? (
        <ErrorCard error={loaded.error as Error} onRetry={loaded.reload} />
      ) : (
        <>
          {loaded.data && loaded.data.partialErrors.length > 0 ? (
            <div className="banner danger section-gap" role="alert">
              <span>
                <strong>Some sources failed to load</strong> — affected signals show UNKNOWN
                instead of stale or invented values: {loaded.data.partialErrors.join(' · ')}
              </span>
            </div>
          ) : null}

          {/* ---- AI Intelligence Overview ---- */}
          <Card hero className="section-gap">
            <CardHead
              title="Risk overview"
              sub="Worst known signal wins; never LOW while a signal is UNKNOWN"
              right={<Badge tone={LEVEL_TONE[overall.level]}>{overall.level.toUpperCase()}</Badge>}
            />
            <p className="secondary" style={{ fontSize: 13.5, marginTop: 8 }}>{overall.summary}</p>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
              Confidence {overall.confidence.toUpperCase()} · {overall.knownCount} signal(s)
              derived, {overall.unknownCount} UNKNOWN · environment{' '}
              {adapter.source === 'demo' ? 'DEMO (sample data)' : 'LIVE (chain reads)'}
            </p>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
              Score basis (applies to every signal below): {overall.scoreBasis}.
              Confidence basis: confidence reflects evidence quantity/completeness
              only, not measured accuracy; confidence is capped at medium on DEMO
              data or partial source errors, with the reason shown per signal.
              Levels are documented threshold rules over the evidence shown per
              signal — not probabilities.
            </p>
            <div className="kv-grid" style={{ marginTop: 14 }}>
              {signals.map((sig) => (
                <div className="kv-cell" key={sig.id}>
                  <div className="kv-label">{sig.title}</div>
                  <div className="kv-value">
                    <Badge tone={LEVEL_TONE[sig.level]}>{sig.level.toUpperCase()}</Badge>
                  </div>
                  <div className="kv-sub">{sig.summary}</div>
                  <div className="kv-sub">
                    Confidence: {sig.confidence}
                    {sig.confidenceCapReason ? <> — {sig.confidenceCapReason}</> : null}
                  </div>
                  {sig.recommendation ? (
                    <div className="kv-sub">Recommendation: {sig.recommendation}</div>
                  ) : null}
                  <ProvenanceLine
                    provenance={
                      sig.unavailableReason
                        ? { kind: 'unavailable', reason: sig.unavailableReason }
                        : adapter.source === 'demo'
                          ? { kind: 'demo', detail: 'sample data — not observed on any chain' }
                          : { kind: 'onchain', detail: 'adapter reads this refresh' }
                    }
                  />
                </div>
              ))}
            </div>
          </Card>

          <div className="grid cols-2 section-gap">
            {/* Recent anomalies */}
            <Card>
              <CardHead
                title="Recent anomalies"
                sub="Warning/critical events, detector alerts, on-chain reverts — available window only"
                right={
                  <Badge tone={anomalies.unavailableReason ? 'neutral' : anomalies.items.length > 0 ? 'warning' : 'success'}>
                    {anomalies.unavailableReason ? 'UNKNOWN' : `${anomalies.items.length} ITEM(S)`}
                  </Badge>
                }
              />
              {anomalies.unavailableReason ? (
                <EmptyState
                  title="Anomaly sources unavailable"
                  body={`Unusual activity cannot be assessed: ${anomalies.unavailableReason}. Absence of a feed is not evidence of absence of attacks.`}
                />
              ) : anomalies.items.length === 0 ? (
                <EmptyState
                  title="No anomalies in the available window"
                  body={
                    anomalies.unavailableSources.length > 0
                      ? `Loaded sources are clean, but these were unavailable and are not cleared: ${anomalies.unavailableSources.join('; ')}.`
                      : 'No warning/critical events, detector alerts, or on-chain reverts in the loaded records.'
                  }
                />
              ) : (
                <ul className="list-plain">
                  {anomalies.items.slice(0, 8).map((a) => (
                    <li key={a.id}>
                      <div className="row-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
                        <Badge tone={a.severity === 'critical' ? 'danger' : 'warning'}>
                          {a.severity.toUpperCase()}
                        </Badge>
                        <Badge tone={a.source === 'demo' ? 'demo' : 'success'}>
                          {a.source === 'demo' ? 'DEMO' : 'LIVE'}
                        </Badge>
                        <strong style={{ fontSize: 13 }}>{a.title}</strong>
                        <span className="spacer" />
                        <span className="muted num" style={{ fontSize: 12 }}>
                          {formatTimestamp(a.timestamp)}
                        </span>
                      </div>
                      <div className="secondary" style={{ marginTop: 3, fontSize: 13 }}>
                        {a.detail}
                        {a.rejectionCode ? <> · <Badge tone="neutral">{a.rejectionCode}</Badge></> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {anomalies.unavailableSources.length > 0 && !anomalies.unavailableReason ? (
                <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                  Partial coverage — unavailable: {anomalies.unavailableSources.join('; ')}.
                </p>
              ) : null}
            </Card>

            {/* High-risk activity + forecast */}
            <div>
              <Card>
                <CardHead
                  title="High-risk activity"
                  sub="Critical-severity subset of the anomalies"
                  right={
                    <Badge tone={anomalies.unavailableReason ? 'neutral' : highRisk.length > 0 ? 'danger' : 'success'}>
                      {anomalies.unavailableReason ? 'UNKNOWN' : `${highRisk.length} CRITICAL`}
                    </Badge>
                  }
                />
                {anomalies.unavailableReason ? (
                  <EmptyState title="UNKNOWN" body="No anomaly source has data, so high-risk activity cannot be ruled in or out." />
                ) : highRisk.length === 0 ? (
                  <EmptyState title="No critical activity in the available window" body="Critical means on-chain reverts (sponsor charged) or critical events/alerts in the loaded records." />
                ) : (
                  <ul className="list-plain">
                    {highRisk.slice(0, 5).map((a) => (
                      <li key={a.id}>
                        <strong style={{ fontSize: 13 }}>{a.title}</strong>
                        <div className="secondary" style={{ fontSize: 13 }}>
                          {a.detail} · {formatTimestamp(a.timestamp)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="section-gap">
                <CardHead
                  title="Quota / budget exhaustion forecast"
                  sub="Linear estimate from the daily utilization series — method shown, never a promise"
                  right={
                    <Badge tone={forecast.available ? 'info' : 'neutral'}>
                      {forecast.available
                      ? forecast.estimatedDays !== undefined
                        ? `~${forecast.estimatedDays} DAY(S)`
                        : 'ESTIMATE'
                      : 'UNKNOWN'}
                    </Badge>
                  }
                />
                {forecast.available ? (
                  <>
                    <p className="secondary" style={{ fontSize: 13.5, marginTop: 8 }}>
                      {forecast.estimatedDays !== undefined ? (
                        <>Estimated <strong>~{forecast.estimatedDays} day(s)</strong> until the budget
                        available to the queried user is exhausted at the observed spend rate.</>
                      ) : (
                        <>Exhaustion estimate derived from observed settled spend (see method —
                        day conversion unavailable, so no day count is claimed).</>
                      )}
                    </p>
                    <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
                      {forecast.method} Confidence: {forecast.confidence}.
                    </p>
                    <ProvenanceLine provenance={{ kind: 'estimate', detail: 'linear projection of adapter series' }} />
                  </>
                ) : (
                  <>
                    <EmptyState
                      title="No forecast available"
                      body={forecast.unavailableReason ?? 'Insufficient data — no forecast is invented.'}
                    />
                    <ProvenanceLine
                      provenance={{ kind: 'unavailable', reason: forecast.unavailableReason ?? 'insufficient data' }}
                    />
                  </>
                )}
              </Card>
            </div>
          </div>

          {/* Risk trend */}
          <Card className="section-gap">
            <CardHead
              title="Risk trend"
              sub="Observed sponsor spend and failures — live detector-feed block buckets, or the adapter daily series in demo"
              right={
                <Badge tone={trend.available ? 'info' : 'neutral'}>
                  {trend.available ? `${trend.points.length} DAY(S)` : 'UNKNOWN'}
                </Badge>
              }
            />
            {!trend.available ? (
              <EmptyState
                title="Trend unavailable"
                body={trend.unavailableReason ?? 'No utilization series — trend direction is not guessed.'}
              />
            ) : (
              <>
                <p className="secondary" style={{ fontSize: 13.5, marginTop: 8 }}>{trend.direction}</p>
                <div className="table-scroll" style={{ marginTop: 10 }}>
                  <table className="table-compact">
                    <caption className="muted" style={{ textAlign: 'left', fontSize: 12.5 }}>
                      {adapter.source === 'demo' ? 'Daily utilization (DEMO sample series)' : 'Live detector-feed buckets (observed events only)'}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">{adapter.source === 'demo' ? 'Date' : 'Block bucket'}</th>
                        <th scope="col" className="num-right">Sponsor spend</th>
                        <th scope="col" className="num-right">{adapter.source === 'demo' ? 'Tx' : 'Settled'}</th>
                        <th scope="col" className="num-right">{adapter.source === 'demo' ? 'Rejected' : 'Failed+fallback'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trend.points.map((p) => (
                        <tr key={p.date}>
                          <td className="num">{p.date}</td>
                          <td className="num">{formatWei(p.spentWei)}</td>
                          <td className="num">{p.txCount}</td>
                          <td className="num">{p.rejectedCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          {/* ---- Live detector feed ---- */}
          <Card className="section-gap">
            <CardHead
              title="Live detector feed"
              sub="Bounded read-only eth_getLogs scan in this browser — singleton plus unit/proof paymasters when configured, registry, defender, EntryPoint (schema ai-intelligence/1, advisory only)"
              right={
                <Badge tone={feed?.status === 'live' ? 'success' : 'neutral'}>
                  {adapter.source === 'demo' ? 'DEMO — NOT SCANNED' : feed?.status === 'live' ? 'LIVE' : 'UNKNOWN'}
                </Badge>
              }
            />
            {adapter.source === 'demo' ? (
              <EmptyState
                title="Detector feed not scanned in demo"
                body="Demo never touches the network. Switch to LIVE to scan the deployed contracts' events over a bounded block window; demo detector rows elsewhere on this screen are labelled samples."
              />
            ) : !feed || feed.status !== 'live' || !feed.window ? (
              <>
                <EmptyState
                  title="Detector feed UNKNOWN"
                  body={feed?.unavailableReason ?? 'Feed not loaded yet — no trend, forecast, or alert claim is made from it.'}
                />
                {feed && feed.partialErrors.length > 0 ? (
                  <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                    Partial gaps: {feed.partialErrors.join('; ')}.
                  </p>
                ) : null}
                <ProvenanceLine
                  provenance={{ kind: 'unavailable', reason: feed?.unavailableReason ?? 'detector feed not loaded' }}
                />
              </>
            ) : (
              <>
                <p className="secondary" style={{ fontSize: 13.5, marginTop: 8 }}>
                  Observed window <strong className="num">blocks {feed.window.fromBlock.toString()}–{feed.window.toBlock.toString()}</strong>{' '}
                  · {feed.counts.total} event(s): {feed.counts.settled} settled, {feed.counts.failed} failed,{' '}
                  {feed.counts.fallback} fallback, {feed.counts.security} security · {feed.window.queries} log
                  queries (≤999 blocks each)
                  {feed.window.cachedBlocks > 0n
                    ? ` · ${feed.window.cachedBlocks.toString()} block(s) from local cursor checkpoint`
                    : ''}
                  {feed.rpcHost ? ` · RPC ${feed.rpcHost}` : ''}. Trend and forecast above derive from
                  these observed events only.
                </p>
                {feed.partialErrors.length > 0 ? (
                  <p className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
                    Partial gaps (named, not hidden): {feed.partialErrors.join('; ')}.
                  </p>
                ) : null}
                {feedFindings.length > 0 ? (
                  <ul className="list-plain" style={{ marginTop: 10 }} aria-label="Detector feed findings">
                    {feedFindings.map((f) => (
                      <li key={f.id}>
                        <Badge tone={f.severity === 'critical' ? 'danger' : 'warning'}>
                          {f.severity.toUpperCase()}
                        </Badge>{' '}
                        <Badge tone="neutral">{f.claimType.toUpperCase()}</Badge>{' '}
                        <strong style={{ fontSize: 13 }}>{f.title}</strong>
                        <div className="secondary" style={{ fontSize: 13 }}>{f.explanation}</div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="secondary" style={{ fontSize: 13, marginTop: 10 }}>
                    No attack-pattern finding is supported by the observed events; none is invented.
                  </p>
                )}
                <h3 className="subhead" style={{ marginTop: 14 }}>Most recent observed events (provenance)</h3>
                <ul className="list-plain">
                  {[...feed.events].slice(-8).reverse().map((e) => (
                    <li key={e.id} className="secondary num" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>
                      <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warning' ? 'warning' : 'info'}>
                        {e.severity.toUpperCase()}
                      </Badge>{' '}
                      <strong>{e.name}</strong> · block {e.blockNumber.toString()} · tx{' '}
                      {e.txHash ? `${e.txHash.slice(0, 18)}…` : 'UNKNOWN'} · log {e.logIndex ?? 'UNKNOWN'} ·{' '}
                      {e.contractLabel} {e.emitter.slice(0, 10)}…
                      {e.gasCostWei !== null ? ` · cost ${formatWei(e.gasCostWei)}` : ''}
                      {e.timestamp !== null ? ` · ${formatTimestamp(e.timestamp)}` : ' · timestamp UNKNOWN'}
                    </li>
                  ))}
                </ul>
                <ProvenanceLine
                  provenance={{
                    kind: 'onchain',
                    detail: `detector feed scan, blocks ${feed.window.fromBlock.toString()}–${feed.window.toBlock.toString()}`,
                  }}
                />
              </>
            )}
          </Card>

          {/* ---- Attack Investigation ---- */}
          <Card className="section-gap">
            <CardHead
              title="Attack investigation"
              sub="Related-event graph, timeline, evidence — facts separated from hypotheses"
              right={
                <button type="button" className="btn sm" onClick={exportReport}>
                  <Icon name="download" size={14} /> Export incident report
                </button>
              }
            />
            {exportNote ? (
              <p className="secondary" role="status" style={{ fontSize: 13, marginTop: 8 }}>
                {exportNote}
              </p>
            ) : null}
            {!investigation.available ? (
              <EmptyState
                title="Nothing to investigate in this environment"
                body={
                  investigation.unavailableReason ??
                  'No history, security-event, or detector source has data — no incident is fabricated.'
                }
              />
            ) : (
              <>
                <div className="grid cols-2" style={{ marginTop: 12 }}>
                  <div>
                    <h3 className="subhead">Related entities</h3>
                    <ul className="list-plain" aria-label="Investigation graph nodes">
                      {investigation.nodes.map((n) => (
                        <li key={n.id}>
                          <Badge tone="neutral">{n.kind.toUpperCase()}</Badge>{' '}
                          <strong className="num" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
                            {n.label}
                          </strong>
                          <div className="secondary num" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>
                            {n.detail}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <h3 className="subhead" style={{ marginTop: 14 }}>Relations</h3>
                    <ul className="list-plain" aria-label="Investigation graph edges">
                      {investigation.edges.map((e, i) => {
                        const from = nodeLabelById.get(e.from) ?? e.from;
                        const to = nodeLabelById.get(e.to) ?? e.to;
                        return (
                          <li key={i} className="secondary num" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>
                            {from} <em>{e.relation}</em> {to}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  <div>
                    <h3 className="subhead">Chronological timeline</h3>
                    {investigation.timeline.length === 0 ? (
                      <EmptyState title="No timeline entries" body="Loaded sources contain no timestamped records." />
                    ) : (
                      <ol className="timeline">
                        {investigation.timeline.map((t, i) => (
                          <li key={i} className="timeline-item">
                            <div className="row-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
                              <Badge tone={t.severity === 'critical' ? 'danger' : t.severity === 'warning' ? 'warning' : 'info'}>
                                {t.severity.toUpperCase()}
                              </Badge>
                              <Badge tone={t.source === 'demo' ? 'demo' : 'success'}>
                                {t.source === 'demo' ? 'DEMO' : 'LIVE'}
                              </Badge>
                              <strong style={{ fontSize: 13 }}>{t.label}</strong>
                              <span className="spacer" />
                              <span className="muted num" style={{ fontSize: 12 }}>
                                {formatTimestamp(t.timestamp)}
                              </span>
                            </div>
                            <div className="secondary num" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>
                              {t.detail}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>

                <div className="grid cols-2" style={{ marginTop: 14 }}>
                  <div>
                    <h3 className="subhead">Facts (supported by loaded records)</h3>
                    {investigation.facts.length === 0 ? (
                      <p className="secondary" style={{ fontSize: 13.5 }}>None — no records were available.</p>
                    ) : (
                      <ul className="list-plain">
                        {investigation.facts.map((f, i) => (
                          <li key={i} className="secondary" style={{ fontSize: 13.5 }}>{f}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="subhead">Hypotheses (not established)</h3>
                    {investigation.hypotheses.length === 0 ? (
                      <p className="secondary" style={{ fontSize: 13.5 }}>None.</p>
                    ) : (
                      <ul className="list-plain">
                        {investigation.hypotheses.map((h, i) => (
                          <li key={i} className="secondary" style={{ fontSize: 13.5 }}>{h}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {investigation.evidence.length > 0 ? (
                  <div style={{ marginTop: 12 }}>
                    <h3 className="subhead">Evidence panel</h3>
                    <ul className="list-plain">
                      {investigation.evidence.map((ev, i) => (
                        <li key={i} className="secondary" style={{ fontSize: 13 }}>
                          <Badge tone={ev.source === 'demo' ? 'demo' : ev.source === 'live' ? 'success' : 'neutral'}>
                            {ev.source.toUpperCase()}
                          </Badge>{' '}
                          <strong>{ev.label}</strong> — {ev.detail}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {investigation.truncated &&
                investigation.truncated.nodesOmitted +
                  investigation.truncated.edgesOmitted +
                  investigation.truncated.timelineOmitted >
                  0 ? (
                  <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                    View truncated for bounded rendering: {investigation.truncated.nodesOmitted}{' '}
                    node(s), {investigation.truncated.edgesOmitted} relation(s),{' '}
                    {investigation.truncated.timelineOmitted} timeline entr(ies) omitted;
                    facts above cover the full loaded window.
                  </p>
                ) : null}
                {investigation.unavailableSources.length > 0 ? (
                  <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
                    Unavailable sources (not cleared, not invented):{' '}
                    {investigation.unavailableSources.join('; ')}.
                  </p>
                ) : null}
              </>
            )}
          </Card>

          {/* ---- Copilot ---- */}
          <div className="section-gap">
            <CopilotPanel
              key={`${adapter.source}:${query.policyId ?? ''}:${query.user ?? ''}`}
              context={ctx}
              contextLoading={loaded.loading}
              contextError={
                loaded.data && loaded.data.partialErrors.length > 0
                  ? loaded.data.partialErrors.join(' · ')
                  : null
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
