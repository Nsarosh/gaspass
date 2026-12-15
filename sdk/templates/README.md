# GasPass SDK — Integration Templates

Copy-pasteable starting points for the Feature 2 workflow
(Phase 8.5.78). These templates ship in the `gaspass-sdk` npm
tarball under `templates/` (installed consumers find them at
`node_modules/gaspass-sdk/templates/`). Each template is plain
TypeScript importing the SDK by its published package name
(`gaspass-sdk`), so a copied template compiles in your project
once the package is installed;
fill in the CONFIG section and adapt the client construction to your
own signer setup. Nothing here holds a private key, deploys a
contract, or touches a live network — the templates only call the SDK
with your config.

| Template | Who runs it | What it does |
|---|---|---|
| `sponsor-activation.ts` | Sponsor, once | One-time activation: create policy from a template → fee ceiling → defender derivation → allowlist → authorize users → gated funding → activate. Prints the cost split (one-time gas fees vs funded deposit vs per-tx costs). Idempotent — safe to re-run. |
| `user-sponsored-call.ts` | Developer, once + per call | Integrate once (`GasPass.init` + `registerApplication`), then one sponsored call per `requestSponsorship` (eligibility evaluated before anything is submitted). |
| `eip5792-sponsored-batch.ts` | App developer | Gasless batch through the user's ERC-4337 wallet: EIP-5792 capability check → `wallet_sendCalls` with the `paymasterService` capability → status polling. Stops honestly on unsupported wallets — never sends unsponsored. Guide: `../WALLET_SEND_CALLS.md`. |
| `paymaster-rpc-route.ts` | Sponsor | Host the ERC-7677 service as a web-standard `Request`/`Response` route handler (Next.js / Workers / Hono). Standalone Node version: `../examples/paymaster-rpc-server.ts`. |
| `policy-config.ts` | Sponsor / developer | Reusable policy configuration: build a `createPolicy` input from a built-in preset (`demo` / `conservative` / `daily-allowance`) with overrides. |

## The workflow these templates implement

```
Sponsor activates ONCE  →  Developer integrates ONCE  →  Eligible users
perform REPEATED gasless transactions (zero gas to the user).
```

## Funding rule (FG-8) — read this first

A policy can only be funded through the gated `fundPolicy` path when
`requiresReservation` is true. The `conservative` preset sets it; the
`demo` preset does not and **cannot** be funded through the gated
path (activation fails closed with a clear error naming FG-8). An
unfunded policy activates fine but sponsors nothing — every sponsored
op fails validation with AA31 until the deposit is funded.

## Typechecking

Templates are typechecked with the examples:

```sh
npm run typecheck:examples   # covers src/, examples/, templates/, test/
```

See `sdk/INTEGRATION_GUIDE.md` for the full activation workflow,
eligibility discovery, quota-aware requests, and the example DApp
walkthrough.
