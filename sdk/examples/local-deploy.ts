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
  keccak256,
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
import {
  gasPassPaymasterAbi,
  gasStreamControllerAbi,
} from '../src/inspection-abis.generated.js';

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

interface LinkReference {
  start: number;
  length: number;
}

interface ArtifactJson {
  abi: Abi;
  bytecode: Hex;
  /** solc link references, keyed `sourceFile -> libraryName -> [{start, length}]` (byte offsets). */
  linkReferences?: Record<string, Record<string, LinkReference[]>>;
  /** Deployed (runtime) bytecode, when the artifact carries it. */
  deployedBytecode?: Hex;
  /** solc link references of the DEPLOYED bytecode (fewer than the
      creation-code references: init-code-only sites are absent). */
  deployedLinkReferences?: Record<string, Record<string, LinkReference[]>>;
}

/** Phase 8.5.10 (CH-47): the paymaster's deployed code must hold the
    library address at exactly this many sites (creation code lists
    18 — the extra site is init-code-only; 17 since the R-23 F-A
    requireStreamBounds library call). */
const EXPECTED_LINK_SITES = 17;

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

/** The bytecode hex of a raw artifact value (string or `{ object }`), or undefined. */
function artifactBytecodeValue(value: unknown): Hex | undefined {
  if (typeof value === 'string') return value as Hex;
  if (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { object?: unknown }).object === 'string'
  ) {
    return (value as { object: string }).object as Hex;
  }
  return undefined;
}

/** The link references of a raw artifact bytecode value, or undefined. */
function artifactLinkReferences(
  value: unknown,
): Record<string, Record<string, LinkReference[]>> | undefined {
  return typeof value === 'object' &&
    value !== null &&
    typeof (value as { linkReferences?: unknown }).linkReferences === 'object'
    ? ((value as { linkReferences: Record<string, Record<string, LinkReference[]>> })
        .linkReferences as Record<string, Record<string, LinkReference[]>>)
    : undefined;
}

function readArtifact(relativePath: string): ArtifactJson {
  const full = join(projectRoot, relativePath);
  const parsed = JSON.parse(readFileSync(full, 'utf8')) as {
    abi?: unknown;
    bytecode?: unknown;
    deployedBytecode?: unknown;
  };
  if (!Array.isArray(parsed.abi)) {
    throw new Error(`GasPass SDK local-deploy: bad artifact at ${full}. Run \`forge build\` first.`);
  }
  const linkReferences = artifactLinkReferences(parsed.bytecode);
  const deployedBytecode = artifactBytecodeValue(parsed.deployedBytecode);
  const deployedLinkReferences = artifactLinkReferences(parsed.deployedBytecode);
  return {
    abi: parsed.abi as Abi,
    bytecode: artifactBytecode(parsed),
    // Phase 8.5.9: omit the key when there are no link references —
    // assigning `undefined` explicitly trips exactOptionalPropertyTypes.
    ...(linkReferences !== undefined ? { linkReferences } : {}),
    ...(deployedBytecode !== undefined ? { deployedBytecode } : {}),
    ...(deployedLinkReferences !== undefined ? { deployedLinkReferences } : {}),
  };
}

/**
 * Phase 8.5.10 (CH-47): the NORMALIZED codehash of a deployed
 * library — its own address zeroed wherever it occurs in its code.
 * solc embeds the library's address in its code, so the plain
 * codehash is address-dependent; the artifact's deployedBytecode
 * already carries zeros at the self-address site, so
 * `keccak256(artifact deployedBytecode)` IS the expected normalized
 * hash.
 */
function normalizedLibCodehash(libCode: Hex, libAddress: Address): Hex {
  const addr = libAddress.slice(2).toLowerCase();
  const body = libCode.slice(2).toLowerCase();
  const zeroed = body.split(addr).join('0'.repeat(40));
  return keccak256(`0x${zeroed}` as Hex);
}

/**
 * Phase 8.5.10 (CH-47): verify a deployed paymaster unit is linked
 * to the audited `GasPassPaymasterLib` — every deployed link site in
 * the paymaster's code holds the deployed library address AND the
 * library's normalized codehash equals the artifact's. Fail-closed:
 * any mismatch throws before the unit is wired or funded. A shared
 * library address (one bad link) poisons every unit, which is why
 * this runs per unit, after every paymaster deploy.
 */
async function verifyLibraryLink(
  publicClient: PublicClient,
  paymasterAddress: Address,
  libAddress: Address,
  paymasterArtifact: ArtifactJson,
  libArtifact: ArtifactJson,
): Promise<void> {
  const deployedRefs =
    paymasterArtifact.deployedLinkReferences?.['contracts/GasPassPaymasterLib.sol']?.[
      'GasPassPaymasterLib'
    ] ?? [];
  if (deployedRefs.length !== EXPECTED_LINK_SITES) {
    throw new Error(
      `GasPass SDK local-deploy: paymaster artifact has ${deployedRefs.length} deployed GasPassPaymasterLib link references, expected ${EXPECTED_LINK_SITES}; refusing to verify.`,
    );
  }
  const paymasterCode = await publicClient.getCode({ address: paymasterAddress });
  if (paymasterCode === undefined) {
    throw new Error('GasPass SDK local-deploy: paymaster has no deployed code.');
  }
  const pmBody = paymasterCode.slice(2).toLowerCase();
  const expectedAddr = libAddress.slice(2).toLowerCase();
  for (const ref of deployedRefs) {
    const at = pmBody.slice(ref.start * 2, (ref.start + ref.length) * 2);
    if (at !== expectedAddr) {
      throw new Error(
        `GasPass SDK local-deploy: paymaster link site at byte ${ref.start} holds 0x${at}, not the deployed library ${libAddress}; refusing to use this unit.`,
      );
    }
  }
  if (libArtifact.deployedBytecode === undefined) {
    throw new Error('GasPass SDK local-deploy: library artifact has no deployedBytecode.');
  }
  const libCode = await publicClient.getCode({ address: libAddress });
  if (libCode === undefined) {
    throw new Error('GasPass SDK local-deploy: library has no deployed code.');
  }
  const expectedHash = keccak256(libArtifact.deployedBytecode);
  const actualHash = normalizedLibCodehash(libCode, libAddress);
  if (actualHash !== expectedHash) {
    throw new Error(
      `GasPass SDK local-deploy: linked library normalized codehash ${actualHash} != artifact ${expectedHash}; refusing to use this unit.`,
    );
  }
}

/**
 * Splice a deployed library's address into a contract's creation bytecode
 * at every solc link reference (Phase 8.5.9: `GasPassPaymaster` calls the
 * external library `GasPassPaymasterLib` via DELEGATECALL, so its bytecode
 * carries `__$...$__` placeholders until linked — viem's `deployContract`
 * does NOT link, so this runs first). `refs` are byte offsets into the
 * bytecode (without the `0x` prefix); each is 20 bytes (40 hex chars).
 */
function linkLibrary(bytecode: Hex, refs: LinkReference[], libAddress: Address): Hex {
  let linked = bytecode.slice(2);
  const addr = libAddress.slice(2).toLowerCase();
  for (const ref of refs) {
    const start = ref.start * 2;
    const len = ref.length * 2;
    if (linked.slice(start, start + len).replace(/0/g, '') !== '' && !linked.slice(start, start + len).startsWith('__')) {
      // A non-placeholder value at a link offset means the bytecode was
      // already linked (or the offsets are wrong) — fail loudly instead
      // of deploying a contract that delegatecalls the wrong address.
      throw new Error(
        `GasPass SDK local-deploy: link offset ${ref.start} is not a placeholder; refusing to link.`,
      );
    }
    linked = linked.slice(0, start) + addr + linked.slice(start + len);
  }
  return `0x${linked}` as Hex;
}

/**
 * Phase 8.5.59 (gate 6) — pin-aware SDK test setup.
 *
 * The S3F1 controller-codehash pin is a compile-time constant baked into
 * the paymaster + library artifacts at `forge build` time, and it is a
 * PER-DEPLOYMENT value: the controller's `registry` is immutable, so its
 * on-chain codehash follows the registry address it was deployed against
 * (8.5.56 S2 C1 procedure §2). The `forge build` rig pin is the codehash
 * of a controller deployed against the forge test-rig registry; a
 * controller deployed by this file on anvil lands against a different
 * registry address, so its codehash can never equal the rig pin — no
 * deploy order can change that (the deployer address differs: anvil
 * account #0 vs the forge test contract). The debit-path pin then refuses
 * every stream debit (`StreamControllerPinMismatchFallbackToBase`, stream
 * portion 0), which is why `stream-checkpoint.test.ts` failed with
 * `expected 0 to be greater than 0` while every other SDK test passed.
 *
 * The sound fix is the C1 procedure applied at deploy time: after the
 * registry + controller are deployed, read the controller's on-chain
 * codehash and splice it into the paymaster + library bytecodes (the pin
 * occurs exactly once in each artifact's creation + deployed bytecode —
 * verified by measurement; any other count fails closed) before deploying
 * them. This is the same class of operation as the library linking this
 * file already does (`linkLibrary` splices an address into creation
 * bytecode at recorded offsets). The in-memory `deployedBytecode` copies
 * are spliced too, so `verifyLibraryLink`'s artifact-hash check still
 * compares against the code that was actually deployed.
 *
 * Opt-in per deployment (`opts.pinController`): deployments that never
 * debit a stream keep the as-built artifacts, so no other test file's
 * behaviour changes.
 */
function readSourceControllerPin(): Hex {
  const readPin = (file: string, name: string): Hex => {
    const src = readFileSync(join(projectRoot, file), 'utf8');
    const m = src.match(new RegExp(`${name}\\s*=\\s*(0x[0-9a-fA-F]{64})`));
    if (m === null) {
      throw new Error(
        `GasPass SDK local-deploy: ${name} not found in ${file}; refusing to guess the pin.`,
      );
    }
    return m[1] as Hex;
  };
  const pmPin = readPin(
    'contracts/GasPassPaymaster.sol',
    'S3F1_PINNED_STREAM_CONTROLLER_CODEHASH',
  );
  const libPin = readPin(
    'contracts/GasPassPaymasterLib.sol',
    'S3F1_PINNED_CONTROLLER_CODEHASH',
  );
  if (pmPin.toLowerCase() !== libPin.toLowerCase()) {
    throw new Error(
      `GasPass SDK local-deploy: paymaster pin ${pmPin} != lib pin ${libPin}; the two constants must agree (C1 grep-verification).`,
    );
  }
  return pmPin;
}

/** Replace the single occurrence of the source pin with the deployment pin in one bytecode hex string. Fail-closed on any other count. */
function spliceControllerPin(
  bytecode: Hex,
  sourcePin: Hex,
  deploymentPin: Hex,
  label: string,
): Hex {
  const body = bytecode.slice(2).toLowerCase();
  const from = sourcePin.slice(2).toLowerCase();
  const to = deploymentPin.slice(2).toLowerCase();
  const occurrences = body.split(from).length - 1;
  if (occurrences !== 1) {
    throw new Error(
      `GasPass SDK local-deploy: expected exactly 1 occurrence of the source pin in ${label}, found ${occurrences}; refusing to splice.`,
    );
  }
  return `0x${body.replace(from, to)}` as Hex;
}

/** A copy of an artifact with the source pin replaced by the deployment pin in both bytecodes. */
function pinAwareArtifact(
  artifact: ArtifactJson,
  sourcePin: Hex,
  deploymentPin: Hex,
  label: string,
): ArtifactJson {
  return {
    ...artifact,
    bytecode: spliceControllerPin(
      artifact.bytecode,
      sourcePin,
      deploymentPin,
      `${label} creation bytecode`,
    ),
    ...(artifact.deployedBytecode !== undefined
      ? {
          deployedBytecode: spliceControllerPin(
            artifact.deployedBytecode,
            sourcePin,
            deploymentPin,
            `${label} deployed bytecode`,
          ),
        }
      : {}),
  };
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
  /** Deployed `GasPassPaymasterLib` address the paymaster was linked against (Phase 8.5.9). */
  paymasterLibAddress: Address;
  /**
   * Phase 8.5.59 (gate 6): the S3F1 controller pin recomputed for THIS
   * deployment (on-chain codehash of the deployed controller), spliced
   * into the paymaster + library bytecodes. Set only when
   * `deployLocalSystem` was called with `pinController: true`; undefined
   * otherwise (the as-built rig pin stays in place). A second unit built
   * from this deployment must splice the same pin into its own paymaster
   * bytecode (see `deploySecondPaymasterUnit`).
   */
  pinnedControllerCodehash?: Hex;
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
  /**
   * Phase 8.5.10 (CH-44): id of the stream pre-linked (then cancelled) for
   * (policyId, accountAddress) when `deployLocalSystem` was called with
   * `prelinkCancelledStream: true`. A cancelled link contributes 0 quota,
   * so the fixture stays base-only — but the link EXISTS, so a test that
   * needs a live stream can re-link OVER the cancelled link while the unit
   * is bound+funded (the legitimate recovery direction). Without a
   * pre-link, a first `setStream` after binding+funding reverts
   * `PointersFrozenWhileFunded`. Undefined when the option was not passed.
   */
  prelinkedStreamId?: Hex;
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

/** Deploy everything and set up one active policy authorizing the account.
 * Phase 8.5.10 (CH-44): `opts.prelinkCancelledStream` creates a stream for
 * (policyId, accountAddress), links it, and cancels it immediately — all
 * BEFORE step 8 binds the policy (the freeze engages on bound+funded, so a
 * first link after binding would revert). The cancelled link keeps the
 * fixture base-only (0 quota) while giving tests a legal re-link path:
 * `setStream` OVER a cancelled link is allowed while bound+funded. Opt-in
 * only: a pre-link (live or cancelled) makes a base-only `reserve(streamId
 * 0)` revert `ReservationStreamMismatch`, so deployments that do not need a
 * stream must not get one.
 * Phase 8.5.59 (gate 6): `opts.pinController` recomputes the S3F1
 * controller pin for THIS deployment (on-chain codehash of the deployed
 * controller, C1/A1) and splices it into the paymaster + library
 * bytecodes before deploying them, so the debit-path pin recognises this
 * deployment's controller and stream debits actually land. Opt-in only:
 * without it the as-built rig pin stays in place and every stream debit
 * falls back to base-only (the `stream-checkpoint.test.ts` failure). */
export async function deployLocalSystem(
  rpcUrl: string = LOCAL_RPC_URL,
  opts: { prelinkCancelledStream?: boolean; pinController?: boolean } = {},
): Promise<LocalDeployment> {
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
  const paymasterLibArtifact = readArtifact(
    'out/GasPassPaymasterLib.sol/GasPassPaymasterLib.json',
  );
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
  // Phase 8.5.9 (M-A rewire, Sergeant 2): the unit defender is bound at
  // deploy to the policy the NEXT createPolicy call will assign
  // (previewed here; deployLocalSystem creates exactly one policy
  // afterwards, so the preview matches — same pattern as
  // scripts/DeployPerPolicyUnit.s.sol step 6, which asserts the match).
  const previewPolicyId = (await publicClient.readContract({
    address: registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'previewNextPolicyId',
    args: [],
  })) as Hex;
  const defenderAddress = await deploy(defenderArtifact.abi, defenderArtifact.bytecode, [
    registryAddress,
    previewPolicyId,
  ]);
  const streamControllerAddress = await deploy(streamArtifact.abi, streamArtifact.bytecode, [
    deployerAccount.address,
    registryAddress,
  ]);
  // Phase 8.5.59 (gate 6, opt-in via `opts.pinController`): recompute the
  // S3F1 pin for THIS deployment — the on-chain codehash of the controller
  // just deployed — and splice it into the lib + paymaster artifacts
  // before deploying them. Without this the as-built rig pin stays in
  // place and the debit-path pin refuses every stream debit. The
  // attestation line is printed so the run log records which pin was used.
  let deploymentPin: Hex | undefined;
  let libArtifactForDeploy = paymasterLibArtifact;
  let pmArtifactForDeploy = paymasterArtifact;
  if (opts.pinController === true) {
    const sourcePin = readSourceControllerPin();
    const controllerCode = await publicClient.getCode({ address: streamControllerAddress });
    if (controllerCode === undefined) {
      throw new Error(
        'GasPass SDK local-deploy: stream controller has no deployed code; cannot recompute the pin.',
      );
    }
    deploymentPin = keccak256(controllerCode);
    console.log(
      `[pin-aware] registry=${registryAddress} controller=${streamControllerAddress} sourcePin=${sourcePin} deploymentPin=${deploymentPin}`,
    );
    libArtifactForDeploy = pinAwareArtifact(
      paymasterLibArtifact,
      sourcePin,
      deploymentPin,
      'GasPassPaymasterLib',
    );
    pmArtifactForDeploy = pinAwareArtifact(
      paymasterArtifact,
      sourcePin,
      deploymentPin,
      'GasPassPaymaster',
    );
  }
  const nftAddress = await deploy(nftArtifact.abi, nftArtifact.bytecode, [
    'https://example.invalid/gaspass/{id}.json',
    deployerAccount.address,
  ]);
  // Phase 8.5.9 (F-858-1): the paymaster's logic lives partly in the
  // external library `GasPassPaymasterLib` (DELEGATECALL). Deploy the
  // library FIRST, then splice its address into the paymaster's creation
  // bytecode at the artifact's link references — viem does not link.
  const paymasterLibAddress = await deploy(
    libArtifactForDeploy.abi,
    libArtifactForDeploy.bytecode,
  );
  const paymasterLibRefs =
    pmArtifactForDeploy.linkReferences?.['contracts/GasPassPaymasterLib.sol']?.[
      'GasPassPaymasterLib'
    ] ?? [];
  if (paymasterLibRefs.length === 0) {
    throw new Error(
      'GasPass SDK local-deploy: paymaster artifact has no GasPassPaymasterLib link references; refusing to deploy unlinked bytecode.',
    );
  }
  const paymasterBytecode = linkLibrary(
    pmArtifactForDeploy.bytecode,
    paymasterLibRefs,
    paymasterLibAddress,
  );
  const paymasterAddress = await deploy(pmArtifactForDeploy.abi, paymasterBytecode, [
    entryPointAddress,
    registryAddress,
    defenderAddress,
    streamControllerAddress,
    deployerAccount.address,
    zeroAddress, // no guardian
    900, // validityWindow seconds (15 min)
  ]);
  // Phase 8.5.10 (CH-47): pin the library link before any wiring or
  // funding — a wrong/stale library aborts the deployment here.
  await verifyLibraryLink(
    publicClient,
    paymasterAddress,
    paymasterLibAddress,
    pmArtifactForDeploy,
    libArtifactForDeploy,
  );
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

  // 4. Fund the paymaster's EntryPoint deposit through the paymaster's
  // MEDIATED funding path (Phase 8.5.8, U-7 §7: `depositToEntryPoint`
  // credits `fundedTotal` alongside the deposit, so the funding ledger
  // tracks the live deposit and the two-sided validation check passes.
  // A DIRECT EntryPoint.depositTo would leave `fundedTotal` at 0 while
  // D_live is 10 ETH, tripping `UnaccountedSurplus` on every validation
  // — the fail-closed direct-deposit rule. The paymaster owner (deployer)
  // `depositToEntryPoint` is NOT payable: it forwards `amount` from the
  // paymaster's OWN balance to the EntryPoint (same pattern as
  // tests/helpers/GasPassHarness.sol — `vm.deal(paymaster, ...)` then the
  // call). So first send the ETH to the paymaster (its `receive()` is
  // payable), then call with no value.
  const fundTransferHash = await deployerClient.sendTransaction({
    to: paymasterAddress,
    value: parseEther('10'),
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: fundTransferHash });
  const fundHash = await deployerClient.writeContract({
    address: paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'depositToEntryPoint',
    args: [parseEther('10')],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: fundHash });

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
    // Phase 8.5.8 (N5): no per-policy token pointer — use the
    // registry-global entitlement token. Must be present: the
    // generated registry ABI carries this field, and viem rejects
    // an undefined address when encoding the createPolicy tuple.
    entitlementToken: zeroAddress,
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
  if (policyId !== previewPolicyId) {
    throw new Error(
      `GasPass SDK local-deploy: created policy ${policyId} != previewed ${previewPolicyId}; the unit defender is bound to the previewed ID, abort, never deploy on a mismatched binding.`,
    );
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

  // 7b. Phase 8.5.10 (CH-44, opt-in only — see the doc comment on
  // `deployLocalSystem`): pre-link a stream for (policyId,
  // accountAddress) and cancel it immediately, BEFORE step 8 binds the
  // policy. The unit is funded (step 4) but not yet bound, so `setStream`
  // is still allowed; after binding, only the re-link-over-cancelled
  // direction remains. The cancelled link contributes 0 quota.
  let prelinkedStreamId: Hex | undefined;
  if (opts.prelinkCancelledStream === true) {
    const now = (await publicClient.getBlock({ blockTag: 'latest' })).timestamp;
    const createStreamHash = await deployerClient.writeContract({
      address: streamControllerAddress,
      abi: gasStreamControllerAbi,
      functionName: 'createStream',
      args: [policyId, accountAddress, parseEther('1'), parseEther('10'), now, now + 86_400n],
      account: deployerAccount,
      chain: localChain,
    });
    const createStreamReceipt = await publicClient.waitForTransactionReceipt({
      hash: createStreamHash,
    });
    const streamCreated = parseEventLogs({
      abi: gasStreamControllerAbi,
      eventName: 'StreamCreated',
      logs: createStreamReceipt.logs,
    });
    prelinkedStreamId = streamCreated[0]?.args.streamId as Hex | undefined;
    if (prelinkedStreamId === undefined) {
      throw new Error('GasPass SDK local-deploy: StreamCreated event not found in pre-link.');
    }
    const linkStreamHash = await deployerClient.writeContract({
      address: paymasterAddress,
      abi: gasPassPaymasterAbi,
      functionName: 'setStream',
      args: [policyId, accountAddress, prelinkedStreamId],
      account: deployerAccount,
      chain: localChain,
    });
    await publicClient.waitForTransactionReceipt({ hash: linkStreamHash });
    const spenderHash = await deployerClient.writeContract({
      address: streamControllerAddress,
      abi: gasStreamControllerAbi,
      functionName: 'setSpender',
      args: [paymasterAddress, true],
      account: deployerAccount,
      chain: localChain,
    });
    await publicClient.waitForTransactionReceipt({ hash: spenderHash });
    const cancelHash = await deployerClient.writeContract({
      address: streamControllerAddress,
      abi: gasStreamControllerAbi,
      functionName: 'cancelStream',
      args: [prelinkedStreamId],
      account: deployerAccount,
      chain: localChain,
    });
    await publicClient.waitForTransactionReceipt({ hash: cancelHash });
  }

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
    paymasterLibAddress,
    // exactOptionalPropertyTypes: omit the key when no pin was computed
    // (same pattern as `readArtifact`'s optional link references).
    ...(deploymentPin !== undefined ? { pinnedControllerCodehash: deploymentPin } : {}),
    streamControllerAddress,
    defenderAddress,
    reservationAddress,
    nftAddress,
    targetAddress,
    accountAddress,
    initCode,
    policyId,
    // exactOptionalPropertyTypes: omit the key when no stream was
    // pre-linked (pre-existing 8.5.59 drive-by: this shorthand tripped
    // TS2375 on the pristine tree too; same pattern as the pin above).
    ...(prelinkedStreamId !== undefined ? { prelinkedStreamId } : {}),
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
 * A second per-policy paymaster unit on the same local system, for
 * tests that need a SECOND policy.
 *
 * Phase 8.5.9 (1:1 binding, Sergeant 2): the registry enforces one
 * paymaster ↔ one policy — `createPolicy` reverts
 * `PaymasterAlreadyBound` for a second policy on the same paymaster,
 * so a test that needs two policies must deploy a second unit (own
 * defender bound to the previewed next policy ID, own paymaster
 * linked against the SAME `GasPassPaymasterLib`, own reservation
 * constructed with the new paymaster, funded 10 ETH through the
 * mediated path, authorized as a stream spender). The shared
 * registry / stream controller / NFT / EntryPoint are reused.
 * The caller creates the policy with `paymaster: unit.paymasterAddress`
 * and MUST assert the created ID equals `unit.previewPolicyId`
 * (same abort-on-mismatch rule as `deployLocalSystem` step 6).
 */
export interface SecondPaymasterUnit {
  paymasterAddress: Address;
  defenderAddress: Address;
  reservationAddress: Address;
  previewPolicyId: Hex;
}

export async function deploySecondPaymasterUnit(
  d: LocalDeployment,
): Promise<SecondPaymasterUnit> {
  const { publicClient, deployerClient } = d;
  const defenderArtifact = readArtifact(
    'out/SelfDefendingController.sol/SelfDefendingController.json',
  );
  const paymasterArtifact = readArtifact('out/GasPassPaymaster.sol/GasPassPaymaster.json');
  const reservationArtifact = readArtifact(
    'out/SponsorshipReservation.sol/SponsorshipReservation.json',
  );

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

  // 1. The unit defender is bound at deploy to the policy the NEXT
  // createPolicy call will assign (previewed here; the caller creates
  // exactly one policy afterwards, so the preview matches).
  const previewPolicyId = (await publicClient.readContract({
    address: d.registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'previewNextPolicyId',
    args: [],
  })) as Hex;
  const defenderAddress = await deploy(defenderArtifact.abi, defenderArtifact.bytecode, [
    d.registryAddress,
    previewPolicyId,
  ]);

  // 2. Second paymaster, linked against the SAME library as the first
  // (deployed once by deployLocalSystem — the library is shared).
  // Phase 8.5.59 (gate 6): when the first deployment was pin-aware, the
  // second paymaster's own bytecode must carry the same deployment pin
  // (its setter pin; the shared library already carries it), and the lib
  // artifact handed to verifyLibraryLink must be the pin-aware copy, or
  // the artifact-hash check compares against code that was never
  // deployed. The second unit serves a no-stream policy in the current
  // tests, but the pin must still agree — a mismatched pin is a latent
  // wrong-deployment, not a dormant one.
  let pmArtifactForDeploy = paymasterArtifact;
  let libArtifactForVerify: ArtifactJson | undefined;
  if (d.pinnedControllerCodehash !== undefined) {
    const sourcePin = readSourceControllerPin();
    pmArtifactForDeploy = pinAwareArtifact(
      paymasterArtifact,
      sourcePin,
      d.pinnedControllerCodehash,
      'GasPassPaymaster',
    );
    libArtifactForVerify = pinAwareArtifact(
      readArtifact('out/GasPassPaymasterLib.sol/GasPassPaymasterLib.json'),
      sourcePin,
      d.pinnedControllerCodehash,
      'GasPassPaymasterLib',
    );
  }
  const paymasterLibRefs =
    pmArtifactForDeploy.linkReferences?.['contracts/GasPassPaymasterLib.sol']?.[
      'GasPassPaymasterLib'
    ] ?? [];
  if (paymasterLibRefs.length === 0) {
    throw new Error(
      'GasPass SDK local-deploy: paymaster artifact has no GasPassPaymasterLib link references; refusing to deploy unlinked bytecode.',
    );
  }
  const paymasterBytecode = linkLibrary(
    pmArtifactForDeploy.bytecode,
    paymasterLibRefs,
    d.paymasterLibAddress,
  );
  const paymasterAddress = await deploy(pmArtifactForDeploy.abi, paymasterBytecode, [
    d.entryPointAddress,
    d.registryAddress,
    defenderAddress,
    d.streamControllerAddress,
    deployerAccount.address,
    zeroAddress, // no guardian
    900, // validityWindow seconds (15 min)
  ]);
  // Phase 8.5.10 (CH-47): pin the library link before any wiring or
  // funding — the library is SHARED with the first unit, so a bad
  // link here would poison both; verify per unit.
  const paymasterLibArtifact =
    libArtifactForVerify ??
    readArtifact('out/GasPassPaymasterLib.sol/GasPassPaymasterLib.json');
  await verifyLibraryLink(
    publicClient,
    paymasterAddress,
    d.paymasterLibAddress,
    pmArtifactForDeploy,
    paymasterLibArtifact,
  );

  // 3. Second reservation, constructed with the new paymaster (the
  // stored paymaster leg is constructor-fixed since 8.5.9), wired
  // into the paymaster, reserver role for deployer + user.
  const reservationAddress = await deploy(
    reservationArtifact.abi,
    reservationArtifact.bytecode,
    [d.registryAddress, d.streamControllerAddress, paymasterAddress, deployerAccount.address],
  );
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

  // 4. Fund through the paymaster's MEDIATED path (same rule as
  // deployLocalSystem step 4: a direct EntryPoint.depositTo would
  // leave fundedTotal at 0 and trip UnaccountedSurplus). No policy
  // is bound yet, so the legacy funding path is ungated.
  const fundTransferHash = await deployerClient.sendTransaction({
    to: paymasterAddress,
    value: parseEther('10'),
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: fundTransferHash });
  const fundHash = await deployerClient.writeContract({
    address: paymasterAddress,
    abi: gasPassPaymasterAbi,
    functionName: 'depositToEntryPoint',
    args: [parseEther('10')],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: fundHash });

  // 5. Authorize the new paymaster as a stream spender, so
  // stream-backed ops under its policy can debit quota.
  const spenderHash = await deployerClient.writeContract({
    address: d.streamControllerAddress,
    abi: gasStreamControllerAbi,
    functionName: 'setSpender',
    args: [paymasterAddress, true],
    account: deployerAccount,
    chain: localChain,
  });
  await publicClient.waitForTransactionReceipt({ hash: spenderHash });

  return { paymasterAddress, defenderAddress, reservationAddress, previewPolicyId };
}

/**
 * Deploy a BARE per-policy paymaster unit: defender (preview-bound)
 * + paymaster (linked against the shared library), and — only when
 * `wireReservation` is true — a reservation wired in before any
 * policy is bound. NO policy is created, NO funding, NO stream
 * spender authorization: the caller binds the policy afterwards.
 *
 * Phase 8.5.9 (Change 8 freeze): the pointer setters are frozen
 * once a policy is bound and the unit is funded, so a test that
 * needs a unit with NO reservation layer (or needs to unwire /
 * re-wire the layer) must use a unit that was never bound — the
 * live units from `deployLocalSystem` / `deploySecondPaymasterUnit`
 * can no longer be re-pointed. `wireReservation: false` returns
 * `reservationAddress: zeroAddress`.
 */
export async function deployBarePaymasterUnit(
  d: LocalDeployment,
  opts: { wireReservation?: boolean } = {},
): Promise<SecondPaymasterUnit> {
  const wireReservation = opts.wireReservation ?? true;
  const { publicClient, deployerClient } = d;
  const defenderArtifact = readArtifact(
    'out/SelfDefendingController.sol/SelfDefendingController.json',
  );
  const paymasterArtifact = readArtifact('out/GasPassPaymaster.sol/GasPassPaymaster.json');
  const reservationArtifact = readArtifact(
    'out/SponsorshipReservation.sol/SponsorshipReservation.json',
  );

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

  const previewPolicyId = (await publicClient.readContract({
    address: d.registryAddress,
    abi: gasPassRegistryAbi,
    functionName: 'previewNextPolicyId',
    args: [],
  })) as Hex;
  const defenderAddress = await deploy(defenderArtifact.abi, defenderArtifact.bytecode, [
    d.registryAddress,
    previewPolicyId,
  ]);

  const paymasterLibRefs =
    paymasterArtifact.linkReferences?.['contracts/GasPassPaymasterLib.sol']?.[
      'GasPassPaymasterLib'
    ] ?? [];
  if (paymasterLibRefs.length === 0) {
    throw new Error(
      'GasPass SDK local-deploy: paymaster artifact has no GasPassPaymasterLib link references; refusing to deploy unlinked bytecode.',
    );
  }
  const paymasterBytecode = linkLibrary(
    paymasterArtifact.bytecode,
    paymasterLibRefs,
    d.paymasterLibAddress,
  );
  const paymasterAddress = await deploy(paymasterArtifact.abi, paymasterBytecode, [
    d.entryPointAddress,
    d.registryAddress,
    defenderAddress,
    d.streamControllerAddress,
    deployerAccount.address,
    zeroAddress, // no guardian
    900, // validityWindow seconds (15 min)
  ]);
  // Phase 8.5.10 (CH-47): pin the library link before any wiring or
  // funding (shared library — verify per unit, as above).
  const paymasterLibArtifact = readArtifact(
    'out/GasPassPaymasterLib.sol/GasPassPaymasterLib.json',
  );
  await verifyLibraryLink(
    publicClient,
    paymasterAddress,
    d.paymasterLibAddress,
    paymasterArtifact,
    paymasterLibArtifact,
  );

  let reservationAddress: Address = zeroAddress;
  if (wireReservation) {
    reservationAddress = await deploy(
      reservationArtifact.abi,
      reservationArtifact.bytecode,
      [d.registryAddress, d.streamControllerAddress, paymasterAddress, deployerAccount.address],
    );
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
  }

  return { paymasterAddress, defenderAddress, reservationAddress, previewPolicyId };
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
