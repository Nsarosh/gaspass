// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.24;

import {DeployGasPass} from "./DeployGasPass.s.sol";

/// @title Deploy — GasPass deployment entry point
/// @notice Phase 8.1 (blocker B10): the deployment steps have landed, so
///         this file is no longer a skeleton — it delegates to
///         DeployGasPass, which runs the network safety gate first and
///         then deploys the full system in dependency order. Kept under
///         its original name so existing references
///         (`forge script scripts/Deploy.s.sol`) keep working.
///
///         The gate runs FIRST inside DeployGasPass.run(): a deployment
///         through this entry point cannot bypass it. See
///         scripts/DeployGasPass.s.sol for the full safety properties,
///         the required/optional env vars, and the run commands, and
///         docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md for the complete sequence.
contract Deploy is DeployGasPass {}
