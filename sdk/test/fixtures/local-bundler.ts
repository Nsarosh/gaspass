/**
 * local-bundler.ts — a LOCAL, self-hosted ERC-4337 bundler shim for tests.
 *
 * What this is: a real HTTP JSON-RPC server bound to 127.0.0.1 on an
 * ephemeral port, implementing the bundler methods the SDK calls
 * (`eth_chainId`, `eth_supportedEntryPoints`,
 * `eth_estimateUserOperationGas`, `eth_sendUserOperation`,
 * `eth_getUserOperationReceipt`, `eth_getUserOperationByHash`)
 * against a local anvil chain. `eth_sendUserOperation` simulates
 * `EntryPoint.handleOps` first (a validation failure is refused with
 * JSON-RPC error -32501 and the EntryPoint's revert data, the way a
 * real bundler refuses at send time instead of landing a doomed
 * bundle), then submits the real `handleOps` transaction from the
 * beneficiary EOA and builds the UserOp receipt from the mined
 * transaction's real `UserOperationEvent` log — sender, nonce,
 * success, actualGasCost and actualGasUsed are read off-chain, never
 * synthesized, and `logs` carries the bundle transaction's real logs.
 *
 * What this is NOT (read before citing it):
 * - NOT Rundler, NOT Alto, NOT any production bundler. There is no
 *   mempool, no ERC-7562 simulation/tracing (`debug_traceCall`), no
 *   reputation/stake system, no bundle packing (one op per bundle),
 *   and gas estimation returns configured fixed limits instead of
 *   simulating. A passing test against this shim proves the SDK's
 *   `execute()` transport path end to end on a local chain; it proves
 *   nothing about a real bundler's behaviour.
 * - NOT Atlantic. It refuses to start for any chain ID other than
 *   anvil's 31337, binds loopback only, and the beneficiary is anvil's
 *   public well-known test account. There is no public ERC-4337
 *   bundler for Pharos Atlantic and live bundler transport remains
 *   unproven (docs/BUNDLER.md §7/§10, docs/LIMITATIONS.md item 6).
 * - Test fixture only: it lives under sdk/test/, is not exported by
 *   the package, and must never be pointed at a live network.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  parseAbi,
  parseEventLogs,
  toHex,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { getUserOperationHash } from 'viem/account-abstraction';
import { packUserOperation } from '../../src/index.js';
import type { BundlerUserOperation } from '../../src/bundler.js';

const handleOpsAbi = parseAbi([
  'function handleOps((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address payable beneficiary)',
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
]);

/** Anvil's default chain ID — the only chain this shim will serve. */
export const LOCAL_BUNDLER_CHAIN_ID = 31337;

export interface LocalBundlerEstimate {
  preVerificationGas: bigint;
  verificationGasLimit: bigint;
  callGasLimit: bigint;
  paymasterVerificationGasLimit: bigint;
  paymasterPostOpGasLimit: bigint;
}

/**
 * Fixed limits returned by `eth_estimateUserOperationGas`. These are
 * the local deployment's proven limits (sdk/examples/local-deploy.ts),
 * NOT a simulation result — see the header. The paymaster limits sit
 * exactly on the paymaster's enforced floors (300k / 650k).
 */
export const LOCAL_BUNDLER_DEFAULT_ESTIMATE: LocalBundlerEstimate = {
  preVerificationGas: 100_000n,
  verificationGasLimit: 500_000n,
  callGasLimit: 200_000n,
  paymasterVerificationGasLimit: 300_000n,
  paymasterPostOpGasLimit: 650_000n,
};

export interface LocalBundlerOptions {
  publicClient: PublicClient;
  /** Bundle submitter (beneficiary) wallet — anvil account #0 locally. */
  walletClient: WalletClient;
  beneficiary: Address;
  entryPointAddress: Address;
  chain: Chain;
  /** Must be 31337; anything else is refused (see header). */
  chainId: number;
  estimate?: LocalBundlerEstimate;
}

export interface LocalBundler {
  url: string;
  /** Every JSON-RPC request received, in order. */
  requests: { method: string; params: unknown[] }[];
  close: () => Promise<void>;
}

interface IncludedOp {
  userOperation: BundlerUserOperation;
  receiptResult: Record<string, unknown>;
  blockNumber: bigint;
  blockHash: Hex;
  transactionHash: Hex;
}

class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

/** Walk a viem error's cause chain for raw revert data (hex, >= 4 bytes). */
function extractRevertData(err: unknown): Hex | undefined {
  let current: unknown = err;
  for (let depth = 0; depth < 8 && current !== null && typeof current === 'object'; depth++) {
    const o = current as Record<string, unknown>;
    for (const candidate of [o.data, (o.cause as Record<string, unknown> | undefined)?.data]) {
      if (
        typeof candidate === 'string' &&
        /^0x[0-9a-fA-F]{8,}$/.test(candidate) &&
        candidate.length % 2 === 0
      ) {
        return candidate as Hex;
      }
      if (candidate !== null && typeof candidate === 'object') {
        const inner = (candidate as Record<string, unknown>).data;
        if (typeof inner === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(inner) && inner.length % 2 === 0) {
          return inner as Hex;
        }
      }
    }
    current = o.cause;
  }
  return undefined;
}

function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // viem messages are multi-line reports; the first line carries the
  // revert reason (e.g. "The contract function ... reverted with ...").
  return raw.split('\n')[0]?.slice(0, 500) ?? 'unknown error';
}

export async function startLocalBundler(options: LocalBundlerOptions): Promise<LocalBundler> {
  if (options.chainId !== LOCAL_BUNDLER_CHAIN_ID) {
    throw new Error(
      `local-bundler shim serves anvil (chain ${LOCAL_BUNDLER_CHAIN_ID}) only; refusing chain ${options.chainId}. ` +
        'It is a test fixture, not a bundler for any live network (docs/BUNDLER.md).',
    );
  }
  const estimate = options.estimate ?? LOCAL_BUNDLER_DEFAULT_ESTIMATE;
  const included = new Map<string, IncludedOp>();
  const requests: LocalBundler['requests'] = [];
  // Serialize sends: one beneficiary EOA, so concurrent handleOps
  // submissions would race on its nonce.
  let sendQueue: Promise<unknown> = Promise.resolve();

  const assertEntryPoint = (value: unknown): void => {
    if (
      typeof value !== 'string' ||
      value.toLowerCase() !== options.entryPointAddress.toLowerCase()
    ) {
      throw new RpcFailure(
        -32505,
        `unsupported EntryPoint ${String(value)}; this bundler serves ${options.entryPointAddress}`,
      );
    }
  };

  async function sendUserOperation(params: unknown[]): Promise<Hex> {
    const [rawOp, entryPoint] = params as [BundlerUserOperation, unknown];
    assertEntryPoint(entryPoint);
    if (rawOp === null || typeof rawOp !== 'object') {
      throw new RpcFailure(-32602, 'eth_sendUserOperation params[0] must be a UserOperation object');
    }
    let packed: ReturnType<typeof packUserOperation>;
    let userOpHash: Hex;
    try {
      packed = packUserOperation(rawOp);
      userOpHash = getUserOperationHash({
        chainId: options.chainId,
        entryPointAddress: options.entryPointAddress,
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
    } catch (err) {
      throw new RpcFailure(-32602, `malformed UserOperation: ${errorMessage(err)}`);
    }
    if (included.has(userOpHash.toLowerCase())) {
      throw new RpcFailure(-32500, `UserOperation ${userOpHash} already included`);
    }

    // Send-time simulation, bundler-style: a validation failure is
    // refused here with the EntryPoint revert data instead of being
    // landed as a reverted bundle. (An inner-call revert does NOT
    // revert handleOps; it lands with success=false in the event.)
    try {
      await options.publicClient.simulateContract({
        address: options.entryPointAddress,
        abi: handleOpsAbi,
        functionName: 'handleOps',
        args: [[packed], options.beneficiary],
        account: options.beneficiary,
      });
    } catch (err) {
      throw new RpcFailure(-32501, errorMessage(err), extractRevertData(err));
    }

    const txHash = await options.walletClient.writeContract({
      address: options.entryPointAddress,
      abi: handleOpsAbi,
      functionName: 'handleOps',
      args: [[packed], options.beneficiary],
      account: options.beneficiary,
      chain: options.chain,
    });
    const txReceipt = await options.publicClient.waitForTransactionReceipt({ hash: txHash });
    const events = parseEventLogs({
      abi: handleOpsAbi,
      eventName: 'UserOperationEvent',
      logs: txReceipt.logs,
    }).filter(
      (e) =>
        e.address.toLowerCase() === options.entryPointAddress.toLowerCase() &&
        e.args.userOpHash.toLowerCase() === userOpHash.toLowerCase(),
    );
    if (events.length !== 1) {
      throw new RpcFailure(
        -32603,
        `bundle tx ${txHash} mined without exactly one UserOperationEvent for ${userOpHash} (found ${events.length})`,
      );
    }
    const event = events[0]!.args;
    const receiptResult: Record<string, unknown> = {
      userOpHash,
      entryPoint: options.entryPointAddress,
      sender: event.sender,
      nonce: toHex(event.nonce),
      actualGasCost: toHex(event.actualGasCost),
      actualGasUsed: toHex(event.actualGasUsed),
      success: event.success,
      // The bundle transaction's real logs, JSON-RPC serialized.
      logs: txReceipt.logs.map((log) => ({
        address: log.address,
        topics: log.topics,
        data: log.data,
        blockNumber: toHex(log.blockNumber),
        transactionHash: log.transactionHash,
        transactionIndex: toHex(log.transactionIndex),
        blockHash: log.blockHash,
        logIndex: toHex(log.logIndex),
        removed: log.removed,
      })),
      receipt: {
        transactionHash: txHash,
        blockNumber: toHex(txReceipt.blockNumber),
        blockHash: txReceipt.blockHash,
        status: txReceipt.status === 'success' ? '0x1' : '0x0',
        gasUsed: toHex(txReceipt.gasUsed),
        from: txReceipt.from,
        to: txReceipt.to,
        contractAddress: txReceipt.contractAddress,
      },
    };
    included.set(userOpHash.toLowerCase(), {
      userOperation: rawOp,
      receiptResult,
      blockNumber: txReceipt.blockNumber,
      blockHash: txReceipt.blockHash,
      transactionHash: txHash,
    });
    return userOpHash;
  }

  async function handle(method: string, params: unknown[]): Promise<unknown> {
    switch (method) {
      case 'eth_chainId':
        return toHex(options.chainId);
      case 'eth_supportedEntryPoints':
        return [options.entryPointAddress];
      case 'eth_estimateUserOperationGas': {
        assertEntryPoint(params[1]);
        return {
          preVerificationGas: toHex(estimate.preVerificationGas),
          verificationGasLimit: toHex(estimate.verificationGasLimit),
          callGasLimit: toHex(estimate.callGasLimit),
          paymasterVerificationGasLimit: toHex(estimate.paymasterVerificationGasLimit),
          paymasterPostOpGasLimit: toHex(estimate.paymasterPostOpGasLimit),
        };
      }
      case 'eth_sendUserOperation': {
        const run = sendQueue.then(
          () => sendUserOperation(params),
          () => sendUserOperation(params),
        );
        sendQueue = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      }
      case 'eth_getUserOperationReceipt': {
        const hash = params[0];
        if (typeof hash !== 'string') throw new RpcFailure(-32602, 'userOpHash must be a string');
        return included.get(hash.toLowerCase())?.receiptResult ?? null;
      }
      case 'eth_getUserOperationByHash': {
        const hash = params[0];
        if (typeof hash !== 'string') throw new RpcFailure(-32602, 'userOpHash must be a string');
        const op = included.get(hash.toLowerCase());
        if (op === undefined) return null;
        return {
          userOperation: op.userOperation,
          entryPoint: options.entryPointAddress,
          blockNumber: toHex(op.blockNumber),
          blockHash: op.blockHash,
          transactionHash: op.transactionHash,
        };
      }
      default:
        throw new RpcFailure(-32601, `method not found: ${method}`);
    }
  }

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size <= 1024 * 1024) chunks.push(c);
    });
    req.on('end', () => {
      void (async () => {
        let id: unknown = null;
        try {
          if (size > 1024 * 1024) throw new RpcFailure(-32600, 'request body too large');
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            id?: unknown;
            method?: unknown;
            params?: unknown;
          };
          id = parsed.id ?? null;
          const method = typeof parsed.method === 'string' ? parsed.method : '';
          const params = Array.isArray(parsed.params) ? parsed.params : [];
          requests.push({ method, params });
          const result = await handle(method, params);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
        } catch (err) {
          const failure =
            err instanceof RpcFailure
              ? err
              : new RpcFailure(-32603, errorMessage(err));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              error: {
                code: failure.code,
                message: failure.message,
                ...(failure.data !== undefined ? { data: failure.data } : {}),
              },
            }),
          );
        }
      })();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
