/**
 * templates/user-sponsored-call.ts — TEMPLATE: developer integration
 * (integrate ONCE, then sponsor every call).
 *
 * Copy this file into your project and fill in the CONFIG section.
 * The pattern:
 *
 *   1. `GasPass.init(...)` ONCE at startup (validates config, verifies
 *      the registry/paymaster/EntryPoint hold code on the right chain).
 *   2. `registerApplication(...)` ONCE to validate the sponsorship is
 *      live and record the binding (policy, paymaster, allowlist) as a
 *      JSON file your app loads (`gaspass-app.json`).
 *   3. `requestSponsorship(...)` PER CALL: evaluates eligibility
 *      (quota, budget, caps, allowlist, liveness) BEFORE submitting
 *      anything, and submits only when eligible. An ineligible call
 *      throws a typed error with the full evaluation — no UserOp is
 *      built, no bundler is contacted, no quota is consumed.
 *
 * The user pays ZERO gas: the sponsor's EntryPoint deposit is charged
 * at settlement. The paymaster remains the enforcement point — an
 * advisory evaluation can still be beaten by a concurrent spend, so
 * handle the validation rejection like any other submission failure.
 *
 * PREREQUISITES:
 * - The sponsor has run the one-time activation (see
 *   `sponsor-activation.ts`) and authorized your users' smart accounts.
 * - A self-hosted bundler (Rundler/Alto) URL: there is NO public
 *   bundler for Pharos Atlantic. `GasPass.execute()` (the default
 *   submit path) sends `eth_sendUserOperation` to it.
 * - The wallet here signs UserOps for the SMART ACCOUNT (the account
 *   owner), not the sponsor. It never needs the sponsor's keys.
 */
import { toFunctionSelector, type Address, type Hex } from 'viem';
import {
  GasPass,
  GasPassInspector,
  registerApplication,
  requestSponsorship,
} from '../src/index.js';

// --- CONFIG: fill these in. ---------------------------------------------
const CONFIG = {
  /** Self-hosted bundler JSON-RPC URL (REQUIRED — no public bundler exists). */
  bundlerUrl: 'http://127.0.0.1:3000',
  /** JSON-RPC URL of the chain. */
  rpcUrl: 'http://127.0.0.1:8545',
  /** Chain ID (31337 = local anvil; 688689 = Pharos Atlantic Testnet). */
  chainId: 31337,
  /** GasPassRegistry deployment address (REQUIRED — no default). */
  registryAddress: '0x0000000000000000000000000000000000000000' as Address,
  /** Per-policy GasPassPaymaster address (REQUIRED — no default). */
  paymasterAddress: '0x0000000000000000000000000000000000000000' as Address,
  /** EntryPoint v0.7.0 address (default: the canonical Atlantic address). */
  entryPointAddress: undefined as Address | undefined,
  /** The policy this app sponsors under (from the sponsor activation). */
  policyId: '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex,
  /** The user's smart-account address (the UserOp sender). */
  accountAddress: '0x0000000000000000000000000000000000000000' as Address,
  /** Your application's name (recorded in the registration). */
  appName: 'My Gasless App',
};
// --- End of CONFIG. -------------------------------------------------------

/**
 * Integrate once: build the client + inspector and validate the
 * sponsorship is live. `walletClient` is the SMART-ACCOUNT OWNER's
 * wallet (signs UserOps); `publicClient` is a read-only viem client.
 * Returns the wired `{ gasPass, inspector }` for per-call use.
 */
export async function integrateOnce(clients: {
  walletClient: import('viem').WalletClient;
  publicClient: import('viem').PublicClient;
  initCode?: Hex;
}): Promise<{ gasPass: GasPass; inspector: GasPassInspector }> {
  const provider = {
    bundlerUrl: CONFIG.bundlerUrl,
    registryAddress: CONFIG.registryAddress,
    paymasterAddress: CONFIG.paymasterAddress,
    rpcUrl: CONFIG.rpcUrl,
    chainId: CONFIG.chainId,
    ...(CONFIG.entryPointAddress !== undefined
      ? { entryPointAddress: CONFIG.entryPointAddress }
      : {}),
  };
  const gasPass = await GasPass.init({
    walletClient: clients.walletClient,
    policyId: CONFIG.policyId,
    accountAddress: CONFIG.accountAddress,
    sponsorshipProvider: provider,
    publicClient: clients.publicClient,
    ...(clients.initCode !== undefined ? { initCode: clients.initCode } : {}),
  });
  const inspector = new GasPassInspector(
    {
      registryAddress: CONFIG.registryAddress,
      paymasterAddress: CONFIG.paymasterAddress,
      entryPointAddress: CONFIG.entryPointAddress,
      rpcUrl: CONFIG.rpcUrl,
      chainId: CONFIG.chainId,
    },
    clients.publicClient,
  );
  // Validate the sponsorship is live and record the binding. Save the
  // returned record as `gaspass-app.json` and load it at startup.
  const registration = await registerApplication({
    inspector,
    appName: CONFIG.appName,
    policyId: CONFIG.policyId,
    accountAddress: CONFIG.accountAddress,
  });
  console.log(
    `Registered ${registration.appName} under policy ${registration.policyId} ` +
      `(paymaster ${registration.paymasterAddress}, sponsor ${registration.sponsor}).`,
  );
  return { gasPass, inspector };
}

/**
 * One sponsored call. `selector` is the 4-byte selector of the
 * function being called (e.g. `toFunctionSelector('foo()')`) and
 * `maxGasLimit` is the proposed total gas limit (call + verification +
 * preVerification) — the evaluation prices the worst-case cost from it.
 * Throws a typed error when the call is not eligible (quota, budget,
 * allowlist, ...); returns the execution result when sponsored.
 */
export async function sponsoredCall(
  wired: { gasPass: GasPass; inspector: GasPassInspector },
  call: { to: Address; data: Hex; value?: bigint },
  selector: Hex,
  maxGasLimit: bigint,
): Promise<import('../src/index.js').ExecuteResult> {
  const { evaluation, result } = await requestSponsorship({
    inspector: wired.inspector,
    gasPass: wired.gasPass,
    call,
    target: call.to,
    selector,
    maxGasLimit,
  });
  console.log(
    `Sponsored: eligible (worst-case ${evaluation.worstCaseCost} wei), ` +
      `userOp ${result.userOpHash}, bundle tx ${result.transactionHash}.`,
  );
  return result;
}

// Example selector helper (replace with your own function signatures):
export const fooSelector = toFunctionSelector('foo()');
