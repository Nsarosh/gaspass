/** JudgeGuide (Round 8 S3) — landing narrative, architecture diagram,
 * and searchable FAQ for the Overview screen.
 *
 * All content comes from the pure, unit-tested data in judgeGuide.ts;
 * this file is presentation + interaction only:
 * - Narrative: problem -> bound -> proof, each act with its
 *   "not claimed" boundary and a link to the evidence.
 * - Architecture: selectable node tiles grouped in flow columns with
 *   labelled connectors; selecting a node (click or keyboard) shows
 *   its role, live status, and honesty boundary. The same flow is
 *   exposed as an ordered list for assistive tech via aria-labels on
 *   the tiles (step order is in the tile text, not colour alone).
 * - FAQ: offline ranked search (searchFaq) + category chips +
 *   accordion. Deep-linkable: #/overview?guide=faq&q=bundler and via
 *   the command palette (JUDGE_GUIDE_EVENT). No match renders an
 *   honest empty state with a clear action — never a guessed answer.
 *
 * Lazy-loaded from Overview so the FAQ/diagram data stays out of the
 * index chunk.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Card, CardHead, EmptyState, Icon, type BadgeTone } from './ui';
import {
  ARCH_EDGES,
  ARCH_NODES,
  ARCH_STATUS_LABEL,
  FAQ_CATEGORIES,
  JUDGE_NARRATIVE,
  archColumns,
  parseGuideDeepLink,
  searchFaq,
  type ArchStatus,
  type FaqCategory,
} from '../judgeGuide';
import {
  JUDGE_GUIDE_EVENT,
  JUDGE_GUIDE_STORAGE_KEY,
  parseJudgeGuideRequest,
  type JudgeGuideRequest,
  type JudgeGuideTarget,
} from '../onboarding';

const STATUS_TONE: Record<ArchStatus, BadgeTone> = {
  'live-proven': 'success',
  'local-only': 'info',
  'off-scoped': 'warning',
  unproven: 'warning',
  'read-only': 'neutral',
};

function scrollToGuide(target: JudgeGuideTarget): void {
  const el = document.getElementById(`judge-${target}`);
  if (!el) return;
  // The narrative/architecture/FAQ sections live inside collapsed
  // <details> blocks on Overview: scrolling to hidden content does
  // nothing visible, so open every ancestor disclosure first.
  let ancestor = el.parentElement;
  while (ancestor) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
    ancestor = ancestor.parentElement;
  }
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

/* ------------------------------------------------------------------ */
/* Narrative                                                           */
/* ------------------------------------------------------------------ */

export function JudgeNarrative() {
  return (
    <Card className="section-gap" >
      <div id="judge-narrative" className="guide-anchor">
        <CardHead
          title="GasPass in 60 seconds"
          sub="Problem → bound → proof. Each step states what it does not claim; follow the link to check it yourself."
          right={<Badge tone="brand">Judge narrative</Badge>}
        />
        <ol className="narrative-grid">
          {JUDGE_NARRATIVE.map((act) => (
            <li key={act.step} className="narrative-act">
              <div className="narrative-step">{act.step}</div>
              <h3>{act.title}</h3>
              <p>{act.body}</p>
              <p className="narrative-boundary">{act.notClaimed}</p>
              <a
                href={act.href}
                {...(act.external ? { target: '_blank', rel: 'noreferrer' } : {})}
              >
                {act.linkLabel}
                {act.external ? ' ↗' : ' →'}
              </a>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Architecture diagram                                                */
/* ------------------------------------------------------------------ */

export function ArchitectureDiagram() {
  const [selectedId, setSelectedId] = useState<string>('paymaster');
  const columns = useMemo(() => archColumns(), []);
  const selected = ARCH_NODES.find((n) => n.id === selectedId) ?? ARCH_NODES[0];
  const outgoing = ARCH_EDGES.filter((e) => e.from === selected.id);
  const incoming = ARCH_EDGES.filter((e) => e.to === selected.id);
  const labelOf = (id: string) => ARCH_NODES.find((n) => n.id === id)?.label ?? id;

  return (
    <Card className="section-gap">
      <div id="judge-architecture" className="guide-anchor">
        <CardHead
          title="How a sponsored operation flows"
          sub="Select any component for its role, live status, and honesty boundary. Status is text, never colour alone."
          right={<Badge tone="info">Architecture</Badge>}
        />
        <div className="arch-diagram" role="group" aria-label="Architecture diagram: components in flow order, left to right">
          {columns.map((col, ci) => (
            <div className="arch-column-wrap" key={ci}>
              {ci > 0 ? (
                <div className="arch-arrow" aria-hidden="true">→</div>
              ) : null}
              <div className="arch-column">
                {col.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    className={`arch-node${node.id === selectedId ? ' selected' : ''}`}
                    aria-pressed={node.id === selectedId}
                    onClick={() => setSelectedId(node.id)}
                  >
                    <span className="arch-node-label">{node.label}</span>
                    <span className="arch-node-role">{node.role}</span>
                    <Badge tone={STATUS_TONE[node.status]}>
                      {ARCH_STATUS_LABEL[node.status]}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="arch-detail" aria-live="polite">
          <div className="row-flex">
            <h3>{selected.label}</h3>
            <Badge tone={STATUS_TONE[selected.status]}>
              {ARCH_STATUS_LABEL[selected.status]}
            </Badge>
          </div>
          <p>{selected.detail}</p>
          <p className="narrative-boundary">
            <strong>Boundary:</strong> {selected.boundary}
          </p>
          {incoming.length > 0 || outgoing.length > 0 ? (
            <p className="secondary text-125">
              {incoming.map((e) => `${labelOf(e.from)} —${e.label}→ this`).join(' · ')}
              {incoming.length > 0 && outgoing.length > 0 ? ' · ' : ''}
              {outgoing.map((e) => `this —${e.label}→ ${labelOf(e.to)}`).join(' · ')}
            </p>
          ) : null}
        </div>
        <p className="secondary text-125 mt-5">
          Full design: <code className="mono">docs/ARCHITECTURE_OVERVIEW.md</code> and{' '}
          <code className="mono">docs/ARCHITECTURE.md</code> in the repository. This diagram
          is a map of the deployed system, not a claim that every box is live — check each
          node’s status badge.
        </p>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* FAQ search                                                          */
/* ------------------------------------------------------------------ */

export function FaqSearch() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FaqCategory | 'All'>('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => searchFaq(query, category), [query, category]);

  // Deep link (#/overview?guide=faq&q=…) and command-palette requests.
  useEffect(() => {
    const apply = (req: JudgeGuideRequest | null) => {
      if (!req) return;
      // Event detail is caller-supplied too: a non-string query must
      // degrade to a plain section jump, never throw in searchFaq.
      if (req.query !== undefined && typeof req.query !== 'string') {
        req = { target: req.target };
      }
      if (req.target === 'faq') {
        if (req.query) {
          setQuery(req.query);
          setCategory('All');
          const top = searchFaq(req.query, 'All')[0];
          setOpenId(top ? top.entry.id : null);
        }
        scrollToGuide('faq');
        window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 350);
      } else {
        scrollToGuide(req.target);
      }
    };
    // Palette handoff (survives the lazy mount) wins over the hash link.
    let pending: JudgeGuideRequest | null = null;
    try {
      const raw = sessionStorage.getItem(JUDGE_GUIDE_STORAGE_KEY);
      if (raw) {
        sessionStorage.removeItem(JUDGE_GUIDE_STORAGE_KEY);
        // Untrusted persisted state: shape-validate (target + string
        // query), never cast — see parseJudgeGuideRequest (R9 S1).
        pending = parseJudgeGuideRequest(raw);
      }
    } catch { /* storage unavailable — deep link / event still work */ }
    apply(pending ?? parseGuideDeepLink(window.location.hash));
    const onEvent = (e: Event) => apply((e as CustomEvent<JudgeGuideRequest>).detail);
    // Same-page hash change (pasting a guide link while already on
    // Overview) does not remount this component — listen explicitly.
    const onHash = () => apply(parseGuideDeepLink(window.location.hash));
    window.addEventListener(JUDGE_GUIDE_EVENT, onEvent);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener(JUDGE_GUIDE_EVENT, onEvent);
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  const clear = () => {
    setQuery('');
    setCategory('All');
    setOpenId(null);
    inputRef.current?.focus();
  };

  return (
    <Card className="section-gap">
      <div id="judge-faq" className="guide-anchor">
        <CardHead
          title="Evaluator FAQ — search the answers"
          sub="Condensed from docs/FAQ.md; every answer names its source document and keeps its limitation attached."
          right={<Badge tone="brand">FAQ</Badge>}
        />
        <div className="faq-search" role="search">
          <span className="search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
          <input
            ref={inputRef}
            type="search"
            className="input faq-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try “bundler”, “streams”, “compromised”, “verify”…"
            aria-label="Search frequently asked questions"
          />
          {query ? (
            <button type="button" className="btn sm ghost" onClick={clear}>
              Clear
            </button>
          ) : null}
        </div>
        <div className="faq-chips" role="group" aria-label="Filter FAQ by category">
          {(['All', ...FAQ_CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              className={`faq-chip${category === c ? ' active' : ''}`}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <p className="secondary text-125" role="status">
          {results.length === 0
            ? 'No FAQ answer matches — nothing is guessed in its place.'
            : query.trim()
              ? `${results.length} answer(s) for “${query.trim()}”, best match first.`
              : `${results.length} answers. Search or pick a category.`}
        </p>

        {results.length === 0 ? (
          <EmptyState
            title="No matching answer"
            body={`No FAQ entry matches “${query.trim()}”${category !== 'All' ? ` in ${category}` : ''}. Try a shorter term (e.g. “bundler”, “quota”, “audit”), clear the category filter, or read the full docs/FAQ.md in the repository.`}
            action={
              <button type="button" className="btn sm" onClick={clear}>
                Show all answers
              </button>
            }
          />
        ) : (
          <ul className="faq-list">
            {results.map(({ entry }) => {
              const open = openId === entry.id;
              return (
                <li key={entry.id} className="faq-item">
                  <button
                    type="button"
                    className="faq-question"
                    aria-expanded={open}
                    aria-controls={`faq-panel-${entry.id}`}
                    onClick={() => setOpenId(open ? null : entry.id)}
                  >
                    <span>{entry.question}</span>
                    <span className="faq-meta">
                      <Badge tone="neutral">{entry.category}</Badge>
                      <Icon name="chevron-down" size={15} />
                    </span>
                  </button>
                  {/* Panel always mounted (hidden when closed) so the
                      button's aria-controls never dangles — keyboard
                      audit 2026-12-13 flagged 17 dangling IDREFs. */}
                  <div id={`faq-panel-${entry.id}`} className="faq-answer" hidden={!open}>
                    <p>{entry.answer}</p>
                    <p className="secondary text-125">
                      Full answer: <code className="mono">{entry.source}</code> in the
                      repository.
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
