/** HowItWorksDiagrams (webimp S2, 2026-12-14) — the two diagrams a
 * first-time judge needs, above the fold on Overview:
 *   1. Flow: user tx -> quota check -> sponsor pays -> sender 0 wei.
 *   2. Two rails: native type-0x53 (primary, Track 1) and ERC-4337
 *      paymaster (fallback), converging on the same quota rules.
 * Presentation only: no figures of its own — every number it names
 * (0 wei sender cost, 0x53, ERC-4337) is the mechanism label already
 * proven in the dated records below; live balances stay where they
 * are read. Pure markup + CSS so it stacks readably on mobile and
 * screen readers get the same order as sighted readers. */

const FLOW_STEPS = [
  {
    title: 'User sends a transaction',
    body: 'The user needs no gas money in their wallet to start.',
  },
  {
    title: 'Quota check',
    body: 'Policy budget and per-user quota are checked before execution. Over quota means not sponsored — the sponsor is never charged first and asked later.',
  },
  {
    title: 'Sponsor pays the gas',
    body: 'Gas is charged to the sponsor — the locked registry balance on the native rail, the paymaster deposit on ERC-4337 — capped in advance by policy.',
  },
  {
    title: 'Sender pays 0 wei',
    body: 'The sender\u2019s gas cost is 0 wei. That is the whole point, and it is what the live proofs below measure.',
  },
] as const;

export function HowItWorksDiagrams() {
  return (
    <section className="gp-diagrams" aria-label="How GasPass sponsorship works">
      <div className="gp-diagram-head">
        <h2>How a sponsored transaction flows</h2>
        <span className="tq-src">MECHANISM</span>
      </div>
      <ol className="gp-flow" aria-label="Sponsorship flow, in order">
        {FLOW_STEPS.map((step, i) => (
          <li key={step.title} className={i === FLOW_STEPS.length - 1 ? 'gp-flow-step is-result' : 'gp-flow-step'}>
            <span className="gp-flow-num" aria-hidden="true">{i + 1}</span>
            <strong>{step.title}</strong>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>

      <div className="gp-diagram-head">
        <h2>Two rails, one set of quota rules</h2>
        <span className="tq-src">PRIMARY + FALLBACK</span>
      </div>
      <div className="gp-rails">
        <article className="gp-rail is-primary" aria-label="Rail 1, primary: native type-0x53 sponsorship">
          <p className="gp-rail-tag">Rail 1 · Primary</p>
          <h3>Native sponsorship · type <span className="mono">0x53</span></h3>
          <p>
            Pharos-native sponsored transactions: the sponsor contract is approved
            in the SponsorRegistry and gas is taken from its locked balance.
            This is the organizer-funded Track&nbsp;1 rail — boundary and control
            proven live in the dated record below.
          </p>
          <p className="gp-rail-route mono">user tx → 0x53 sponsor → registry balance</p>
        </article>
        <article className="gp-rail" aria-label="Rail 2, fallback: ERC-4337 paymaster">
          <p className="gp-rail-tag">Rail 2 · Fallback</p>
          <h3>ERC-4337 paymaster</h3>
          <p>
            The same policies enforced through a UserOperation: the EntryPoint
            asks the GasPass paymaster to validate quota, then settles gas from
            the paymaster deposit. Honest limit: no public bundler on Atlantic
            yet — the proofs used direct <span className="mono">handleOps</span> and
            a self-hosted shim.
          </p>
          <p className="gp-rail-route mono">UserOp → EntryPoint → paymaster deposit</p>
        </article>
      </div>
      <p className="gp-rails-converge">
        Either rail → same quota check → <strong>sender pays 0 wei</strong>
      </p>
    </section>
  );
}
