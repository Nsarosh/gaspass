/**
 * templates/sponsor-activation.ts — TEMPLATE: one-time sponsor activation.
 *
 * Copy this file into your project, fill in the CONFIG section, and run
 * it once (`npx tsx sponsor-activation.ts`). It performs the whole
 * one-time activation — create the policy from a reusable template,
 * set the fee ceiling, derive + configure the defender funding-gate
 * params, allowlist the policy, authorize your users, fund the
 * EntryPoint deposit through the GATED `fundPolicy` path, and activate
 * the policy — then prints the cost split:
 *
 *   one-time activation gas fees  (paid once, by the sponsor wallet)
 *   funded deposit               (your funds in the EntryPoint deposit — NOT spent)
 *   subsequent sponsored costs   (charged to the deposit per transaction; zero to users)
 *
 * Re-running the script is safe: every step is read-first and
 * idempotent, so a re-run skips what is already done and never
 * re-spends. Activation never deploys contracts and never withdraws
 * funds.
 *
 * PREREQUISITES (do these first, outside this script):
 * - Deploy the GasPass system (registry + one per-policy paymaster
 *   unit + defender + reservation) — see `scripts/DeployPerPolicyUnit.s.sol`
 *   or the SDK's local fixture (`sdk/examples/local-deploy.ts`).
 * - The wallet below must be the registry admin/sponsor AND the
 *   paymaster + defender owner (on a local dev chain: the deployer).
 * - The policy template MUST have requiresReservation == true when
 *   funding is requested — the funding gate (FG-8) requires a
 *   mandatory-reservation policy. The 'conservative' template sets it;
 *   the 'demo' template does not and cannot be funded through the
 *   gated path.
 *
 * NEVER paste a real private key into this file. Load the sponsor
 * wallet from your own signer setup (env, KMS, hardware wallet) and
 * pass a viem WalletClient here.
 */
import { parseEther, type Address, type Hex } from 'viem';
import {
  activateSponsorshipOnce,
  type PolicyTemplateName,
} from '../src/index.js';

// --- CONFIG: fill these in. ---------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const CONFIG = {
  /** JSON-RPC URL of the chain the GasPass system is deployed on. */
  rpcUrl: 'http://127.0.0.1:8545',
  /** Chain ID (31337 = local anvil; 688689 = Pharos Atlantic Testnet). */
  chainId: 31337,
  /** GasPassRegistry deployment address (REQUIRED — no default). */
  registryAddress: '0x0000000000000000000000000000000000000000' as Address,
  /** Per-policy GasPassPaymaster address (REQUIRED — no default). */
  paymasterAddress: '0x0000000000000000000000000000000000000000' as Address,
  /** Reusable policy template (see POLICY_TEMPLATES in src/activation.ts). */
  template: 'conservative' as PolicyTemplateName,
  /** Contracts the sponsored calls may target (deny-by-default). */
  allowedTargets: [] as Address[],
  /** Function selectors allowed on those targets (deny-by-default). */
  allowedSelectors: [] as Hex[],
  /** Fee ceiling in wei per gas (5 gwei = the live deployment value). */
  feeCeiling: 5_000_000_000n,
  /** Target EntryPoint deposit (2 PHRS here — adjust to your budget). */
  fundingAmount: parseEther('2'),
  /** Users to authorize under the policy (smart-account addresses). */
  users: [] as Address[],
};
// --- End of CONFIG. -------------------------------------------------------

/**
 * Run the one-time activation. `clients` is supplied by the caller's
 * own signer setup — this template never constructs a wallet from a
 * private key.
 */
export async function runSponsorActivation(clients: {
  publicClient: import('viem').PublicClient;
  walletClient: import('viem').WalletClient;
  chain: import('viem').Chain;
}): Promise<void> {
  const report = await activateSponsorshipOnce({
    publicClient: clients.publicClient,
    walletClient: clients.walletClient,
    chain: clients.chain,
    registryAddress: CONFIG.registryAddress,
    paymasterAddress: CONFIG.paymasterAddress,
    template: CONFIG.template,
    policyBindings: {
      // The sponsor is the wallet sending this activation.
      sponsor: clients.walletClient.account?.address as Address,
      paymaster: CONFIG.paymasterAddress,
      allowedTargets: CONFIG.allowedTargets,
      allowedSelectors: CONFIG.allowedSelectors,
    },
    feeCeiling: CONFIG.feeCeiling,
    fundingAmount: CONFIG.fundingAmount,
    users: CONFIG.users,
  });

  console.log(`Sponsorship activated under policy ${report.policyId}`);
  for (const step of report.steps) {
    console.log(`  [${step.status}] ${step.name}: ${step.note}`);
  }
  console.log('Cost split (wei):');
  console.log(`  one-time activation gas fees: ${report.activationGasFeesWei}`);
  console.log(`  funded deposit (NOT a cost):  ${report.fundedDepositWei}`);
  console.log(`  EntryPoint deposit after:     ${report.depositAfterWei}`);
  console.log(
    'Subsequent sponsored transactions charge the deposit at settlement and cost users zero gas.',
  );
}
