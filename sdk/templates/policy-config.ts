/**
 * templates/policy-config.ts — TEMPLATE: reusable policy configuration.
 *
 * A policy is the sponsor's complete statement of what they will pay
 * for: gas/spend caps, per-user and daily limits, allowlisted targets
 * + selectors, expiry, and whether pre-reservation is mandatory. This
 * template shows how to build one from a built-in preset
 * (`POLICY_TEMPLATES`) and reuse it across applications — configure
 * once, reuse everywhere — instead of hand-rolling caps per deployment.
 *
 * Rules the builder enforces (fail fast, before anything is on-chain):
 * - `maxGasPerTx` must be > 0 (the paymaster's hard bound).
 * - A per-component cap (call / verification / preVerification), when
 *   set, must not exceed `maxGasPerTx` — a larger component cap can
 *   never be used.
 * - Selectors must be 4-byte (`0x` + 8 hex chars); addresses must be
 *   valid. A template can never silently point sponsorship at the
 *   wrong contracts: the bindings (sponsor, paymaster, allowlist) are
 *   always caller-supplied.
 *
 * FUNDING RULE (FG-8): a policy can only be funded through the gated
 * `fundPolicy` path when `requiresReservation` is true. The
 * 'conservative' preset sets it; 'demo' and 'daily-allowance' do not.
 * An unfunded policy activates fine but sponsors nothing (every op
 * fails validation with AA31 until funded).
 *
 * Cap semantics (registry): 0 = UNLIMITED for the spend/count caps,
 * 0 = no expiry, 0 = use `maxGasPerTx` for the per-component gas caps.
 */
import { parseEther, type Address, type Hex } from 'viem';
import {
  POLICY_TEMPLATES,
  buildPolicyFromTemplate,
  type CreatePolicyInput,
  type PolicyTemplateName,
} from 'gaspass-sdk';

/** The three built-in presets and what each is for. */
export const PRESET_GUIDE: Record<PolicyTemplateName, string> = Object.freeze({
  demo: POLICY_TEMPLATES.demo.description,
  conservative: POLICY_TEMPLATES.conservative.description,
  'daily-allowance': POLICY_TEMPLATES['daily-allowance'].description,
});

/**
 * Example: a conservative policy for a first live sponsorship, with
 * the per-user cap tightened by an override. Replace the placeholder
 * addresses with your real deployment + allowlist.
 */
export function exampleConservativePolicy(): CreatePolicyInput {
  return buildPolicyFromTemplate('conservative', {
    sponsor: '0x0000000000000000000000000000000000000000' as Address,
    paymaster: '0x0000000000000000000000000000000000000000' as Address,
    allowedTargets: [] as Address[],
    allowedSelectors: [] as Hex[],
    overrides: {
      // Tighten the per-user lifetime cap for this application.
      perUserCap: parseEther('0.05'),
    },
  });
}

/**
 * Example: a daily-allowance policy for a recurring app (users may
 * transact every day up to the daily limits). Note
 * `requiresReservation` stays false here — this preset is for
 * activations that fund through the deployment procedure, or for
 * unfunded-first flows. To fund it via `activateSponsorshipOnce`,
 * override `requiresReservation: true`.
 */
export function exampleDailyAllowancePolicy(): CreatePolicyInput {
  return buildPolicyFromTemplate('daily-allowance', {
    sponsor: '0x0000000000000000000000000000000000000000' as Address,
    paymaster: '0x0000000000000000000000000000000000000000' as Address,
    allowedTargets: [] as Address[],
    allowedSelectors: [] as Hex[],
    overrides: {
      // Fundable through the gated path: mandatory pre-reservation.
      requiresReservation: true,
    },
  });
}
