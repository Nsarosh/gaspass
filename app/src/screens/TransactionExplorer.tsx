/** Screen F — Transaction Explorer.
 *
 * UserOperation lifecycle (submitted → validated → included → settled)
 * with validation gas and postOp gas reporting. Preflight and on-chain
 * rejections are kept strictly apart — a preflight rejection never
 * appears as an on-chain one, and the sponsor cost is 0 for preflight
 * rejections. Gas numbers carry their source: demo rows carry
 * illustrative DEMO values; live lookups report null for validation /
 * postOp gas because the split is not observable from EntryPoint logs
 * (see the adapter's GAS_NOT_OBSERVABLE note). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { isHex } from 'viem';
import { NoQueryError, useLoad } from '../hooks';
import type { TransactionRecord, TransactionStatus } from '../adapter';
import { formatGas, formatTimestamp, formatWeiShort, shortAddress, shortBytes32 } from '../format';
import {
  Badge,
  Card,
  CardHead,
  CopyButton,
  EditorialHead,
  EmptyState,
  ErrorCard,
  Icon,
  Pagination,
  Skeleton,
  Tooltip,
} from '../components/ui';
import { REJECTION_REASONS } from '../rejections';
import { TX_HASH_PREFILL_EVENT, consumeTxLookupPrefill } from '../txLookupPrefill';
import { explainRejectionCode } from '../quotaExplainability';
import { QuotaExplanationPanel } from '../components/QuotaExplanation';
import { ProvenanceLine } from '../components/TrustStatus';
import {
  ColumnPicker, RankCell, SortableTh, TableToolbar, UnitToggle, UnknownCell,
  formatAmountWei, useAmountUnit, usePersistedColumns, type ColumnDef,
} from '../components/dataTable';

const TX_COLUMNS: ColumnDef[] = [
  { id: 'rank', label: '#', locked: true },
  { id: 'hash', label: 'UserOp hash', locked: true },
  { id: 'sender', label: 'Sender' },
  { id: 'status', label: 'Status' },
  { id: 'validation', label: 'Validation gas' },
  { id: 'postop', label: 'postOp gas' },
  { id: 'cost', label: 'Sponsor cost', locked: true },
  { id: 'rejection', label: 'Rejection' },
  { id: 'time', label: 'Time' },
  { id: 'details', label: 'Details', locked: true },
];
const TX_SORT_CAPTION: Record<SortKey, string> = {
  newest: 'Sorted by time, newest first',
  oldest: 'Sorted by time, oldest first',
  'cost-desc': 'Sorted by sponsor cost, descending',
  'cost-asc': 'Sorted by sponsor cost, ascending',
};
import type { ScreenProps } from './common';

const PAGE_SIZE = 5;

type StatusFilter = 'all' | TransactionStatus;
type SortKey = 'newest' | 'oldest' | 'cost-desc' | 'cost-asc';

const STATUS_META: Record<TransactionStatus, { tone: 'success' | 'warning' | 'danger'; label: string }> = {
  included: { tone: 'success', label: 'Included' },
  'rejected-preflight': { tone: 'warning', label: 'Rejected · preflight' },
  'rejected-onchain': { tone: 'danger', label: 'Rejected · on-chain' },
  reverted: { tone: 'danger', label: 'Reverted · on-chain' },
};

/** Lifecycle stage states derived from a record's status. */
function lifecycleStages(record: TransactionRecord): {
  label: string;
  state: 'done' | 'failed' | 'not-reached' | 'unknown';
  note: string;
}[] {
  const preflight = record.status === 'rejected-preflight';
  const onchainReverted = record.status === 'rejected-onchain' || record.status === 'reverted';
  // 8.5.84 (S3): settlement mode is only ever the recorded
  // SpendSettled mode. Previously it was inferred from the UserOp
  // outcome (included -> opSucceeded), presenting an unobserved
  // postOp mode as fact; and a missing/failed settlement lookup
  // rendered the Settled stage "Done".
  const settledMode = record.settlementMode;
  return [
    {
      label: 'Submitted',
      state: 'done',
      note: preflight
        ? 'Received by the bundler / preflight check — never sent on-chain.'
        : 'UserOp hash issued by the bundler.',
    },
    {
      label: 'Validated',
      state: preflight ? 'failed' : 'done',
      note: preflight
        ? `Refused by validatePaymasterUserOp${record.rejectionCode ? ` (${record.rejectionCode})` : ''} — never validated on-chain.`
        : 'Passed validatePaymasterUserOp and EntryPoint validation.',
    },
    {
      label: 'Included',
      state: preflight ? 'not-reached' : 'done',
      note: preflight
        ? 'Never included — no UserOperationEvent exists.'
        : onchainReverted
          ? 'Included, but the inner call reverted (UserOperationEvent success=false).'
          : 'Included and executed successfully.',
    },
    {
      label: 'Settled',
      state: preflight
        ? 'not-reached'
        : record.settlementFound === true
          ? 'done'
          : record.settlementFound === false
            ? 'failed'
            : 'unknown',
      note: preflight
        ? 'No settlement — postOp never ran.'
        : record.settlementFound === true
          ? `postOp settled (mode: ${settledMode ?? 'unknown'}). Stream/base split comes from the SpendSettled event.`
          : record.settlementFound === false
            ? 'No SpendSettled event found for this hash — settlement unconfirmed.'
            : 'Settlement not recorded for this row (or the settlement lookup failed) — unknown, not assumed settled.',
    },
  ];
}

function GasCell({ value, demo }: { value: bigint | null; demo: boolean }) {
  if (value === null) {
    return (
      <span className="secondary">
        Not available{' '}
        <Tooltip text="Actual validation / postOp gas are not separately observable from EntryPoint logs — only the declared limits (in the UserOp / bundler receipt) and the totals. Shown as “not available”, never estimated." />
      </span>
    );
  }
  return (
    <span className="num">
      {formatGas(value)}
      {demo ? <Badge tone="demo">DEMO</Badge> : null}
    </span>
  );
}

function TransactionDetail({ record, demo }: { record: TransactionRecord; demo: boolean }) {
  const stages = lifecycleStages(record);
  const reason = record.rejectionCode
    ? REJECTION_REASONS.find((r) => r.code === record.rejectionCode)
    : undefined;
  return (
    <Card variant="cinematic">
      <CardHead
        eyebrow="UserOperation detail"
        title={`UserOp ${shortBytes32(record.userOpHash)}`}
        sub={`Sender ${shortAddress(record.sender)} · ${formatTimestamp(record.timestamp)}`}
        right={<CopyButton value={record.userOpHash} label="Copy hash" />}
      />
      <div className="flow" role="list" aria-label="UserOperation lifecycle">
        {stages.map((s) => (
          <div
            key={s.label}
            className={`flow-step state-${s.state}`}
            role="listitem"
          >
            <div className="flow-label">{s.label}</div>
            <div className="flow-value">
              {s.state === 'done' ? '✓ Done' : s.state === 'failed' ? '✗ Failed' : s.state === 'unknown' ? '? Unknown' : '— Not reached'}
            </div>
            <div className="secondary text-12 mt-2">
              {s.note}
            </div>
          </div>
        ))}
      </div>

      <div className="divider" />
      <h2 className="subhead-lg">Gas &amp; sponsor cost</h2>
      <dl className="kv">
        <dt>
          Validation gas{' '}
          <Tooltip text="Gas used in account + paymaster validation. Source: the UserOp declared limits and the EntryPoint totals — the split itself is only observable via a bundler receipt." />
        </dt>
        <dd>
          <GasCell value={record.validationGas} demo={demo} />
        </dd>
        <dt>
          postOp gas{' '}
          <Tooltip text="Gas used in postOp settlement. Source: SpendSettled event (settlement actualGasCost) vs the UserOperationEvent actualGasCost — the difference is postOp gas plus trailing EntryPoint overhead." />
        </dt>
        <dd>
          <GasCell value={record.postOpGas} demo={demo} />
        </dd>
        <dt>
          postOp gas reserve{' '}
          <Tooltip text="Conservative postOp gas reserve charged to the ledgers with this settlement (Finding 1). The settled sponsor cost is the settlement actualGasCost plus this reserve. Not recorded for preflight rejections or rows without a SpendSettled event." />
        </dt>
        <dd className="num">
          {record.postOpGasReserveCost !== undefined ? formatWeiShort(record.postOpGasReserveCost) : '—'}
        </dd>
        <dt>
          Total sponsor cost{' '}
          <Tooltip text="What the sponsor was charged. When a SpendSettled event was found this is the reserve-inclusive settled cost (settlement actualGasCost + postOpGasReserveCost); otherwise the UserOperationEvent total. On Pharos this is the limit-based charge: the full declared gas limit at the UserOp gas price — for successful AND reverted UserOps alike." />
        </dt>
        <dd className="num">{formatWeiShort(record.totalCostWei)}</dd>
        <dt>Settlement</dt>
        <dd>
          {record.settlementFound === true
            ? record.settlementMode
              ? `SpendSettled · mode ${record.settlementMode}`
              : 'SpendSettled found · mode unknown'
            : record.settlementFound === false
              ? 'No SpendSettled event found'
              : record.status === 'rejected-preflight'
                ? 'No settlement — rejected preflight'
                : 'Settlement unknown — not recorded for this row or lookup failed'}
        </dd>
      </dl>
      {record.gasNote ? (
        <p className="secondary text-125 mt-5">
          {record.gasNote}
        </p>
      ) : null}

      {record.rejectionCode ? (
        <>
          <div className="divider" />
          <h2 className="mb-3">Rejection</h2>
          <div className="row-flex">
            <Badge tone={record.status === 'rejected-preflight' ? 'warning' : 'danger'}>
              {record.status === 'rejected-preflight' ? 'Preflight rejection' : 'On-chain rejection'}
            </Badge>
            <code className="mono">{record.rejectionCode}</code>
          </div>
          <p className="mt-4">{reason?.description ?? record.rejectionReason ?? 'No further detail.'}</p>
          <QuotaExplanationPanel
            explanation={explainRejectionCode(record.rejectionCode, {
              reason: record.rejectionReason,
              source: demo ? 'demo' : 'onchain',
              window: { nowSeconds: record.timestamp },
            })}
          />
          {reason ? (
            <p className="secondary text-125 mt-3">
              Source: {reason.source}
              {reason.validationStep ? ` · validation step ${reason.validationStep}` : ''}
              {record.status === 'rejected-preflight'
                ? ' · Sponsor charged 0 — the UserOp was never included.'
                : ' · Sponsor WAS charged for gas up to the revert.'}
            </p>
          ) : null}
        </>
      ) : (
        <p className="secondary text-125 mt-5">
          {record.status === 'included'
            ? 'No rejection — this UserOp was sponsored and executed successfully.'
            : record.status === 'reverted'
              ? 'No paymaster rejection code — this UserOp was included but its inner call reverted; the sponsor was charged for gas up to the revert.'
              : 'No rejection code was recorded for this UserOp.'}
        </p>
      )}
    </Card>
  );
}

export function TransactionExplorer({ adapter, query, refreshTick }: ScreenProps) {
  const demo = adapter.source === 'demo';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [page, setPage] = useState(0);
  const [unit, setUnit] = useAmountUnit();
  const txCols = usePersistedColumns('transactions', TX_COLUMNS);
  // Selected row / lookup result are keyed to the inspected policy +
  // environment (bughunt S2): a row selected under policy A must not
  // stay open under policy B's heading after a query-bar edit.
  const ctxKey = `${adapter.source}:${query.policyId ?? ''}`;
  const [selectedState, setSelectedState] = useState<{ key: string; record: TransactionRecord } | null>(null);
  const selected = selectedState?.key === ctxKey ? selectedState.record : null;
  const setSelected = (r: TransactionRecord | null) =>
    setSelectedState(r === null ? null : { key: ctxKey, record: r });
  const [lookupStateRaw, setLookupStateRaw] = useState<{
    key: string;
    state: 'idle' | 'loading' | 'done' | 'error' | 'not-found';
    record: TransactionRecord | null;
    error: string | null;
    hash: string;
  }>({ key: '', state: 'idle', record: null, error: null, hash: '' });
  const lookupState = lookupStateRaw.key === ctxKey ? lookupStateRaw.state : 'idle';
  const lookup = lookupStateRaw.key === ctxKey ? lookupStateRaw.record : null;
  const lookupError = lookupStateRaw.key === ctxKey ? lookupStateRaw.error : null;
  // Monotonic lookup sequence: a slower earlier lookup must never
  // overwrite a newer one's result (bughunt S2 race).
  const lookupSeq = useRef(0);
  const [hashInput, setHashInput] = useState('');
  const [hashError, setHashError] = useState<string | null>(null);
  // Prefill from the global search or an Overview "Look up by hash" link
  // (sessionStorage handoff, consumed once). The lookup itself still runs
  // only when the user presses "Look up" — a prefilled hash is never
  // presented as a found UserOp until the adapter answers. The event
  // listener covers searching a hash while already on this screen: no
  // remount happens then, so a mount-only consume dropped the request.
  useEffect(() => {
    const consume = (focusField: boolean) => {
      const prefill = consumeTxLookupPrefill();
      if (!prefill) return;
      setHashInput(prefill);
      setHashError(null);
      // A new prefilled hash invalidates any earlier lookup verdict and
      // supersedes an in-flight lookup (bughunt S2).
      lookupSeq.current += 1;
      setLookupStateRaw({ key: ctxKey, state: 'idle', record: null, error: null, hash: '' });
      if (focusField) {
        const field = document.getElementById('tx-hash');
        field?.scrollIntoView({ block: 'center' });
        field?.focus({ preventScroll: true });
      }
    };
    consume(false);
    const onPrefill = () => consume(true);
    window.addEventListener(TX_HASH_PREFILL_EVENT, onPrefill);
    // Overview hand-off sites dispatch the legacy event name.
    window.addEventListener('gaspass-tx-hash-prefill', onPrefill);
    return () => {
      window.removeEventListener(TX_HASH_PREFILL_EVENT, onPrefill);
      window.removeEventListener('gaspass-tx-hash-prefill', onPrefill);
    };
  }, [ctxKey]);

  const list = useLoad(
    () =>
      query.policyId
        ? adapter.listTransactions(query.policyId)
        : Promise.reject(new NoQueryError('Enter a valid policy ID above to list transactions.')),
    [adapter, query.policyId, refreshTick],
  );

  const rows = useMemo(() => {
    const items = list.data?.items ?? [];
    const q = search.trim().toLowerCase();
    const filtered = items.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.userOpHash.toLowerCase().includes(q) ||
        t.sender.toLowerCase().includes(q) ||
        (t.rejectionCode ?? '').toLowerCase().includes(q)
      );
    });
    // Exact BigInt comparison (8.5.84, S3): Number(bigint difference)
    // loses ordering precision once costs differ by more than 2^53 wei.
    const cmp = (x: bigint, y: bigint) => (x < y ? -1 : x > y ? 1 : 0);
    const sorted = [...filtered].sort((a, b) => {
      if (sortKey === 'newest') return cmp(b.timestamp, a.timestamp);
      if (sortKey === 'oldest') return cmp(a.timestamp, b.timestamp);
      if (sortKey === 'cost-desc') return cmp(b.totalCostWei, a.totalCostWei);
      return cmp(a.totalCostWei, b.totalCostWei);
    });
    return sorted;
  }, [list.data, search, statusFilter, sortKey]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  async function runLookup() {
    const h = hashInput.trim();
    if (!isHex(h) || h.length !== 66) {
      setHashError('Must be a 32-byte hex UserOp hash (0x + 64 hex chars).');
      return;
    }
    setHashError(null);
    const seq = ++lookupSeq.current;
    const key = ctxKey;
    setLookupStateRaw({ key, state: 'loading', record: null, error: null, hash: h });
    try {
      const rec = await adapter.getTransactionByHash(h as `0x${string}`);
      if (lookupSeq.current !== seq) return; // superseded by a newer lookup
      setLookupStateRaw({ key, state: rec ? 'done' : 'not-found', record: rec, error: null, hash: h });
    } catch (err) {
      if (lookupSeq.current !== seq) return;
      setLookupStateRaw({
        key, state: 'error', record: null,
        error: err instanceof Error ? err.message : String(err), hash: h,
      });
    }
  }

  return (
    <div className="route-screen">
      <EditorialHead
        index="01"
        eyebrow="UserOperations"
        title="Transaction Explorer"
        lede="UserOperations, sponsor cost, and rejection reasons — preflight and on-chain rejections kept apart."
      />

      {demo ? (
        <div className="banner demo" role="note">
          <span className="banner-icon"><Icon name="alert" /></span>
          <span>
            <strong>DEMO DATA.</strong> The transactions below are invented sample rows for exercising the UI —
            they are not chain history. Gas figures on demo rows are illustrative, not measured.
          </span>
        </div>
      ) : null}

      <Card>
        <CardHead index="01" eyebrow="Point lookup" title="Look up one UserOperation" sub="Point lookup by hash — EntryPoint UserOperationEvent + paymaster SpendSettled logs." />
        <form
          className="field-row"
          onSubmit={(e) => { e.preventDefault(); void runLookup(); }}
        >
          <div className="field">
            <label className="field-label" htmlFor="tx-hash">UserOp hash</label>
            <input
              id="tx-hash"
              className="input mono"
              value={hashInput}
              onChange={(e) => {
                setHashInput(e.target.value);
                setHashError(null);
                // Editing the hash invalidates the previous verdict:
                // a "not found"/detail for hash A must not sit under
                // hash B in the field (bughunt S2).
                if (lookupStateRaw.hash && e.target.value.trim().toLowerCase() !== lookupStateRaw.hash.toLowerCase()) {
                  lookupSeq.current += 1;
                  setLookupStateRaw({ key: ctxKey, state: 'idle', record: null, error: null, hash: '' });
                }
              }}
              placeholder="0x… (64 hex chars)"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              aria-invalid={hashError ? true : undefined}
              aria-describedby={hashError ? 'tx-hash-error' : undefined}
            />
            {hashError ? <div className="inline-error" id="tx-hash-error" role="alert">{hashError}</div> : null}
          </div>
          <button type="submit" className="btn primary" disabled={lookupState === 'loading'}>
            <Icon name="search" size={14} /> {lookupState === 'loading' ? 'Looking up…' : 'Look up'}
          </button>
          {demo && list.data?.items[0] ? (
            <button
              type="button"
              className="btn"
              onClick={() => { setHashInput(list.data?.items[0]?.userOpHash ?? ''); setHashError(null); lookupSeq.current += 1; setLookupStateRaw({ key: ctxKey, state: 'idle', record: null, error: null, hash: '' }); }}
              title="Fill in the first demo UserOp hash"
            >
              Use a demo hash
            </button>
          ) : null}
        </form>
        {lookupState === 'not-found' ? (
          <EmptyState
            title="No UserOperation found for this hash"
            body="No UserOperationEvent exists for this hash in the scanned range. The UserOp may never have been submitted, may have been dropped by the bundler, or may be outside the scanned range."
          />
        ) : null}
        {lookupState === 'error' ? <ErrorCard error={new Error(lookupError ?? 'Lookup failed.')} /> : null}
      </Card>

      {lookupState === 'done' && lookup ? (
        <div className="section-gap">
          <TransactionDetail record={lookup} demo={demo} />
        </div>
      ) : null}

      <div className="section-gap">
        <Card>
          <CardHead
            index="02"
            eyebrow="History"
            title="Transactions for this policy"
            sub={
              list.data?.unavailableReason
                ? 'History unavailable in live mode — no indexer is configured.'
                : `${rows.length} row(s)${demo ? ' (demo)' : ''}`
            }
          />
          <div className="filter-bar">
            <div className="field">
              <label className="field-label" htmlFor="tx-search">Search hash / sender / rejection code</label>
              <input
                id="tx-search"
                className="input"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="0x… / 0x… / QUOTA_EXCEEDED"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="tx-status">Status</label>
              <select
                id="tx-status"
                className="input"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setPage(0);
                }}
              >
                <option value="all">All statuses</option>
                <option value="included">Included</option>
                <option value="rejected-preflight">Rejected · preflight</option>
                <option value="rejected-onchain">Rejected · on-chain</option>
                <option value="reverted">Reverted · on-chain</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="tx-sort">Sort</label>
              <select
                id="tx-sort"
                className="input"
                value={sortKey}
                onChange={(e) => { setSortKey(e.target.value as SortKey); setPage(0); }}
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="cost-desc">Highest sponsor cost</option>
                <option value="cost-asc">Lowest sponsor cost</option>
              </select>
            </div>
            {(search || statusFilter !== 'all') ? (
              <button type="button" className="btn" onClick={() => { setSearch(''); setStatusFilter('all'); setPage(0); }}>Clear filters</button>
            ) : null}
          </div>
          <ProvenanceLine provenance={list.data?.unavailableReason ? { kind: 'unavailable', reason: 'no indexer — use point lookup by hash above' } : { kind: demo ? 'demo' : 'onchain', detail: demo ? 'sample rows; gas figures illustrative' : 'adapter transaction list' }} />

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
            <EmptyState title="Transaction history unavailable" body={list.data.unavailableReason} />
          ) : rows.length === 0 ? (
            <EmptyState
              title="No transactions match"
              body="No UserOperations match the current search / filter for this policy. Broaden the search or pick a different status."
            />
          ) : (
            <>
              <TableToolbar caption={TX_SORT_CAPTION[sortKey]}>
                <UnitToggle unit={unit} onChange={setUnit} ariaLabel="Sponsor cost unit" />
                <ColumnPicker defs={TX_COLUMNS} visible={txCols.visible} onToggle={txCols.toggle} onReset={txCols.reset} tableLabel="Transactions" />
              </TableToolbar>
              <div className="table-wrap">
                <table className="data dense" aria-label={`Transactions for this policy. ${TX_SORT_CAPTION[sortKey]}. Sponsor cost in ${unit}, exact.`}>
                  <thead>
                    <tr>
                      <th scope="col" className="num">#</th>
                      <th scope="col">UserOp hash</th>
                      {txCols.isVisible('sender') ? <th scope="col">Sender</th> : null}
                      {txCols.isVisible('status') ? <th scope="col">Status</th> : null}
                      {txCols.isVisible('validation') ? <th scope="col" className="num">Validation gas</th> : null}
                      {txCols.isVisible('postop') ? <th scope="col" className="num">postOp gas</th> : null}
                      <SortableTh label="Sponsor cost" numeric active={sortKey === 'cost-desc' || sortKey === 'cost-asc'} direction={sortKey === 'cost-asc' ? 'ascending' : 'descending'} onSort={() => { setSortKey(sortKey === 'cost-desc' ? 'cost-asc' : 'cost-desc'); setPage(0); }} />
                      {txCols.isVisible('rejection') ? <th scope="col">Rejection</th> : null}
                      {txCols.isVisible('time') ? (
                        <SortableTh label="Time" active={sortKey === 'newest' || sortKey === 'oldest'} direction={sortKey === 'oldest' ? 'ascending' : 'descending'} onSort={() => { setSortKey(sortKey === 'newest' ? 'oldest' : 'newest'); setPage(0); }} />
                      ) : null}
                      <th scope="col">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((t, i) => (
                      <tr
                        key={t.userOpHash}
                        onClick={() => setSelected(selected?.userOpHash === t.userOpHash ? null : t)}
                        className={`clickable${selected?.userOpHash === t.userOpHash ? ' row-selected' : ''}`}
                        title="Click for lifecycle detail"
                      >
                        <RankCell rank={safePage * PAGE_SIZE + i + 1} />
                        <td className="mono"><span className="hash-cell">{shortBytes32(t.userOpHash)}<CopyButton value={t.userOpHash} label="Copy" /></span></td>
                        {txCols.isVisible('sender') ? <td className="mono">{shortAddress(t.sender)}</td> : null}
                        {txCols.isVisible('status') ? (
                          <td><Badge tone={STATUS_META[t.status].tone}>{STATUS_META[t.status].label}</Badge></td>
                        ) : null}
                        {txCols.isVisible('validation') ? (
                          t.validationGas === null
                            ? <UnknownCell reason="validation gas is not separately observable from EntryPoint logs" />
                            : <td className="num">{formatGas(t.validationGas)}</td>
                        ) : null}
                        {txCols.isVisible('postop') ? (
                          t.postOpGas === null
                            ? <UnknownCell reason="postOp gas is not separately observable from EntryPoint logs" />
                            : <td className="num">{formatGas(t.postOpGas)}</td>
                        ) : null}
                        <td className="num">{formatAmountWei(t.totalCostWei, unit)}</td>
                        {txCols.isVisible('rejection') ? (
                          <td>{t.rejectionCode ? <code className="mono">{t.rejectionCode}</code> : '—'}</td>
                        ) : null}
                        {txCols.isVisible('time') ? <td className="secondary">{formatTimestamp(t.timestamp)}</td> : null}
                        <td>
                          <button
                            type="button"
                            className="btn sm ghost"
                            aria-expanded={selected?.userOpHash === t.userOpHash}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelected(selected?.userOpHash === t.userOpHash ? null : t);
                            }}
                          >
                            {selected?.userOpHash === t.userOpHash ? 'Hide' : 'View'}
                          </button>
                        </td>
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
          <TransactionDetail record={selected} demo={demo} />
        </div>
      ) : null}

      <div className="footer-note">
        Preflight rejections are refused by validatePaymasterUserOp (or the bundler) and never included — the
        sponsor is charged 0. On-chain rejections are included UserOps whose call reverted — the sponsor is charged
        for gas up to the revert. The two are never mixed in this view.
      </div>
    </div>
  );
}
