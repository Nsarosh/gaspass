/**
 * local-deploy.ts — deploy the whole GasPass system on a local anvil
 * chain, for the SDK example (`sponsored-call.ts`) and the vitest suite
 * (test/*.test.ts) ONLY.
 *
 * Local development only: anvil (chain ID 31337), the REAL contracts
 * (GasPassRegistry / GasPassPaymaster / GasStreamController / GasPassNFT /
 * SelfDefendingController from the Foundry build output in `../out/`),
 * the REAL canonical EntryPoint v0.7.0 + SimpleAccountFactory from
 * `@account-abstraction/contracts@0.7.0` (the same bytecode Pharos
 * lists as canonical on Atlantic — the project's own forge tests only
 * have a MockEntryPoint with no `handleOps`, so a local round-trip
 * cannot use it), and a real `MockTarget` allowlisted call target from
 * the project's own test harness (`tests/helpers/GasPassHarness.sol`).
 * No mocks stand in for any GasPass contract or for the EntryPoint.
 *
 * The two "accounts" are anvil's public, well-known test keys
 * (account #0 = deployer/sponsor, #1 = smart-account owner). They are
 * the standard Hardhat/anvil test keys, funded only on the local anvil
 * chain — they must NEVER be used on any live network, and no real
 * secret is involved. The example/tests never touch testnet.
 *
 * Policy caps here are deliberately LOOSE (maxGasPerTx 1,000,000) so
 * the local demo is not fighting the gas bound; production policies
 * must set tight caps (ARCHITECTURE.md §2.3 — on Pharos the sponsor is
 * charged by gas_limit).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  http,
  parseAbi,
  parseEther,
  parseEventLogs,
  toFunctionSelector,
  zeroAddress,
  type Abi,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { gasPassRegistryAbi } from '../src/abis.generated.js';
import { gasPassPaymasterAbi } from '../src/inspection-abis.generated.js';

/** Local anvil chain (default `anvil` settings). */
export const LOCAL_CHAIN_ID = 31337;
export const LOCAL_RPC_URL = 'http://127.0.0.1:8545';

export const localChain: Chain = defineChain({
  id: LOCAL_CHAIN_ID,
  name: 'Anvil Local',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [LOCAL_RPC_URL] } },
});

/**
 * Anvil's public well-known test keys (Hardhat/anvil defaults).
 * Local-only test keys — never funded on, or used for, any live network.
 */
export const DEPLOYER_PRIVATE_KEY =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as Hex;
export const USER_PRIVATE_KEY =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as Hex;
export const deployerAccount = privateKeyToAccount(DEPLOYER_PRIVATE_KEY);
export const userAccount = privateKeyToAccount(USER_PRIVATE_KEY);

const here = dirname(fileURLToPath(import.meta.url));
const sdkRoot = join(here, '..');
const projectRoot = join(sdkRoot, '..');

interface ArtifactJson {
  abi: Abi;
  bytecode: Hex;
}

/** Foundry artifacts nest bytecode as `{ object: '0x...' }`; Hardhat artifacts use a plain string. */
function artifactBytecode(parsed: { bytecode?: unknown }): Hex {
  if (typeof parsed.bytecode === 'string') return parsed.bytecode as Hex;
  if (
    typeof parsed.bytecode === 'object' &&
    parsed.bytecode !== null &&
    typeof (parsed.bytecode as { object?: unknown }).object === 'string'
  ) {
    return (parsed.bytecode as { object: string }).object as Hex;
  }
  throw new Error('Artifact has no bytecode string.');
}

function readArtifact(relativePath: string): ArtifactJson {
  const full = join(projectRoot, relativePath);
  const parsed = JSON.parse(readFileSync(full, 'utf8')) as {
    abi?: unknown;
    bytecode?: unknown;
  };
  if (!Array.isArray(parsed.abi)) {
    throw new Error(`GasPass SDK local-deploy: bad artifact at ${full}. Run \`forge build\` first.`);
  }
  return { abi: parsed.abi as Abi, bytecode: artifactBytecode(parsed) };
}

function readNodeArtifact(relativePath: string): ArtifactJson {
  const full = join(sdkRoot, relativePath);
  const parsed = JSON.parse(readFileSync(full, 'utf8')) as {
    abi?: unknown;
    bytecode?: unknown;
  };
  if (!Array.isArray(parsed.abi)) {
    throw new Error(`GasPass SDK local-deploy: bad artifact at ${full}.`);
  }
  return { abi: parsed.abi as Abi, bytecode: artifactBytecode(parsed) };
}

/** Minimal ABIs for the AA artifacts (fragments, not the full JSON ABI). */
const entryPointDepositAbi = parseAbi(['function depositTo(address account) payable']);
const entryPointHandleOpsAbi = parseAbi([
  'function handleOps((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address payable beneficiary)',
]);
const simpleAccountFactoryAbi = parseAbi([
  'function createAccount(address owner, uint256 salt) returns (address)',
  'function getAddress(address owner, uint256 salt) view returns (address)',
]);

/** Resolve the anvil binary: $ANVIL_BIN, ~/.foundry/bin/anvil, or PATH. */
export function resolveAnvilBin(): string {
  if (process.env.ANVIL_BIN !== undefined && process.env.ANVIL_BIN !== '') {
    return process.env.ANVIL_BIN;
  }
  const foundryBin = join(process.env.HOME ?? '', '.foundry', 'bin', 'anvil');
  if (existsSync(foundryBin)) return foundryBin;
  return 'anvil';
}

/** Start anvil on 127.0.0.1:8545 (chain 31337); resolves once the RPC answers. */export async function startAnvil(): Promise<ChildProcess> {
  const bin = resolveAnvilBin();
  const proc = spawn(bin, ['--port', '8545', '--chain-id', String(LOCAL_CHAIN_ID), '--silent'], {
    stdio: 'ignore',
  });
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      const res = await fetch(LOCAL_RPC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      });
      if (res.ok) return proc;
    } catch {
      // Not up yet.
    }
    if (Date.now() >= deadline) {
      proc.kill();
      throw new Error(
        `GasPass SDK local-deploy: anvil (${bin}) did not answer on ${LOCAL_RPC_URL} within 20s.`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export function stopAnvil(proc: ChildProcess): void {
  proc.kill('SIGTERM');
}

export interface LocalDeployment {
  rpcUrl: string;
  chainId: number;
  entryPointAddress: Address;
  factoryAddress: Address;
  registryAddress: Address;
  paymasterAddress: Address;
  streamControllerAddress: Address;
  defenderAddress: Address;
  reservationAddress: Address;
  nftAddress: Address;
  targetAddress: Address;
  /** The user's counterfactual SimpleAccount address (deployed by the first UserOp). */
  accountAddress: Address;
  /** factory ++ createAccount(owner, salt) — the account's initCode for the first UserOp. */
  initCode: Hex;
  policyId: Hex;
  /** Sponsor == deployer (anvil account #0). */
  sponsorAddress: Address;
  /** Smart-account owner (anvil account #1) — signs the UserOps. */
  userOwnerAddress: Address;
  publicClient: PublicClient;
  deployerClient: WalletClient;
  userClient: WalletClient;
  /** Explicit gas limits for the local UserOps (no bundler estimation locally). */
  gasLimits: {
    callGasLimit: bigint;
    verificationGasLimit: bigint;
    preVerificationGas: bigint;
  };
  paymasterVerificationGasLimit: bigint;
  paymasterPostOpGasLimit: bigint;
}

/** Deploy everything and set up one active policy authorizing the account. */
export async function deployLocalSystem(rpcUrl: string = LOCAL_RPC_URL): Promise<LocalDeployment> {
  const publicClient = createPublicClient({ chain: localChain, transport: http(rpcUrl) });
  const deployerClient = createWalletClient({
    account: deployerAccount,
    chain: localChain,
    transport: http(rpcUrl),
  });
  const userClient = createWalletClient({
    account: userAccount,
    chain: localChain,
    transport: http(rpcUrl),
  });

  const entryPointArtifact = readNodeArtifact(
    'node_modules/@account-abstraction/contracts/artifacts/EntryPoint.json',
  );
  const factoryArtifact = readNodeArtifact(
    'node_modules/@account-abstraction/contracts/artifacts/SimpleAccountFactory.json',
  );
  const registryArtifact = readArtifact('out/GasPassRegistry.sol/GasPassRegistry.json');
  const paymasterArtifact = readArtifact('out/GasPassPaymaster.sol/GasPassPaymaster.json');
  const streamArtifact = readArtifact('out/GasStreamController.sol/GasStreamController.json');
  const nftArtifact = readArtifact('out/GasPassNFT.sol/GasPassNFT.json');
  const defenderArtifact = readArtifact(
    'out/SelfDefendingController.sol/SelfDefendingController.json',
  );
  const reservationArtifact = readArtifact(
    'out/SponsorshipReservation.sol/SponsorshipReservation.json',
  );
  const targetArtifact = readArtifact('out/GasPassHarness.sol/MockTarget.json');

  const deploy = async (
    abi: Abi,
    bytecode: Hex,
    args: readonly unknown[] = [],
  ): Promise<Address> => {
    const hash = await deployerClient.deployContract({
      abi,
      bytecode,
      args: args as never,
      account: deployerAccount,
      chain: localChain,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.contractAddress === null || receipt.contractAddress === undefined) {
      throw new Error('GasPass SDK local-deploy: deployment produced no contract address.');
    }
    return receipt.contractAddress;
  };

  // 1. Canonical ERC-4337 v0.7 EntryPoint + SimpleAccountFactory.
  const entryPointAddress = await deploy(
    entryPointArtifact.abi,
    entryPointArtifact.bytecode,
  );
  const factoryAddress = await deploy(factoryArtifact.abi, factoryArtifact.bytecode, [
    entryPointAddress,
  ]);

  // 2. GasPass contracts (same order as tests/helpers/GasPassHarness.sol).
  const registryAddress = await deploy(registryArtifact.abi, registryArtifact.bytecode);
  const defenderAddress = await deploy(defenderArtifact.abi, defenderArtifact.bytecode, [
    registryAddress,
  ]);
  const streamControllerAddress = await deploy(streamArtifact.abi, streamArtifact.bytecode, [
    deployerAccount.address,
    registryAddress,
  ]);
  const nftAddress = await deploy(nftArtifact.abi, nftArtifact.bytecode, [
    'https://example.invalid/gaspass/{id}.json',
    deployerAccount.address,
  ]);
  const paymasterAddress = await deploy(paymasterArtifact.abi, paymasterArtifact.bytecode, [
    entryPointAddress,
    registryAddress,
    defenderAddress,
    streamControllerAddress,
    deployerAccount.address,
    zeroAddress, // no guardian
    900, // validityWindow seconds (15 min)
  ]);
  // Reservation ledger (Phase 8.3, R8): wired into the paymaster so the
  // SDK's pre-reservation path has a live contract locally. The user
  // EOA (account #1) and the deployer are both granted the reserver
  // role: the SDK sends reserve() from the wallet account, and the
  // contract allows a reserver (or the user themself) to reserve.
  const reservationAddress = await deploy(reservationArtifact.abi, reservationArtifact.bytecode, [
    registryAddress,
    streamControllerAddress,
    paymasterAddress,
    deployerAccount.address,
  ]);
  const setReservationAbi = parseAbi(['function setReservation(address reservation_)']);
  const setReservationHash = await deployerClient.writeContract({
    address: paymasterAddress,
    abi: setReservationAbi,
    functionName: 'setReservation',
    args: [reservationAddress],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: setReservationHash });
  const setReserverAbi = parseAbi(['function setReserver(address reserver, bool allowed)']);
  for (const reserver of [deployerAccount.address, userAccount.address]) {
    const hash = await deployerClient.writeContract({
      address: reservationAddress,
      abi: setReserverAbi,
      functionName: 'setReserver',
      args: [reserver, true],
      account: deployerAccount,
      chain: localChain,
    });
    await publicClient.waitForTransactionReceipt({ hash });
  }
  const targetAddress = await deploy(targetArtifact.abi, targetArtifact.bytecode);

  // 3. Wire the NFT into the registry (admin-only; deployer is admin).
  const setTokenHash = await deployerClient.writeContract({
    address: registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'setEntitlementToken',
    args: [nftAddress],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: setTokenHash });

  // 4. Fund the paymaster's EntryPoint deposit (the physical backstop).
  // Anyone may deposit FOR the paymaster — the paymaster itself needs no ETH.
  const depositHash = await deployerClient.writeContract({
    address: entryPointAddress,
    abi: entryPointDepositAbi,
    functionName: 'depositTo',
    args: [paymasterAddress],
    value: parseEther('10'),
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: depositHash });

  // 5. Counterfactual SimpleAccount for the user owner (salt 0).
  const accountAddress = await publicClient.readContract({
    address: factoryAddress,
    abi: simpleAccountFactoryAbi,
    functionName: 'getAddress',
    args: [userAccount.address, 0n],
  });
  const initCode = (
    factoryAddress +
    encodeFunctionData({
      abi: simpleAccountFactoryAbi,
      functionName: 'createAccount',
      args: [userAccount.address, 0n],
    }).slice(2)
  ) as Hex;

  // 6. Policy: no entitlement required, loose local caps, target.foo/bar allowlisted.
  const fooSelector = toFunctionSelector('foo()');
  const barSelector = toFunctionSelector('bar(uint256)');
  const policy = {
    policyId: `0x${'00'.repeat(32)}` as Hex, // registry assigns the real ID (input must be 0)
    sponsor: deployerAccount.address,
    paymaster: paymasterAddress,
    entitlementTokenId: 0n,
    maxGasPerTx: 1_000_000n,
    maxCallGasLimit: 300_000n,
    maxVerificationGasLimit: 500_000n,
    maxPreVerificationGas: 100_000n,
    maxSpendPerTx: parseEther('1'),
    perUserCap: parseEther('10'),
    sponsorBudget: parseEther('100'),
    txCountCap: 0n,
    dailyTxLimit: 0n,
    dailySpendLimit: 0n,
    windowSeconds: 0n,
    maxTxPerWindow: 0n,
    allowedTargets: [targetAddress],
    allowedSelectors: [fooSelector, barSelector],
    expiry: 0n,
    status: 0, // DRAFT — createPolicy forces DRAFT regardless
    // Phase 8.4: mandatory pre-reservation is OFF for the local
    // deployment (opt-in reservation behaviour). The field must be
    // present: the generated registry ABI now carries it, and viem
    // rejects an undefined bool when encoding createPolicy args.
    requiresReservation: false,
  };
  const createHash = await deployerClient.writeContract({
    address: registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'createPolicy',
    args: [policy],
    account: deployerAccount,
    chain: localChain,
  });
  const createReceipt = await publicClient.waitForTransactionReceipt({ hash: createHash });
  const created = parseEventLogs({
    abi: gasPassRegistryAbi,
    eventName: 'PolicyCreated',
    logs: createReceipt.logs,
  });
  const policyId = created[0]?.args.policyId as Hex | undefined;
  if (policyId === undefined) {
    throw new Error('GasPass SDK local-deploy: PolicyCreated event not found in createPolicy receipt.');
  }

  // 7. Authorize the account, then activate the policy (deployer is admin).
  const authHash = await deployerClient.writeContract({
    address: registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'authorizeUser',
    args: [policyId, accountAddress, 0n],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: authHash });
  const activateHash = await deployerClient.writeContract({
    address: registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'activatePolicy',
    args: [policyId],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: activateHash });

  // 8. Allowlist the policy on the paymaster (Phase 8.5, 8.5-CRIT-2:
  // the paymaster's policy allowlist defaults to DENY — a policy
  // spends the shared EntryPoint deposit ONLY while explicitly
  // allowlisted by the paymaster owner, even when ACTIVE in the
  // registry. Without this call every sponsored UserOp reverts
  // PolicyNotAllowlisted at validation. The deployer is the
  // paymaster owner here.)
  const allowlistHash = await deployerClient.writeContract({
    address: paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'setPolicyAllowed',
    args: [policyId, true],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: allowlistHash });

  return {
    rpcUrl,
    chainId: LOCAL_CHAIN_ID,
    entryPointAddress,
    factoryAddress,
    registryAddress,
    paymasterAddress,
    streamControllerAddress,
    defenderAddress,
    reservationAddress,
    nftAddress,
    targetAddress,
    accountAddress,
    initCode,
    policyId,
    sponsorAddress: deployerAccount.address,
    userOwnerAddress: userAccount.address,
    publicClient,
    deployerClient,
    userClient,
    gasLimits: {
      callGasLimit: 200_000n,
      verificationGasLimit: 500_000n,
      preVerificationGas: 100_000n,
    },
    paymasterVerificationGasLimit: 300_000n,
    paymasterPostOpGasLimit: 650_000n,
  };
}

/**
 * Submit one packed UserOp by calling EntryPoint `handleOps` directly
 * from the deployer EOA (the bundle submitter / beneficiary).
 *
 * This is the documented stopgap for local development only
 * (docs/BUNDLER.md §5.5): it bypasses mempool simulation/reputation,
 * `eth_estimateUserOperationGas`, and the SDK's standard bundler
 * interface. It is NEVER the delivery path — production submissions go
 * through `GasPass.execute()` and a self-hosted Rundler/Alto bundler.
 * The example uses it only because no bundler runs locally, so the
 * bundler transport (`eth_sendUserOperation`) is explicitly NOT proven
 * by the example; what IS proven is the on-chain path
 * (validatePaymasterUserOp → execute → postOp settlement).
 */
export async function submitUserOpDirect(
  deployment: LocalDeployment,
  packedOp: {
    sender: Address;
    nonce: bigint;
    initCode: Hex;
    callData: Hex;
    accountGasLimits: Hex;
    preVerificationGas: bigint;
    gasFees: Hex;
    paymasterAndData: Hex;
    signature: Hex;
  },
): Promise<Hex> {
  const hash = await deployment.deployerClient.writeContract({
    address: deployment.entryPointAddress,
    abi: entryPointHandleOpsAbi,
    functionName: 'handleOps',
    args: [[packedOp], deployment.sponsorAddress],
    account: deployerAccount,
    chain: localChain,
  });
  await deployment.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
