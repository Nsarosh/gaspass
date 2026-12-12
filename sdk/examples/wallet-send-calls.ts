/**
 * examples/wallet-send-calls.ts — OFFLINE end-to-end simulation of
 * the EIP-5792 + ERC-7677 sponsorship flow.
 *
 * Label: OFFLINE SIMULATION. No network, no wallet, no signing, no
 * transaction, no chain. A scripted in-memory wallet implements the
 * three EIP-5792 methods and, inside `wallet_sendCalls`, behaves the
 * way a real ERC-4337 wallet would: it calls the REAL
 * `createPaymasterRpcHandler` (`pm_getPaymasterStubData`) with the
 * capability URL/context the app supplied, checks `isFinal`, and only
 * then "submits". The app side uses the real SDK helpers
 * (`checkPaymasterServiceSupport`, `sendSponsoredCalls`,
 * `waitForSponsoredCalls`).
 *
 * What this proves: the app↔wallet↔paymaster-service message shapes
 * line up (capability, context policy pin, stub-final data, status
 * polling). What it does NOT prove: any real wallet's
 * interoperability, bundler submission, or on-chain sponsorship —
 * those need a live wallet + hosted service + funded policy.
 * The transaction hash below is a fixed simulation fixture, not a
 * chain record.
 *
 * Run: npm run example:wallet-send-calls
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { toHex, type Address, type Hex } from 'viem';
import {
  PHAROS_ATLANTIC_CHAIN_ID,
  ENTRYPOINT_V07_ADDRESS,
  checkPaymasterServiceSupport,
  createPaymasterRpcHandler,
  decodePaymasterData,
  sendSponsoredCalls,
  waitForSponsoredCalls,
  type Eip1193Provider,
  type WalletSendCallsParams,
} from '../src/index.js';

const PAYMASTER = '0x2222222222222222222222222222222222222222' as Address;
const POLICY = `0x${'ab'.repeat(32)}` as Hex;
const ACCOUNT = '0x1111111111111111111111111111111111111111' as Address;
const TARGET = '0x3333333333333333333333333333333333333333' as Address;
const SERVICE_URL = 'https://sponsor.example/rpc';
const SIMULATED_TX_HASH = `0x${'42'.repeat(32)}` as Hex;
const NOW = 1_800_000_000n;

export interface WalletSendCallsDemoResult {
  support: string;
  batchId: string;
  paymaster: Address;
  policyId: Hex;
  validUntil: bigint;
  finalState: string;
  transactionHashes: Hex[];
}

/** Run the offline simulation; throws if any shape assertion fails. */
export async function runWalletSendCallsDemo(): Promise<WalletSendCallsDemoResult> {
  // Sponsor side: the real ERC-7677 handler, pinned policy + clock.
  const handlePaymasterRpc = createPaymasterRpcHandler({
    paymasterAddress: PAYMASTER,
    policyId: POLICY,
    sponsor: { name: 'GasPass Demo' },
    nowSeconds: () => NOW,
  });

  let stubPaymaster: Address | undefined;
  let stubPolicyId: Hex | undefined;
  let stubValidUntil: bigint | undefined;
  let statusPolls = 0;

  // Wallet side: scripted EIP-5792 provider. On sendCalls it extracts
  // the paymasterService capability and calls the sponsor handler
  // exactly as an ERC-7677 wallet would (stub first, isFinal check).
  const wallet: Eip1193Provider = {
    async request({ method, params }) {
      if (method === 'wallet_getCapabilities') {
        return {
          [toHex(PHAROS_ATLANTIC_CHAIN_ID)]: {
            atomic: { status: 'supported' },
            paymasterService: { supported: true },
          },
        };
      }
      if (method === 'wallet_sendCalls') {
        const [sendParams] = params as [WalletSendCallsParams];
        const capability = sendParams.capabilities.paymasterService;
        if (capability.url !== SERVICE_URL) {
          throw Object.assign(new Error(`unexpected paymaster service URL: ${capability.url}`), { code: 5700 });
        }
        const stub = await handlePaymasterRpc({
          jsonrpc: '2.0',
          id: 1,
          method: 'pm_getPaymasterStubData',
          params: [
            { sender: sendParams.from, nonce: '0x0', callData: '0xdeadbeef' },
            ENTRYPOINT_V07_ADDRESS,
            sendParams.chainId,
            capability.context,
          ],
        });
        if (!('result' in stub)) {
          throw new Error(`paymaster service refused sponsorship: ${stub.error.message}`);
        }
        if (stub.result.isFinal !== true) {
          throw new Error('expected isFinal stub (GasPass paymasterData carries no signature)');
        }
        stubPaymaster = stub.result.paymaster;
        const decoded = decodePaymasterData(stub.result.paymasterData);
        stubPolicyId = decoded.policyId;
        stubValidUntil = decoded.validUntil;
        return { id: 'demo-batch-1' };
      }
      if (method === 'wallet_getCallsStatus') {
        statusPolls += 1;
        if (statusPolls === 1) {
          return { version: '2.0.0', id: 'demo-batch-1', chainId: toHex(PHAROS_ATLANTIC_CHAIN_ID), status: 100, atomic: true };
        }
        return {
          version: '2.0.0',
          id: 'demo-batch-1',
          chainId: toHex(PHAROS_ATLANTIC_CHAIN_ID),
          status: 200,
          atomic: true,
          receipts: [{ transactionHash: SIMULATED_TX_HASH, status: '0x1' }],
        };
      }
      throw Object.assign(new Error(`unsupported method: ${method}`), { code: 4200 });
    },
  };

  // App side: the real SDK helpers.
  const support = await checkPaymasterServiceSupport(wallet, ACCOUNT);
  if (support.support !== 'supported') throw new Error(`expected supported wallet, got: ${support.reason}`);
  const { id } = await sendSponsoredCalls(wallet, {
    from: ACCOUNT,
    calls: [
      { to: TARGET, data: '0xdeadbeef' },
      { to: TARGET, data: '0xcafebabe', value: 0n },
    ],
    paymasterServiceUrl: SERVICE_URL,
    policyId: POLICY,
  });
  const status = await waitForSponsoredCalls(wallet, id, { pollMs: 1, timeoutMs: 5_000 });
  if (status.state !== 'success') throw new Error(`expected success, got ${status.state}`);
  if (stubPaymaster === undefined || stubPolicyId === undefined || stubValidUntil === undefined) {
    throw new Error('wallet never obtained paymaster stub data');
  }
  return {
    support: support.support,
    batchId: id,
    paymaster: stubPaymaster,
    policyId: stubPolicyId,
    validUntil: stubValidUntil,
    finalState: status.state,
    transactionHashes: status.transactionHashes,
  };
}

async function main(): Promise<void> {
  const result = await runWalletSendCallsDemo();
  console.log('EIP-5792 + ERC-7677 offline simulation (no wallet, no chain, no transaction):');
  console.log(`  wallet paymasterService support: ${result.support}`);
  console.log(`  batch id: ${result.batchId}`);
  console.log(`  paymaster stub: ${result.paymaster} policy ${result.policyId} validUntil ${result.validUntil}`);
  console.log(`  final status: ${result.finalState} (simulated tx ${result.transactionHashes[0]})`);
}

const invokedAsScript =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedAsScript) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
