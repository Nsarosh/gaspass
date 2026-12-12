/** Screen — Reservation Monitor (Feature 2).
 *
 * Sponsorship reservation lifecycle: a UserOp's worst-case cost is
 * committed (reserve) before execution, validated against, then
 * reconciled at settlement against the ACTUAL settled cost
 * (actualGasCost + postOpGasReserveCost, Finding 1) with the
 * difference released. The screen is explicit about what is and is
 * NOT atomic: ERC-4337 validation is view-only, so no reservation is
 * created inside validation and "validation + inclusion" is never
 * atomic — an op that skips pre-reservation races exactly as before
 * (overshoot bounded by one maxSpendPerTx). Demo rows are invented
 * sample data labelled DEMO; live mode reports UNKNOWN (no
 * reservation contract deployed, no indexer) rather than invented
 * rows. */
import { useMemo, useState } from 'react';
import { NoQueryError, useLoad } from '../hooks';
import type { ReservationRecord, ReservationStatus } from '../adapter';
import { formatTimestamp, formatWeiShort, shortAddress, shortBytes32 } from '../format';
import { LIVE_OPS, explorerTxUrl, formatGwei, opAccounting } from '../data/liveEvidence';
import {
  Badge,
  Card,
  CardHead,
  EmptyState,
  ErrorCard,
  Icon,
  Pagination,
  Skeleton,
  Stat,
  Tooltip,
} from '../components/ui';
import { ProvenanceLine } from '../components/TrustStatus';
import type { ScreenProps } from './common';

const PAGE_SIZE = 5;

type StatusFilter = 'all' | ReservationStatus;

const STATUS_META: Record<ReservationStatus, { tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand'; label: string }> = {
  Pending: { tone: 'info', label: 'Pending' },
  Reserved: { tone: 'brand', label: 'Reserved' },
  Settled: { tone: 'success', label: 'Settled' },
  Released: { tone: 'neutral', label: 'Released' },
  Failed: { tone: 'danger', label: 'Failed' },
};

/** Lifecycle stages derived from a record's status. */
function lifecycleStages(record: ReservationRecord): {
  label: string;
  state: 'done' | 'failed' | 'current' | 'not-reached';
  note: string;
}[] {
  const settled = record.status === 'Settled';
  const released = record.status === 'Released';
  const failed = record.status === 'Failed';
  const terminal = settled || released || failed;
  return [
    {
      label: 'Reserved',
      state: 'done',
      note: `Worst-case cost ${formatWeiShort(record.reservedAmount)} committed by reserve() before execution.`,
    },
    {
      label: 'Validated',
      state: record.status === 'Pending' ? 'current' : 'done',
      note:
        record.status === 'Pending'
          ? 'Reserved but validation not yet confirmed by the reserver (markValidated).'
          : 'Validation confirmed — the op was admitted with this reservation counted against quota.',
    },
    {
      label: 'Included',
      state: terminal ? 'done' : 'not-reached',
      note: terminal
        ? 'The UserOp reached the EntryPoint (settled, released, or failed after inclusion).'
        : 'Not yet included — still awaiting the bundler / EntryPoint.',
    },
    {
      label: settled ? 'Settled' : released ? 'Released' : failed ? 'Failed' : 'Settled',
      state: settled ? 'done' : failed ? 'failed' : released ? 'done' : 'not-reached',
      note: settled
        ? `postOp reconciled: settled ${formatWeiShort(record.settledAmount)}, released ${formatWeiShort(record.releasedAmount)}${record.shortfall > 0n ? `, shortfall ${formatWeiShort(record.shortfall)}` : ''}.`
        : released
          ? 'Freed without settling (manual release or expiry sweep) — the sponsor was never charged.'
          : failed
            ? 'Will never settle — see the failure explanation below.'
            : 'Not settled yet.',
    },
  ];
}

function ReservationDetail({ record, demo }: { record: ReservationRecord; demo: boolean }) {
  const stages = lifecycleStages(record);
  return (
    <Card>
      <CardHead
        title={`Reservation ${shortBytes32(record.userOpHash)}`}
        sub={`User ${shortAddress(record.user)} · created ${formatTimestamp(record.createdAt)}`}
        right={<Badge tone={STATUS_META[record.status].tone}>{STATUS_META[record.status].label}</Badge>}
      />
      <div className="flow" role="list" aria-label="Reservation lifecycle">
        {stages.map((s) => (
          <div
            key={s.label}
            className={`flow-step state-${s.state}`}
            role="listitem"
          >
            <div className="flow-label">{s.label}</div>
            <div className="flow-value">
              {s.state === 'done' ? '✓ Done' : s.state === 'failed' ? '✗ Failed' : s.state === 'current' ? '● Current' : '— Not reached'}
            </div>
            <div className="secondary text-12 mt-2">
              {s.note}
            </div>
          </div>
        ))}
      </div>

      <div className="divider" />
      <h2 className="subhead-lg">Reserved vs settled</h2>
      <dl className="kv">
        <dt>
          Reserved (worst case){' '}
          <Tooltip text="Worst-case cost committed by reserve() before execution — the validation worst case (declared gas limits at maxFeePerGas, including the postOp gas reserve). This is what validation subtracts from other ops' available quota." />
        </dt>
        <dd className="num">
          {formatWeiShort(record.reservedAmount)}
          {demo ? <Badge tone="demo">DEMO</Badge> : null}
        </dd>
        <dt>
          Settled (actual){' '}
          <Tooltip text="What postOp actually charged: actualGasCost + postOpGasReserveCost (Finding 1). The EntryPoint charges the paymaster deposit for postOp gas but passes postOp a cost measured before postOp runs, so the reserve is what makes the settled figure complete." />
        </dt>
        <dd className="num">{record.status === 'Settled' ? formatWeiShort(record.settledAmount) : '—'}</dd>
        <dt>Released</dt>
        <dd className="num">{record.status === 'Settled' || record.status === 'Released' ? formatWeiShort(record.releasedAmount) : '—'}</dd>
        <dt>
          Shortfall{' '}
          <Tooltip text="Set only when the settled cost exceeded the reservation. The paymaster still settles the full cost — the shortfall is a monitoring signal that the reservation was too small, not a second charge." />
        </dt>
        <dd className="num">{record.shortfall > 0n ? formatWeiShort(record.shortfall) : '—'}</dd>
        <dt>Stream</dt>
        <dd>
          {record.streamId ? (
            <span className="mono">{shortBytes32(record.streamId)}</span>
          ) : (
            'Base only (no stream)'
          )}
          {record.streamCancelled ? (
            <>
              {' '}
              <Badge tone="danger">Cancelled</Badge>
            </>
          ) : null}
        </dd>
        <dt>Expires</dt>
        <dd>
          {formatTimestamp(record.expiresAt)}
          {record.expiredUnswept ? (
            <>
              {' '}
              <Badge tone="warning">Expired · unswept</Badge>
            </>
          ) : null}
        </dd>
      </dl>

      {(record.raceDetected || record.duplicateAttempt || record.settlementFailed || record.validatedWithoutReservation) ? (
        <>
          <div className="divider" />
          <h2 className="mb-3">Indicators</h2>
          <div className="row-flex">
            {record.raceDetected ? <Badge tone="warning">Race detected</Badge> : null}
            {record.duplicateAttempt ? <Badge tone="warning">Duplicate attempt rejected</Badge> : null}
            {record.settlementFailed ? <Badge tone="danger">Settlement failed</Badge> : null}
            {record.validatedWithoutReservation ? <Badge tone="warning">Validated without reservation</Badge> : null}
          </div>
          <p className="secondary text-125 mt-4">
            {record.raceDetected
              ? 'A validation-to-inclusion race was observed for this op (e.g. settled cost exceeded the reservation, or a concurrent op drained the same quota). '
              : ''}
            {record.duplicateAttempt
              ? 'A second reserve() for this hash reverted — one userOpHash can hold a reservation at most once, ever. '
              : ''}
            {record.settlementFailed
              ? 'Settlement did not complete for this reservation (e.g. the stream was cancelled mid-flight and postOp reverted instead of falling back to base). '
              : ''}
            {record.validatedWithoutReservation
              ? 'This UserOp was validated without a pre-reservation, so the residual race applies to it (overshoot bounded by one maxSpendPerTx).'
              : ''}
          </p>
        </>
      ) : null}

      {record.failureExplanation ? (
        <>
          <div className="divider" />
          <h2 className="mb-3">Why this reservation ended this way</h2>
          <p className="mt-0">{record.failureExplanation}</p>
        </>
      ) : null}
    </Card>
  );
}

export function Reservations({ adapter, query, refreshTick }: ScreenProps) {
  const demo = adapter.source === 'demo';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<'expiry' | 'reserved-desc' | 'settled-desc'>('expiry');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ReservationRecord | null>(null);

  const list = useLoad(
    () =>
      query.policyId
        ? adapter.listReservations(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above to list reservations.')),
    [adapter, query.policyId, refreshTick],
  );

  const stats = useMemo(() => {
    const items = list.data?.items ?? [];
    let committed = 0n;
    let settled = 0n;
    let released = 0n;
    const counts: Record<ReservationStatus, number> = {
      Pending: 0, Reserved: 0, Settled: 0, Released: 0, Failed: 0,
    };
    for (const r of items) {
      counts[r.status] += 1;
      if (r.status === 'Pending' || r.status === 'Reserved') committed += r.reservedAmount;
      if (r.status === 'Settled') settled += r.settledAmount;
      released += r.releasedAmount;
    }
    return { total: items.length, committed, settled, released, counts };
  }, [list.data]);

  const rows = useMemo(() => {
    const items = list.data?.items ?? [];
    const q = search.trim().toLowerCase();
    const filtered = items.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.userOpHash.toLowerCase().includes(q) ||
        r.user.toLowerCase().includes(q) ||
        (r.streamId ?? '').toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) =>
      sortKey === 'reserved-desc'
        ? (b.reservedAmount < a.reservedAmount ? -1 : b.reservedAmount > a.reservedAmount ? 1 : 0)
        : sortKey === 'settled-desc'
          ? (b.settledAmount < a.settledAmount ? -1 : b.settledAmount > a.settledAmount ? 1 : 0)
          : (a.expiresAt < b.expiresAt ? -1 : a.expiresAt > b.expiresAt ? 1 : 0),
    );
  }, [list.data, search, statusFilter, sortKey]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  return (
    <div className="route-screen">
      <div className="page-head">
        <h1>Reservation Monitor</h1>
        <p>Sponsorship reservations: worst-case quota committed before execution, reconciled at settlement.</p>
      </div>

      {demo ? (
        <div className="banner demo" role="note">
          <span className="banner-icon"><Icon name="alert" /></span>
          <span>
            <strong>DEMO DATA.</strong> The reservations below are invented sample rows for exercising the UI —
            they are not chain history. Amounts are illustrative, not measured.
          </span>
        </div>
      ) : null}

      <Card>
        <CardHead
          title="What reservations do — and do not — guarantee"
          sub="Read this before trusting any row below."
        />
        <p className="mt-0">
          A reservation commits a UserOp&apos;s <strong>worst-case cost before execution</strong>: the SDK (or the
          user) calls <code className="mono">reserve()</code> before the bundler simulates the op, and validation
          subtracts other ops&apos; reservations from the available quota — so two ops that <em>both</em>{' '}
          pre-reserve cannot both be admitted against the same quota.
        </p>
        <p>
          They do <strong>not</strong> make validation + inclusion atomic. ERC-4337 validation is{' '}
          <code className="mono">view</code>-only and cannot write state, so no reservation can be created inside
          validation. An op that <strong>skips pre-reservation races exactly as before</strong> (overshoot bounded
          by one <code className="mono">maxSpendPerTx</code>), and a reservation created after simulation arrives
          too late for that validation. Settlement reconciles: settled = actual gas cost + postOp gas reserve
          (Finding 1); the difference is released back to available quota.
        </p>
        <p className="mb-0">
          A <strong>cancelled stream never falls back to base sponsorship</strong>: if the stream is cancelled
          between validation and inclusion, <code className="mono">postOp</code> reverts (
          <code className="mono">StreamDebitFailed</code>) and the reservation stays Reserved until its expiry
          sweep frees it.
        </p>
      </Card>

      {/* Live evidence — dated verified reserve() calls (2026-12-11).
          Demo rows below are labelled DEMO; these five are measured. */}
      <Card className="section-gap">
        <CardHead
          title="Live reservations — dated verified record (2026-12-11)"
          sub="Each of the five verified live UserOps was preceded by a mined reserve() for its exact hash. Worst case 1,170,000 gwei each. Historical record, not a live feed."
        />
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th scope="col">Operation</th><th scope="col">reserve() tx</th><th scope="col" className="num-right">Block</th><th scope="col" className="num-right">Reserved</th><th scope="col" className="num-right">Settled</th><th scope="col" className="num-right">Released</th><th scope="col">Outcome</th></tr>
            </thead>
            <tbody>
              {LIVE_OPS.map((op) => {
                const a = opAccounting(op);
                return (
                  <tr key={op.tag}>
                    <td><strong>{op.tag}</strong><div className="muted text-12">{op.paymasterKind} paymaster</div></td>
                    <td className="mono">
                      <a href={explorerTxUrl(op.reserveTx.hash)} target="_blank" rel="noreferrer">
                        {shortAddress(op.reserveTx.hash)}
                      </a>
                    </td>
                    <td className="num">{op.reserveTx.block}</td>
                    <td className="num">{formatGwei(op.worstCaseGwei)}</td>
                    <td className="num">{a === null ? '—' : formatGwei(a.settledGwei)}</td>
                    <td className="num">{a === null ? '—' : formatGwei(a.releasedGwei)}</td>
                    <td>
                      {a === null ? (
                        <><Badge tone="warning">Reserved — never settled</Badge><div className="muted text-12 mt-1">Bundle tx reverted (AA95); freed by the expiry sweep, not by settlement.</div></>
                      ) : (
                        <><Badge tone="success">Settled</Badge><div className="muted text-12 mt-1">Settled + released = reserved (computed).</div></>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="section-gap">
        <Card>
          <CardHead
            title="Reservations for this policy"
            sub={
              list.data?.unavailableReason
                ? 'Reservation history unavailable in live mode.'
                : `${stats.total} reservation(s)${demo ? ' (demo)' : ''} · ${stats.counts.Pending} pending · ${stats.counts.Reserved} reserved · ${stats.counts.Settled} settled · ${stats.counts.Released} released · ${stats.counts.Failed} failed`
            }
          />
          <div className="kv-grid mb-7">
            <Stat label="Committed (active)" value={formatWeiShort(stats.committed)} sub="Pending + Reserved reservations" />
            <Stat label="Settled (actual)" value={formatWeiShort(stats.settled)} sub="Settled reservations" />
            <Stat label="Released" value={formatWeiShort(stats.released)} sub="Freed without settling + settled difference" />
            <Stat label="Expired · unswept" value={String((list.data?.items ?? []).filter((r) => r.expiredUnswept).length)} sub="Still counted against quota until swept" />
          </div>

          <div className="filter-bar">
            <div className="field">
              <label className="field-label" htmlFor="res-search">Search hash / user / stream</label>
              <input
                id="res-search"
                className="input"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="0x…"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="res-status">Status</label>
              <select
                id="res-status"
                className="input"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setPage(0);
                }}
              >
                <option value="all">All statuses</option>
                <option value="Pending">Pending</option>
                <option value="Reserved">Reserved</option>
                <option value="Settled">Settled</option>
                <option value="Released">Released</option>
                <option value="Failed">Failed</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="res-sort">Sort</label>
              <select id="res-sort" className="input" value={sortKey} onChange={(e) => { setSortKey(e.target.value as typeof sortKey); setPage(0); }}>
                <option value="expiry">Earliest expiry</option>
                <option value="reserved-desc">Largest reserved</option>
                <option value="settled-desc">Largest settled</option>
              </select>
            </div>
            {(search || statusFilter !== 'all') ? (
              <button type="button" className="btn" onClick={() => { setSearch(''); setStatusFilter('all'); setPage(0); }}>Clear filters</button>
            ) : null}
          </div>
          <ProvenanceLine provenance={list.data?.unavailableReason ? { kind: 'unavailable', reason: 'no reservation history feed in live mode' } : { kind: demo ? 'demo' : 'onchain', detail: demo ? 'sample reservation rows' : 'adapter reservation list' }} />

          {list.loading ? (
            <>
              <Skeleton height={16} width="90%" />
              <div className="spacer-h" />
              <Skeleton height={16} width="70%" />
              <div className="spacer-h" />
              <Skeleton height={16} width="80%" />
            </>
          ) : list.error ? (
            <ErrorCard error={list.error} onRetry={() => list.reload()} />
          ) : list.data?.unavailableReason ? (
            <EmptyState title="Reservation history unavailable" body={list.data.unavailableReason} />
          ) : rows.length === 0 ? (
            <EmptyState
              title="No reservations match"
              body="No reservations match the current search / filter for this policy. Broaden the search or pick a different status."
            />
          ) : (
            <>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">UserOp hash</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="num-right">Reserved</th>
                      <th scope="col" className="num-right">Settled</th>
                      <th scope="col" className="num-right">Released / shortfall</th>
                      <th scope="col">Stream</th>
                      <th scope="col">Indicators</th>
                      <th scope="col">Expires</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r) => (
                      <tr
                        key={r.userOpHash}
                        onClick={() => setSelected(selected?.userOpHash === r.userOpHash ? null : r)}
                        className="clickable"
                        title="Click for lifecycle detail"
                      >
                        <td className="mono">{shortBytes32(r.userOpHash)}</td>
                        <td>
                          <Badge tone={STATUS_META[r.status].tone}>{STATUS_META[r.status].label}</Badge>
                          {r.expiredUnswept ? (
                            <>
                              {' '}
                              <Badge tone="warning">Expired · unswept</Badge>
                            </>
                          ) : null}
                        </td>
                        <td className="num">{formatWeiShort(r.reservedAmount)}</td>
                        <td className="num">{r.status === 'Settled' ? formatWeiShort(r.settledAmount) : '—'}</td>
                        <td className="num">
                          {r.shortfall > 0n
                            ? `shortfall ${formatWeiShort(r.shortfall)}`
                            : r.releasedAmount > 0n
                              ? formatWeiShort(r.releasedAmount)
                              : '—'}
                        </td>
                        <td>
                          {r.streamId ? (
                            <span className="mono">{shortBytes32(r.streamId)}</span>
                          ) : (
                            '—'
                          )}
                          {r.streamCancelled ? (
                            <>
                              {' '}
                              <Badge tone="danger">Cancelled</Badge>
                            </>
                          ) : null}
                        </td>
                        <td>
                          {r.raceDetected ? <Badge tone="warning">Race</Badge> : null}{' '}
                          {r.duplicateAttempt ? <Badge tone="warning">Duplicate</Badge> : null}{' '}
                          {r.settlementFailed ? <Badge tone="danger">Settle failed</Badge> : null}
                          {!r.raceDetected && !r.duplicateAttempt && !r.settlementFailed ? '—' : null}
                        </td>
                        <td className="secondary">{formatTimestamp(r.expiresAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={safePage} pageCount={pageCount} onPage={setPage} />
            </>
          )}
        </Card>
      </div>

      {selected ? (
        <div className="section-gap">
          <ReservationDetail record={selected} demo={demo} />
        </div>
      ) : null}

      <div className="footer-note">
        Reconciliation invariant: settled + released == reserved (or reserved + shortfall == settled when the
        actual cost exceeded the reservation). Expired reservations still count against available quota until the
        permissionless <code className="mono">releaseExpired</code> sweep runs — availability is understated,
        never overstated. Full lifecycle and limits: ARCHITECTURE.md §2.6.
      </div>
    </div>
  );
}
