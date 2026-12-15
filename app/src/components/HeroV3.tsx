/** HeroV3 — owner-approved royal-blue + white hero (2026-12-14).
 *
 * Presentation only: every figure is the dated verified record
 * already stated on this screen (205 PROS locked 2026-12-13,
 * 8 sponsored cumulative, sender delta 0 wei on all 8, claims 99/99, Verify-All
 * 17 PASS / 1 N/A). The transaction card is labelled HISTORICAL;
 * nothing here is a live read and no present-day balance is
 * claimed. The operational dashboard (lookup, verdict, KPIs)
 * follows immediately below, unchanged.
 */
import { useEffect, useRef, useState } from 'react';
import gaspassWordmark from '../assets/gaspass-wordmark.png';
import { copyText } from '../clipboard';

/** Developer quickstart (homepage): the same offline preflight the
 * README leads with. No wallet, keys or transaction — the first
 * command fits the quota (Decision 0), the second does not
 * (Decision 9), so the cap is visible in one paste. */
const QUICKSTART = `npm install gaspass-sdk
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
# Decision 0 — accepted
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0
# Decision 9 — rejected`;

/** CountUp (visual P1) — counts a proof-strip figure up once when it
 * first scrolls into view. The final value is what assistive tech
 * hears (aria-label on the wrapper, animated digits aria-hidden),
 * and prefers-reduced-motion (or no IntersectionObserver) shows the
 * final value immediately with no animation at all. */
function CountUp({ value, suffix }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (
      el === null ||
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setShown(value);
      return;
    }
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / 900);
          setShown(Math.round(value * (1 - (1 - t) ** 3)));
          if (t < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);

  const final = `${value.toLocaleString('en-US')}${suffix ?? ''}`;
  return (
    <span ref={ref} role="img" aria-label={final}>
      <span aria-hidden="true">
        {shown.toLocaleString('en-US')}
        {suffix ? <span>{suffix}</span> : null}
      </span>
    </span>
  );
}

export function HeroV3() {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const scrollToQuickstart = () => {
    document.getElementById('dev-quickstart')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    document.getElementById('dev-quickstart-title')?.focus({ preventScroll: true });
  };
  return (
    <section className="v3-hero" aria-label="GasPass introduction">
      <div className="v3-grid-bg" aria-hidden="true" />
      <div className="v3-wrap">
        <div className="v3-topbar">
          <a className="v3-brand" href="#/overview" aria-label="GasPass overview">
            <img src={gaspassWordmark} alt="GasPass — Fuel, Access, Pay" width={168} height={52} />
          </a>
          {/* Cleanup (2026-12-14): hero topnav removed — Overview /
              Proof / Docs / npm duplicated the shell menu and the
              hero CTAs below. The wordmark shows only where the
              shell sidebar brand is absent (mobile); on desktop the
              sidebar already carries it, so it is not repeated. */}
          <a className="v3-nav-cta" href="#/proof">
            <span className="v3-dot" aria-hidden="true" />
            Track 1 · Funded <span aria-hidden="true">↗</span>
          </a>
        </div>

        <div className="v3-main">
          <div className="v3-copy">
            <p className="v3-eyebrow">Capped gas sponsorship</p>
            <h1 className="v3-title">
              Your users
              <span className="v3-blue">transact.</span>
              <span className="v3-thin">Sponsors cover</span>
              the gas.
            </h1>
            {/* Problem -> solution, one sentence: the fear every sponsor
                has, answered by the cap/policy model. Proof follows in
                the sub-line and the stat strip below. */}
            <p className="v3-problem">
              GasPass caps every policy and user up front — so a bug or bot
              can&rsquo;t drain the budget past its limit.
            </p>
            <p className="v3-sub">
              Empty wallet? The sponsor pays gas.{' '}
              <strong>205 PROS locked</strong> (2026-12-13);{' '}
              <strong>8 sponsored, sender delta 0</strong> each.
            </p>
            {/* Two ways in, kept apart: judges recompute the proof,
                developers paste one command. GitHub stays as a quiet
                text link below, not a third competing button. */}
            <div className="v3-cta-col">
              <a className="v3-btn v3-btn-primary" href="#/proof?focus=verify-all">
                Judge: Run verify-all <span className="v3-arr" aria-hidden="true">↗</span>
              </a>
              <button type="button" className="v3-btn v3-btn-secondary" onClick={scrollToQuickstart}>
                Developer: 60-second quickstart <span className="v3-arr" aria-hidden="true">↓</span>
              </button>
            </div>
            <p className="v3-judge">
              <strong>Only got five minutes?</strong> Recompute the checks, then
              tamper with one and watch it fail.
            </p>
            <p className="v3-install">
              <code>npm install gaspass-sdk@0.1.31</code> · Pharos Atlantic testnet ·{' '}
              <a href="https://github.com/Nsarosh/gaspass" target="_blank" rel="noreferrer">
                GitHub <span aria-hidden="true">↗</span>
              </a>
            </p>
            <p className="v3-live-note">
              Live data is below; unread values say UNKNOWN, never made up.
            </p>
          </div>

          <div className="v3-visual">
            <svg className="v3-iso" viewBox="0 0 560 520" aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="v3-top" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" style={{ stopColor: 'var(--v3-iso-top-a)' }} />
                  <stop offset="1" style={{ stopColor: 'var(--v3-iso-top-b)' }} />
                </linearGradient>
                <linearGradient id="v3-mid" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" style={{ stopColor: 'var(--v3-iso-mid-a)' }} />
                  <stop offset="1" style={{ stopColor: 'var(--v3-iso-mid-b)' }} />
                </linearGradient>
              </defs>
              <g className="v3-float">
                <polygon points="280,46 470,156 280,266 90,156" fill="url(#v3-top)" />
                <text x="280" y="168" textAnchor="middle" fontWeight="800" fontSize="44" style={{ fill: 'var(--v3-on-navy)' }}>205</text>
                <text x="280" y="196" textAnchor="middle" fontWeight="600" fontSize="15" letterSpacing="3" style={{ fill: 'var(--v3-on-navy-muted)' }}>
                  PROS LOCKED
                </text>
              </g>
              <g className="v3-float2">
                <polygon points="280,222 440,314 280,406 120,314" fill="url(#v3-mid)" opacity=".92" />
                <g style={{ fill: 'var(--v3-on-navy-soft)' }}>
                  <circle cx="210" cy="322" r="3" /><circle cx="250" cy="344" r="3" />
                  <circle cx="290" cy="366" r="3" /><circle cx="330" cy="344" r="3" />
                  <circle cx="370" cy="322" r="3" />
                </g>
              </g>
              <polygon points="280,300 410,375 280,450 150,375" style={{ fill: 'var(--v3-hero-panel)', stroke: 'var(--v3-hero-line)' }} />
              <circle cx="470" cy="120" r="5" style={{ fill: 'var(--v3-iso-sky)' }} />
              <circle cx="90" cy="330" r="4" style={{ fill: 'var(--v3-iso-sky)' }} />
              <path d="M470 120 L380 165 M90 330 L175 300" style={{ stroke: 'var(--v3-iso-dash)' }} strokeDasharray="3 5" />
              <rect x="452" y="92" width="36" height="36" rx="8" style={{ fill: 'var(--v3-hero-panel)', stroke: 'var(--v3-iso-chip)' }} transform="rotate(45 470 110)" />
            </svg>

            {/* HeroReceipt (visual P1): the dated native record
                (Dec-13 boundary/control rows; 8 sponsored cumulative),
                presented as the sender's gas receipt. Before /
                After carry no invented balance — the measured fact is
                the delta, so the receipt says "unchanged" and puts the
                struck-through gas fee at 0 wei. HISTORICAL scope is
                unchanged; this is not a live balance. */}
            <div className="v3-proof-card hero-receipt">
              <h2>
                Sender gas receipt <span className="v3-tag">HISTORICAL</span>
              </h2>
              <p className="receipt-scope">8 sponsored (2 Dec-13 + 6 Dec-15) · dated, not live</p>
              <dl className="receipt-rows">
                <div className="receipt-row">
                  <dt>Before</dt>
                  <dd>sender balance</dd>
                </div>
                <div className="receipt-row">
                  <dt>Gas paid by sender</dt>
                  <dd>
                    <s>gas fee</s> <strong>0 wei</strong>
                  </dd>
                </div>
                <div className="receipt-row">
                  <dt>After</dt>
                  <dd>sender balance — unchanged</dd>
                </div>
                <div className="receipt-row receipt-total">
                  <dt>Total change</dt>
                  <dd>0 wei</dd>
                </div>
              </dl>
              <div className="v3-tx">
                <div>
                  <b>Boundary run(0)</b>
                  <small>status 0 · failed by design, quota reserved</small>
                </div>
                <div className="v3-delta">0 wei<small>paid by sender</small></div>
              </div>
              <div className="v3-tx">
                <div>
                  <b>Control run(1)</b>
                  <small>status 1 · succeeded, sponsor paid</small>
                </div>
                <div className="v3-delta">0 wei<small>paid by sender</small></div>
              </div>
              <div
                className="v3-meter"
                role="img"
                aria-label="Realised 69.4 percent, unspent reserve 30.6 percent, of settled 3,655,379 Gwei"
              >
                <i />
              </div>
              <div className="v3-meter-label">
                <span>Realised 69.4%</span>
                <span>Unspent 30.6%</span>
                <span>Settled 3,655,379 Gwei</span>
              </div>
            </div>
          </div>
        </div>

        {/* Stat strip (benchmark S1): the four headline proof figures,
            large, directly under the hero story. Same dated record as
            before — 205 PROS locked 2026-12-13, HISTORICAL sender
            delta 0 on 8 sponsored, claims 99/99, Verify-All 17 PASS with 1 N/A kept
            visible. SDK/Foundry test counts remain stated in the
            proof record below; no figure changes here. */}
        <div className="v3-proof">
          <ul>
            <li>
              <p className="v3-v"><CountUp value={205} suffix=" PROS" /></p>
              <p className="v3-l">locked · <span className="v3-nowrap">2026-12-13</span></p>
            </li>
            <li>
              <p className="v3-v">0<span> wei</span></p>
              <p className="v3-l">sender paid · 8 sponsored (HISTORICAL)</p>
            </li>
            <li>
              <p className="v3-v"><CountUp value={99} suffix="/99" /></p>
              <p className="v3-l">machine-checked claims</p>
            </li>
            <li>
              <p className="v3-v"><CountUp value={17} suffix=" PASS" /></p>
              <p className="v3-l">Verify-All · 1 N/A</p>
            </li>
          </ul>
        </div>

        {/* Developer quickstart: one paste, offline, nothing sent.
            Version/count disclosure matches the README — published
            v0.1.31 carries 866 tests; the repo SDK is at 884 and the
            18 newer tests are not on npm yet. */}
        <section
          className="v3-qs"
          id="dev-quickstart"
        >
          <div className="v3-qs-copy">
            <h2 id="dev-quickstart-title" tabIndex={-1}>
              Try it in 60 seconds. Nothing is sent.
            </h2>
            <p>
              No wallet, no keys. First it fits the quota; with none, it is refused.
            </p>
            <p className="v3-qs-note">
              npm: <strong>gaspass-sdk v0.1.31</strong> (866 tests in that
              release; the repo SDK is at 884 — 18 newer unpublished).{' '}
              <a href="#/developer?tab=quickstart">Developer Hub →</a>
            </p>
          </div>
          <div className="v3-qs-code">
            <div className="v3-qs-head">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyText(QUICKSTART);
                  setCopyState(ok ? 'copied' : 'failed');
                  if (ok) window.setTimeout(() => setCopyState('idle'), 1500);
                }}
              >
                {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Failed' : 'Copy'}
              </button>
            </div>
            <pre><code>{QUICKSTART}</code></pre>
          </div>
        </section>
      </div>
    </section>
  );
}
