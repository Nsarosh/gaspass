"""S4-OBS-1 reporting verification (Phase 8.5.32, Sergeant 3).

Implements the open follow-up from 8.5.31 §7 gate 7 / §8: realised +
unspentReserve reporting in the detector tree, verified against the
accounting identity realised + unspentReserve == settledCost.

Measured cases are the Sergeant 6 ledger investigation values
(~/workspace/8528-obs1/S4_OBS1_ACCOUNTING_INVESTIGATION.md, §1 table,
live EntryPoint v0.7.0 + real paymaster, forge EVM, 1 gwei unless noted).
All amounts in wei; gas figures are wei / 1e9 at 1 gwei.

  settledCost = SpendSettled.actualGasCost (pre-postOp)
              + SpendSettled.postOpGasReserveCost (650,000-gas reserve)
  realised    = UOE.actualGasCost
  unspentReserve = settledCost - realised  (== deltaSettledMinusUoe)

Expected excess (settled - UOE): V2 282,725 gas; honest cold 308,606;
warm sequential (SEQ-1) 430,088; opReverted 280,678; burning-defender
293,479. V2 fee scaling: 2 gwei doubles the wei excess exactly
(565,450 wei), 10 gwei decuples it (2,827,250 wei).
"""
import unittest

from detector.gaspass_detector import GasPassDetector

GWEI = 10 ** 9


def _uoe(user_op_hash, actual_gas_cost_wei):
    return {
        "userOpHash": user_op_hash,
        "sender": "0x" + "11" * 20,
        "paymaster": "0x" + "22" * 20,
        "nonce": 0,
        "success": True,
        "actualGasCost": actual_gas_cost_wei,
        "actualGasUsed": actual_gas_cost_wei // GWEI,
    }


def _settled(user_op_hash, pre_postop_wei, reserve_wei, stream_portion_wei=0):
    settled_cost = pre_postop_wei + reserve_wei
    return {
        "userOpHash": user_op_hash,
        "policyId": "0x" + "33" * 32,
        "user": "0x" + "11" * 20,
        "mode": 0,
        "actualGasCost": pre_postop_wei,
        "streamPortion": stream_portion_wei,
        "basePortion": settled_cost - stream_portion_wei,
        "postOpGasReserveCost": reserve_wei,
    }


# (label, uoe_gas, pre_postop_gas, reserve_gas, expected_unspent_gas)
MEASURED_CASES = [
    ("V2 pause-fallback @1gwei", 637_430, 270_155, 650_000, 282_725),
    ("honest stream-linked cold @1gwei", 636_022, 294_628, 650_000, 308_606),
    ("SEQ-1 warm @1gwei", 480_340, 260_428, 650_000, 430_088),
    ("opReverted mode-1 @1gwei", 650_890, 281_568, 650_000, 280_678),
    ("burning-defender @1gwei", 660_155, 303_634, 650_000, 293_479),
]


class TestS4Obs1Reporting(unittest.TestCase):
    def test_measured_cases_identity_and_excess(self):
        """Each published S6 case: realised + unspentReserve ==
        settledCost, and unspentReserve equals the published excess."""
        for label, uoe_gas, pre_gas, reserve_gas, excess_gas in MEASURED_CASES:
            with self.subTest(case=label):
                h = "0x" + "ab" * 32
                diags = GasPassDetector.reconcile_uoe(
                    [_uoe(h, uoe_gas * GWEI)],
                    [_settled(h, pre_gas * GWEI, reserve_gas * GWEI)],
                )
                self.assertEqual(len(diags), 1)
                d = diags[0]
                self.assertEqual(d["type"], "SETTLED_UOE_DIVERGENCE")
                settled_cost = (pre_gas + reserve_gas) * GWEI
                self.assertEqual(d["settledCost"], settled_cost)
                self.assertEqual(d["realised"], uoe_gas * GWEI)
                self.assertEqual(d["unspentReserve"], excess_gas * GWEI)
                self.assertEqual(d["deltaSettledMinusUoe"],
                                 d["unspentReserve"])
                self.assertTrue(d["accountingIdentityHolds"])
                self.assertFalse(d["negativeReserve"])
                self.assertEqual(
                    d["realised"] + d["unspentReserve"], d["settledCost"],
                    "accounting identity realised + unspentReserve "
                    "== settledCost must hold",
                )

    def test_fee_scaling_v2(self):
        """V2 excess scales exactly linearly with fee (S6 §1): 2 gwei
        doubles the wei excess, 10 gwei decuples it; identity holds."""
        for fee_gwei, excess_wei in ((2, 565_450 * GWEI),
                                     (10, 2_827_250 * GWEI)):
            with self.subTest(fee_gwei=fee_gwei):
                h = "0x" + "cd" * 32
                diags = GasPassDetector.reconcile_uoe(
                    [_uoe(h, 637_430 * fee_gwei * GWEI)],
                    [_settled(h, 270_155 * fee_gwei * GWEI,
                              650_000 * fee_gwei * GWEI)],
                )
                d = diags[0]
                self.assertEqual(d["unspentReserve"], excess_wei)
                self.assertTrue(d["accountingIdentityHolds"])
                self.assertEqual(d["realised"] + d["unspentReserve"],
                                 d["settledCost"])

    def test_zero_unspent_degenerate_identity(self):
        """Degenerate fully-spent reserve (settled == realised): identity
        still holds with unspentReserve 0 — the check is definitional,
        not a scenario filter."""
        h = "0x" + "ef" * 32
        d = GasPassDetector.reconcile_uoe(
            [_uoe(h, 920_155 * GWEI)],
            [_settled(h, 920_155 * GWEI, 0)],
        )[0]
        self.assertEqual(d["unspentReserve"], 0)
        self.assertTrue(d["accountingIdentityHolds"])

    def test_negative_reserve_flagged_not_absorbed(self):
        """settledCost < realised contradicts the reserve-priced-at-limit
        design: identity still holds arithmetically, but the pair is
        flagged via negativeReserve — never silently absorbed."""
        h = "0x" + "01" * 32
        d = GasPassDetector.reconcile_uoe(
            [_uoe(h, 1_000_000 * GWEI)],
            [_settled(h, 270_155 * GWEI, 650_000 * GWEI)],
        )[0]
        self.assertTrue(d["negativeReserve"])
        self.assertEqual(d["unspentReserve"], -79_845 * GWEI)
        self.assertTrue(d["accountingIdentityHolds"])

    def test_unmatched_pairs_carry_no_accounting(self):
        """No UOE (or no SpendSettled) means no realised value exists:
        window-edge diagnostics must not invent accounting fields."""
        h = "0x" + "02" * 32
        d = GasPassDetector.reconcile_uoe(
            [], [_settled(h, 270_155 * GWEI, 650_000 * GWEI)],
        )[0]
        self.assertEqual(d["type"], "SETTLED_WITHOUT_UOE")
        self.assertNotIn("realised", d)
        self.assertNotIn("unspentReserve", d)
        self.assertNotIn("accountingIdentityHolds", d)

    def test_accounting_breakdown_unit(self):
        b = GasPassDetector.accounting_breakdown(920_155 * GWEI,
                                                637_430 * GWEI)
        self.assertEqual(b, {
            "realised": 637_430 * GWEI,
            "unspentReserve": 282_725 * GWEI,
            "settledCost": 920_155 * GWEI,
            "identityHolds": True,
            "negativeReserve": False,
        })


if __name__ == "__main__":
    unittest.main()
