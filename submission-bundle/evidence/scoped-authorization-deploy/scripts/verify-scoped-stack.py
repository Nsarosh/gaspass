#!/usr/bin/env python3
"""Read-only verification of the ScopedAuthorization minimal scoped stack
(proof unit) on Pharos Atlantic. No keys, no transactions, stdlib only.

Usage:
  verify-scoped-stack.py --lib 0x.. --registry 0x.. --sa 0x.. \
      --paymaster 0x.. --policy-id 0x.. --user 0x.. --dummy-target 0x..

Prints PASS/FAIL per check; exit 0 only if every check passes.
Selectors are precomputed (cast sig) so no keccak dependency is needed.
"""
import argparse, hashlib, json, sys, time, urllib.request

RPC = "https://atlantic.dplabs-internal.com"
EP = "0x0000000071727De22E5E9d8BAf0edAc6f37da032"
REFAPP = "0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983"
SEL_RUN = "a444f5e9"      # run(uint256)
SEL_DUMMY = "12345678"
SINGLETON_PM = "0x1CD0503bacfa3De01239C38987308c718A67e50E"
UNIT_PM = "0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc"
EXPECTED_SIZES = {"lib": 23247, "registry": 17917, "sa": 8172, "paymaster": 23719}

def rpc(method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method,
                       "params": params}).encode()
    for i in range(6):
        try:
            req = urllib.request.Request(RPC, data=body, headers={
                "Content-Type": "application/json",
                "User-Agent": "gaspass-s3-verify"})
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.load(r)
            return d.get("result"), d.get("error")
        except Exception as e:  # flaky RPC: retry, never fabricate
            if i == 5:
                return None, {"transport": str(e)}
            time.sleep(2 * (i + 1))

def word_addr(a): return a.lower().replace("0x", "").rjust(64, "0")
def word_int(n): return format(n, "064x")
def word_b32(h): return h.lower().replace("0x", "").rjust(64, "0")

def call(to, data, frm=None):
    tx = {"to": to, "data": data}
    if frm: tx["from"] = frm
    return rpc("eth_call", [tx, "latest"])

def call_addr(to, sel):
    r, e = call(to, sel)
    if e or not r or len(r) < 66: return None
    return "0x" + r[-40:]

def call_uint(to, sel, arg=""):
    r, e = call(to, sel + arg)
    if e or not r or r == "0x": return None
    return int(r, 16)

def auth_for_calls(to, sel, policy, user, targets, selectors):
    # (bytes32,address,address[],bytes4[])
    head = word_b32(policy) + word_addr(user) + word_int(128) + \
        word_int(128 + 32 + 32 * len(targets))
    tail_t = word_int(len(targets)) + "".join(word_addr(t) for t in targets)
    tail_s = word_int(len(selectors)) + "".join(
        s.ljust(64, "0") for s in selectors)
    r, e = call(to, sel + head + tail_t + tail_s)
    if e or not r or len(r) < 130: return None, e
    return (int(r[2:66], 16) != 0, int(r[66:130], 16)), None

results = []
def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}  {detail}")

def main():
    ap = argparse.ArgumentParser()
    for a in ["lib", "registry", "sa", "paymaster", "policy-id", "user",
              "dummy-target"]:
        ap.add_argument("--" + a, required=True)
    x = ap.parse_args()
    chain, _ = rpc("eth_chainId", [])
    block, _ = rpc("eth_blockNumber", [])
    print(f"chainId={int(chain,16) if chain else None} "
          f"block={int(block,16) if block else None}")
    check("chainId 688689", chain and int(chain, 16) == 688689)
    addrs = {"lib": x.lib, "registry": x.registry, "sa": x.sa,
             "paymaster": x.paymaster}
    for name, addr in addrs.items():
        code, e = rpc("eth_getCode", [addr, "latest"])
        size = (len(code) - 2) // 2 if code and code != "0x" else 0
        h = hashlib.sha256(bytes.fromhex(code[2:])).hexdigest()[:16] \
            if size else "-"
        check(f"{name} code size", size == EXPECTED_SIZES[name],
              f"{addr} {size}B expected {EXPECTED_SIZES[name]}B sha256:{h}")
    eq = lambda a, b: a and b and a.lower() == b.lower()
    check("registry.scopedAuthorization==SA",
          eq(call_addr(x.registry, "0x4a54e2a4"), x.sa))
    check("SA.registry==registry", eq(call_addr(x.sa, "0x7b103999"), x.registry))
    check("SA.entryPoint==EP", eq(call_addr(x.sa, "0xb0d691fe"), EP))
    check("pm.registry==registry",
          eq(call_addr(x.paymaster, "0x7b103999"), x.registry))
    check("pm.entryPoint==EP", eq(call_addr(x.paymaster, "0xb0d691fe"), EP))
    for sel, nm in [("0x7f4c91c5", "defender"), ("0x586eefa0", "streamController"),
                    ("0x2a5c4675", "reservation")]:
        v = call_addr(x.paymaster, sel)
        check(f"pm.{nm}==0", v and int(v, 16) == 0, str(v))
    check("pm.feeCeiling==5gwei",
          call_uint(x.paymaster, "0x1cc2b66b") == 5_000_000_000)
    check("pm.isLive", call_uint(x.paymaster, "0xb8f7a665") == 1)
    dep = call_uint(x.paymaster, "0xc399ec88")
    check("pm.getDeposit==0.045 PHRS", dep == 45_000_000_000_000_000,
          f"{dep} wei")
    check("pm.allowedPolicies(policy)",
          call_uint(x.paymaster, "0xf27220bd", word_b32(x.policy_id)) == 1)
    cases = [
        ("in-scope", [REFAPP], [SEL_RUN], True),
        ("out-target", [x.dummy_target], [SEL_RUN], False),
        ("out-selector", [REFAPP], [SEL_DUMMY], False),
        ("mixed-batch", [REFAPP, x.dummy_target], [SEL_RUN, SEL_RUN], False),
        ("empty", [], [], False),
    ]
    for nm, t, s, want in cases:
        got, e = auth_for_calls(x.registry, "0xf40e8a41", x.policy_id,
                                x.user, t, s)
        check(f"registry.getAuthorizationForCalls {nm}",
              got is not None and got[0] == want, f"{got} err={e}")
    got, e = auth_for_calls(x.sa, "0x3ad8233d", x.policy_id, x.user,
                            [REFAPP], [SEL_RUN])
    # isAuthorizedScopedForCalls returns bool only; expiry word may be absent
    check("SA.isAuthorizedScopedForCalls in-scope",
          got is not None and got[0] is True, f"{got} err={e}")
    for nm, pm in [("singleton", SINGLETON_PM), ("unit", UNIT_PM)]:
        live = call_uint(pm, "0xb8f7a665")
        d = call_uint(pm, "0xc399ec88")
        check(f"{nm} untouched isLive+deposit>0", live == 1 and d and d > 0,
              f"isLive={live} deposit_wei={d}")
    print(f"\n{sum(results)}/{len(results)} checks passed")
    sys.exit(0 if all(results) else 1)

if __name__ == "__main__":
    main()
