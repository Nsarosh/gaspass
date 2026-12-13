/**
 * atlantic-bundler-live.ts — self-hosted ERC-4337 bundler transport
 * against Pharos Atlantic (chain 688689), driving GasPass.execute().
 *
 * What this is: a loopback-only HTTP JSON-RPC bundler endpoint
 * (eth_chainId, eth_supportedEntryPoints,
 * eth_estimateUserOperationGas, eth_sendUserOperation,
 * eth_getUserOperationReceipt, eth_getUserOperationByHash) whose
 * eth_sendUserOperation simulates EntryPoint.handleOps first
 * (refusing validation failures with -32501 + revert data, like a
 * real bundler), then submits the bundle transaction from the
 * beneficiary EOA and builds the UserOp receipt from the mined
 * UserOperationEvent. The SDK talks to it over real HTTP; the SDK
 * never calls handleOps directly.
 *
 * What this is NOT: not Rundler/Alto, no mempool, no ERC-7562
 * simulation (the public Atlantic RPC has no debug_traceCall), no
 * reputation system, one op per bundle, fixed-limit estimation
 * (the proven live limits below, not a simulation). It proves the
 * live transport path for our own ops; it is not a public bundler
 * and must stay loopback-only with a testnet-only beneficiary key.
 *
 * Safety: refuses any chain other than 688689, refuses base fee
 * above 1.5 gwei, projected net spend must stay under the cap
 * (default 0.05 PHRS). The beneficiary/signer key is read
 * in-memory from GASPASS_KEY_FILE (PRIVATE_KEY_A=... line), the
 * derived address must equal wallet A, and the key is never
 * printed or written anywhere.
 *
 * Usage:
 *   GASPASS_KEY_FILE=<pack> MODE=dry RPC_URL=http://127.0.0.1:18545 \
 *     npx tsx examples/atlantic-bundler-live.ts   # anvil fork of Atlantic
 *   GASPASS_KEY_FILE=<pack> MODE=live \
 *     npx tsx examples/atlantic-bundler-live.ts   # Atlantic itself
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  http,
  parseAbi,
  parseEventLogs,
  toHex,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getUserOperationHash } from 'viem/account-abstraction';
import { BundlerClient, GasPass, packUserOperation } from '../src/index.js';
import type { BundlerUserOperation } from '../src/bundler.js';

const CHAIN_ID = 688689;
const A = '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54' as Address;
const USER = '0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa' as Address;
const EP = '0x0000000071727De22E5E9d8BAf0edAc6f37da032' as Address;
const REGISTRY = '0x229470a14bb09BBc1f8830D8F1a1E5713fF47878' as Address;
const PAYMASTER = '0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7' as Address;
const POLICY = '0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3' as Hex;
const TARGET = '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983' as Address;
const CAP_WEI = 50_000_000_000_000_000n; // 0.05 PHRS owner cap
// Proven live limits (op5, HANDLEOPS_S2.md): declared total 1,170,000.
const ESTIMATE = {
  preVerificationGas: 20_000n,
  verificationGasLimit: 100_000n,
  callGasLimit: 100_000n,
  paymasterVerificationGasLimit: 300_000n,
  paymasterPostOpGasLimit: 650_000n,
};

const MODE = process.env.MODE ?? 'dry';
const RPC_URL =
  process.env.RPC_URL ?? (MODE === 'live' ? 'https://atlantic.dplabs-internal.com' : '');
if (!RPC_URL) throw new Error('RPC_URL required in dry mode (anvil fork)');
if (MODE === 'live' && !RPC_URL.includes('atlantic')) {
  throw new Error(`MODE=live but RPC_URL=${RPC_URL} is not Atlantic — refusing`);
}
if (MODE !== 'live' && RPC_URL.includes('atlantic.dplabs')) {
  throw new Error('dry mode must not point at live Atlantic — refusing');
}

function loadAccount() {
  const path = process.env.GASPASS_KEY_FILE;
  if (!path) throw new Error('GASPASS_KEY_FILE unset');
  const m = readFileSync(path, 'utf8').match(/^PRIVATE_KEY_A=(.+)$/m);
  if (!m) throw new Error('PRIVATE_KEY_A not found in key file');
  let k = m[1]!.trim();
  if (!k.startsWith('0x')) k = '0x' + k;
  const acct = privateKeyToAccount(k as Hex);
  if (acct.address.toLowerCase() !== A.toLowerCase()) {
    throw new Error(`derived address ${acct.address} != wallet A — refusing to sign`);
  }
  return acct;
}

const chain = defineChain({
  id: CHAIN_ID,
  name: 'Pharos Atlantic',
  nativeCurrency: { name: 'PHRS', symbol: 'PHRS', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});
const account = loadAccount();
const pub = createPublicClient({ chain, transport: http(RPC_URL) });
const wallet = createWalletClient({ account, chain, transport: http(RPC_URL) });

const handleOpsAbi = parseAbi([
  'function handleOps((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address payable beneficiary)',
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
  'function getNonce(address sender, uint192 key) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
]);

class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

function extractRevertData(err: unknown): Hex | undefined {
  let cur: unknown = err;
  for (let d = 0; d < 8 && cur !== null && typeof cur === 'object'; d++) {
    const o = cur as Record<string, unknown>;
    for (const c of [o.data, (o.cause as Record<string, unknown> | undefined)?.data]) {
      if (typeof c === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(c) && c.length % 2 === 0) {
        return c as Hex;
      }
      if (c !== null && typeof c === 'object') {
        const inner = (c as Record<string, unknown>).data;
        if (typeof inner === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(inner)) return inner as Hex;
      }
    }
    cur = o.cause;
  }
  return undefined;
}

const included = new Map<string, { op: BundlerUserOperation; receipt: Record<string, unknown>; blockNumber: bigint; blockHash: Hex; tx: Hex }>();
const requests: string[] = [];
let bundleTx: Hex | undefined;

async function sendUserOperation(params: unknown[]): Promise<Hex> {
  const [rawOp, entryPoint] = params as [BundlerUserOperation, unknown];
  if (typeof entryPoint !== 'string' || entryPoint.toLowerCase() !== EP.toLowerCase()) {
    throw new RpcFailure(-32505, `unsupported EntryPoint ${String(entryPoint)}`);
  }
  const packed = packUserOperation(rawOp);
  const userOpHash = getUserOperationHash({
    chainId: CHAIN_ID,
    entryPointAddress: EP,
    entryPointVersion: '0.7',
    userOperation: {
      sender: rawOp.sender,
      nonce: BigInt(rawOp.nonce),
      ...(rawOp.factory !== undefined
        ? { factory: rawOp.factory, factoryData: rawOp.factoryData ?? '0x' }
        : {}),
      callData: rawOp.callData,
      callGasLimit: BigInt(rawOp.callGasLimit),
      verificationGasLimit: BigInt(rawOp.verificationGasLimit),
      preVerificationGas: BigInt(rawOp.preVerificationGas),
      maxFeePerGas: BigInt(rawOp.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(rawOp.maxPriorityFeePerGas),
      paymaster: rawOp.paymaster,
      paymasterVerificationGasLimit: BigInt(rawOp.paymasterVerificationGasLimit),
      paymasterPostOpGasLimit: BigInt(rawOp.paymasterPostOpGasLimit),
      paymasterData: rawOp.paymasterData,
      signature: rawOp.signature,
    },
  });
  if (included.has(userOpHash.toLowerCase())) {
    throw new RpcFailure(-32500, `UserOperation ${userOpHash} already included`);
  }
  // Send-time simulation: refuse validation failures, never land a doomed bundle.
  try {
    await pub.simulateContract({
      address: EP,
      abi: handleOpsAbi,
      functionName: 'handleOps',
      args: [[packed], A],
      account: A,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message.split('\n')[0]!.slice(0, 500) : String(err);
    throw new RpcFailure(-32501, msg, extractRevertData(err));
  }
  const txHash = await wallet.writeContract({
    address: EP,
    abi: handleOpsAbi,
    functionName: 'handleOps',
    args: [[packed], A],
    account,
    chain,
    gas: 1_800_000n,
    maxFeePerGas: 2_000_000_000n,
    maxPriorityFeePerGas: 1n,
  });
  bundleTx = txHash;
  const txReceipt = await pub.waitForTransactionReceipt({ hash: txHash });
  const events = parseEventLogs({ abi: handleOpsAbi, eventName: 'UserOperationEvent', logs: txReceipt.logs })
    .filter((e) => e.address.toLowerCase() === EP.toLowerCase() && e.args.userOpHash.toLowerCase() === userOpHash.toLowerCase());
  if (events.length !== 1) {
    throw new RpcFailure(-32603, `bundle ${txHash} mined without exactly one UserOperationEvent (found ${events.length})`);
  }
  const ev = events[0]!.args;
  const receipt: Record<string, unknown> = {
    userOpHash,
    entryPoint: EP,
    sender: ev.sender,
    nonce: toHex(ev.nonce),
    actualGasCost: toHex(ev.actualGasCost),
    actualGasUsed: toHex(ev.actualGasUsed),
    success: ev.success,
    logs: txReceipt.logs.map((log) => ({
      address: log.address, topics: log.topics, data: log.data,
      blockNumber: toHex(log.blockNumber), transactionHash: log.transactionHash,
      transactionIndex: toHex(log.transactionIndex), blockHash: log.blockHash,
      logIndex: toHex(log.logIndex), removed: log.removed,
    })),
    receipt: {
      transactionHash: txHash, blockNumber: toHex(txReceipt.blockNumber),
      blockHash: txReceipt.blockHash, status: txReceipt.status === 'success' ? '0x1' : '0x0',
      gasUsed: toHex(txReceipt.gasUsed), from: txReceipt.from, to: txReceipt.to,
      contractAddress: txReceipt.contractAddress,
    },
  };
  included.set(userOpHash.toLowerCase(), { op: rawOp, receipt, blockNumber: txReceipt.blockNumber, blockHash: txReceipt.blockHash, tx: txHash });
  return userOpHash;
}

async function handle(method: string, params: unknown[]): Promise<unknown> {
  switch (method) {
    case 'eth_chainId': return toHex(CHAIN_ID);
    case 'eth_supportedEntryPoints': return [EP];
    case 'eth_estimateUserOperationGas':
      return Object.fromEntries(Object.entries(ESTIMATE).map(([k, v]) => [k, toHex(v)]));
    case 'eth_sendUserOperation': return sendUserOperation(params);
    case 'eth_getUserOperationReceipt': {
      const h = params[0];
      if (typeof h !== 'string') throw new RpcFailure(-32602, 'userOpHash must be a string');
      return included.get(h.toLowerCase())?.receipt ?? null;
    }
    case 'eth_getUserOperationByHash': {
      const h = params[0];
      if (typeof h !== 'string') throw new RpcFailure(-32602, 'userOpHash must be a string');
      const op = included.get(h.toLowerCase());
      if (!op) return null;
      return { userOperation: op.op, entryPoint: EP, blockNumber: toHex(op.blockNumber), blockHash: op.blockHash, transactionHash: op.tx };
    }
    default: throw new RpcFailure(-32601, `method not found: ${method}`);
  }
}

async function snapshot() {
  const [aBal, aNonce, userBal, epNonce, deposit, block] = await Promise.all([
    pub.getBalance({ address: A }),
    pub.getTransactionCount({ address: A }),
    pub.getBalance({ address: USER }),
    pub.readContract({ address: EP, abi: handleOpsAbi, functionName: 'getNonce', args: [USER, 0n] }),
    pub.readContract({ address: EP, abi: handleOpsAbi, functionName: 'balanceOf', args: [PAYMASTER] }),
    pub.getBlock({ blockTag: 'latest' }),
  ]);
  return {
    block: block.number.toString(), baseFeePerGas: (block.baseFeePerGas ?? 0n).toString(),
    aBalanceWei: aBal.toString(), aNonce, userBalanceWei: userBal.toString(),
    epNonce: epNonce.toString(), paymasterDepositWei: deposit.toString(),
  };
}

async function main() {
  const chainId = await pub.getChainId();
  if (chainId !== CHAIN_ID) throw new Error(`chainId ${chainId} != ${CHAIN_ID} — refusing`);
  const before = await snapshot();
  if (BigInt(before.baseFeePerGas) > 1_500_000_000n) {
    throw new Error(`baseFee ${before.baseFeePerGas} > 1.5 gwei gate — refusing`);
  }
  // Projected worst net: reserve (~400k gas) + bundle (~700k gas) at 2 gwei,
  // minus beneficiary refund; gross bound is what we gate on.
  const projectedGrossWei = 1_100_000n * 2_000_000_000n;
  if (projectedGrossWei > CAP_WEI) throw new Error('projected gross exceeds 0.05 PHRS cap');

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      void (async () => {
        let id: unknown = null;
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { id?: unknown; method?: unknown; params?: unknown };
          id = parsed.id ?? null;
          const method = typeof parsed.method === 'string' ? parsed.method : '';
          const params = Array.isArray(parsed.params) ? parsed.params : [];
          requests.push(method);
          const result = await handle(method, params);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
        } catch (err) {
          const f = err instanceof RpcFailure ? err : new RpcFailure(-32603, err instanceof Error ? err.message.split('\n')[0]!.slice(0, 500) : String(err));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: f.code, message: f.message, ...(f.data !== undefined ? { data: f.data } : {}) } }));
        }
      })();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const bundlerUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const gp = await GasPass.init({
      walletClient: wallet,
      policyId: POLICY,
      accountAddress: USER,
      sponsorshipProvider: {
        bundlerUrl,
        registryAddress: REGISTRY,
        paymasterAddress: PAYMASTER,
        entryPointAddress: EP,
        rpcUrl: RPC_URL,
        chainId: CHAIN_ID,
      },
      publicClient: pub,
      // LiveAccount validates a raw userOpHash signature (proven on-chain, op5).
      signUserOp: async ({ userOpHash }) => account.sign({ hash: userOpHash }),
      userOpReceiptPollMs: 500,
      userOpReceiptTimeoutMs: 120_000,
    });
    const data = encodeFunctionData({
      abi: parseAbi(['function run(uint256)']),
      functionName: 'run',
      args: [1n],
    });
    const result = await gp.execute({ to: TARGET, data });
    const after = await snapshot();

    // Independent verification, not via the bundler's own word.
    const client = new BundlerClient(bundlerUrl);
    const byHash = await client.getUserOperationByHash(result.userOpHash);
    const txReceipt = bundleTx ? await pub.getTransactionReceipt({ hash: bundleTx }) : null;
    const uoe = txReceipt
      ? parseEventLogs({ abi: handleOpsAbi, eventName: 'UserOperationEvent', logs: txReceipt.logs })
      : [];

    const out = {
      mode: MODE, rpcUrl: MODE === 'live' ? RPC_URL : 'anvil-fork-of-atlantic',
      bundlerUrl, bundlerMethods: requests,
      before, after,
      userOpHash: result.userOpHash,
      bundleTxHash: bundleTx ?? null,
      sdkTransactionHash: result.transactionHash,
      receiptSuccess: result.receipt.success,
      receiptNonce: result.receipt.nonce.toString(),
      actualGasCostWei: result.receipt.actualGasCost.toString(),
      actualGasUsed: result.receipt.actualGasUsed.toString(),
      bundleGasUsed: txReceipt?.gasUsed.toString() ?? null,
      bundleStatus: txReceipt?.status ?? null,
      bundleBlock: txReceipt?.blockNumber.toString() ?? null,
      effectiveGasPriceWei: txReceipt?.effectiveGasPrice?.toString() ?? null,
      uoeCount: uoe.length,
      uoeSuccess: uoe[0]?.args.success ?? null,
      uoeActualGasCostWei: uoe[0]?.args.actualGasCost.toString() ?? null,
      byHashTx: byHash?.transactionHash ?? null,
      netSpendWei: (BigInt(before.aBalanceWei) - BigInt(after.aBalanceWei)).toString(),
      senderBalanceDeltaWei: (BigInt(after.userBalanceWei) - BigInt(before.userBalanceWei)).toString(),
      depositDeltaWei: (BigInt(before.paymasterDepositWei) - BigInt(after.paymasterDepositWei)).toString(),
      capWei: CAP_WEI.toString(),
    };
    console.log(JSON.stringify(out, null, 2));
    if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out, null, 2) + '\n');
    if (!result.receipt.success) throw new Error('UserOp receipt success=false');
    if (BigInt(out.netSpendWei) > CAP_WEI) throw new Error('net spend exceeded cap');
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

main().catch((err) => {
  console.error('FAILED:', err instanceof Error ? err.message : String(err));
  if (bundleTx) console.error('bundleTx (may have landed):', bundleTx);
  console.error('bundlerMethods:', requests.join(','));
  process.exit(1);
});
