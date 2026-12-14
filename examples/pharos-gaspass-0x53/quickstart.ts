// GasPass native type-0x53 quickstart — offline preflight, no tx sent.
// Installed via npm instead? import { simulatePolicy } from 'gaspass-sdk';
import { simulatePolicy } from '../../sdk/src/index.js';
const now = BigInt(Math.floor(Date.now() / 1000));
export const result = simulatePolicy({
  wallet: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
  target: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983', // ReferenceApp
  selector: '0xa444f5e9', // run(uint256)
  gasLimit: 150_000n,
  maxFeePerGas: 1_000_000_000n, // 1 gwei; reserve = 150,000 x 1 gwei exactly
  nowSeconds: now,
  snapshot: {
    kind: 'challenge-sponsor', maxGasLimit: 300_000n,
    quotaRemainingWei: 20_000_000_000_000_000n, // 0.02 PROS
    capturedAt: now, source: 'manual', paused: false, authorized: true,
    allowedTargets: ['0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983'],
    allowedSelectors: ['0xa444f5e9'],
  },
});
console.log(result.verdict, result.decisionCode, result.reserveWei.toString());
