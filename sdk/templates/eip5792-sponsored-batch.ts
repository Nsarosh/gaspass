/**
 * templates/eip5792-sponsored-batch.ts — TEMPLATE: gasless batch from
 * a browser dApp through the user's own ERC-4337 wallet (EIP-5792
 * `wallet_sendCalls` + ERC-7677 `paymasterService`).
 *
 * Copy into your app and fill in CONFIG. Unlike
 * `user-sponsored-call.ts` (SDK builds/signs the UserOp, you host a
 * bundler), here the WALLET builds and submits the UserOp through its
 * own bundler; you only host the paymaster RPC service
 * (`examples/paymaster-rpc-server.ts`) and pass its URL. The user
 * pays zero gas when the GasPass policy sponsors the batch.
 *
 * Honest UX rules this template enforces:
 * - Capability check first: if the wallet does not confirm
 *   `paymasterService` support, the flow stops with a typed result —
 *   it never sends unsponsored and calls it gasless.
 * - `failure` status and timeout are distinct outcomes. A timeout
 *   keeps the batch id so the app can resume polling; re-sending
 *   could double-execute.
 * - Wallet acceptance is not sponsorship proof: the on-chain policy
 *   can still reject validation, which arrives as `failure`.
 */
import { encodeFunctionData, type Address, type Hex } from 'viem';
import {
  GasPassError,
  GasPassErrorCode,
  checkPaymasterServiceSupport,
  sendSponsoredCalls,
  waitForSponsoredCalls,
  type Eip1193Provider,
  type SponsoredCall,
} from '../src/index.js';

// --- CONFIG: fill these in. ---------------------------------------------
const CONFIG = {
  /** Public HTTPS URL of your hosted ERC-7677 service (POST /rpc). */
  paymasterServiceUrl: 'https://sponsor.example.com/rpc',
  /** Policy the service sponsors (must match its pinned policy). */
  policyId: '0x0000000000000000000000000000000000000000000000000000000000000000' as Hex,
  /** Pharos Atlantic Testnet. */
  chainId: 688689,
};
// --- End of CONFIG. -------------------------------------------------------

export type SponsoredBatchOutcome =
  | { kind: 'unsupported-wallet'; reason: string }
  | { kind: 'success'; batchId: string; transactionHashes: Hex[] }
  | { kind: 'failure'; batchId: string; statusCode: number }
  | { kind: 'pending-timeout'; batchId: string; reason: string };

/**
 * Send one sponsored batch and wait for its terminal status.
 * `provider` is the connected wallet's EIP-1193 provider
 * (`window.ethereum`, or your connector's provider); `from` is the
 * user's smart-account address. Provider rejections (user declined,
 * wrong chain) throw — map `details.providerCode` 4001 to a
 * "cancelled" UI state in your app.
 */
export async function sendGaslessBatch(
  provider: Eip1193Provider,
  from: Address,
  calls: SponsoredCall[],
): Promise<SponsoredBatchOutcome> {
  const support = await checkPaymasterServiceSupport(provider, from, CONFIG.chainId);
  if (support.support !== 'supported') {
    return { kind: 'unsupported-wallet', reason: support.reason };
  }
  const { id } = await sendSponsoredCalls(provider, {
    from,
    calls,
    paymasterServiceUrl: CONFIG.paymasterServiceUrl,
    policyId: CONFIG.policyId,
    chainId: CONFIG.chainId,
    atomicRequired: true,
  });
  try {
    const status = await waitForSponsoredCalls(provider, id, { timeoutMs: 120_000, pollMs: 2_000 });
    return status.state === 'success'
      ? { kind: 'success', batchId: id, transactionHashes: status.transactionHashes }
      : { kind: 'failure', batchId: id, statusCode: status.statusCode };
  } catch (err) {
    if (err instanceof GasPassError && err.code === GasPassErrorCode.WALLET_CALLS_TIMEOUT) {
      // Not a failure: persist `id` and resume polling later.
      return { kind: 'pending-timeout', batchId: id, reason: err.message };
    }
    throw err;
  }
}

// Example call builder — replace the ABI/target with your contract's.
// The target + selector must be allowlisted under CONFIG.policyId.
const exampleAbi = [
  {
    type: 'function',
    name: 'claim',
    stateMutability: 'nonpayable',
    inputs: [],
    outputs: [],
  },
] as const;

export function buildClaimCall(target: Address): SponsoredCall {
  return { to: target, data: encodeFunctionData({ abi: exampleAbi, functionName: 'claim' }) };
}
