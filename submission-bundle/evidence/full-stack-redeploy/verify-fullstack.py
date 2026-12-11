#!/usr/bin/env python3
"""Read-only live verification of GasPass full-stack unit (steps 1-18, no grant)."""
import hashlib, json, time, urllib.request, sys
RPC="https://atlantic.dplabs-internal.com"
EP="0x0000000071727De22E5E9d8BAf0edAc6f37da032"
A="0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54"
USER="0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa"
REFAPP="0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983"
DUMMY="0x000000000000000000000000000000000000dEaD"
POLICY="0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3"
ADDRS={"lib":"0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9","registry":"0x229470a14bb09BBc1f8830D8F1a1E5713fF47878",
"scopedAuthorization":"0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1","defender":"0x56DE1710Bdd9f186f3355307617E333ae3F80F7E",
"paymaster":"0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7","reservation":"0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6"}
SIZES={"lib":23247,"registry":18078,"scopedAuthorization":9503,"defender":11365,"paymaster":23719,"reservation":10358}
def rpc(m,p):
    for i in range(10):
        try:
            req=urllib.request.Request(RPC,data=json.dumps({"jsonrpc":"2.0","id":1,"method":m,"params":p}).encode(),
                headers={"Content-Type":"application/json","User-Agent":"gaspass-s2-verify"})
            with urllib.request.urlopen(req,timeout=25) as r: d=json.load(r)
            return d.get("result"),d.get("error")
        except Exception as e:
            if i==9: raise
            time.sleep(min(2*(i+1),10))
def wa(a): return a.lower().replace("0x","").rjust(64,"0")
def wi(n): return format(n,"064x")
def wb(h): return h.lower().replace("0x","").rjust(64,"0")
def call(to,data,frm=None):
    tx={"to":to,"data":data}
    if frm: tx["from"]=frm
    return rpc("eth_call",[tx,"latest"])
def caddr(to,sel,arg=""):
    r,e=call(to,sel+arg); return ("0x"+r[-40:]) if r and len(r)>=66 else None
def cuint(to,sel,arg=""):
    r,e=call(to,sel+arg); return int(r,16) if r and r!="0x" else None
results=[]
def check(name,ok,detail=""):
    results.append({"name":name,"pass":bool(ok),"detail":str(detail)})
    print(f"{'PASS' if ok else 'FAIL'}  {name}  {detail}",flush=True)
eq=lambda a,b: a and b and a.lower()==b.lower()
chain,_=rpc("eth_chainId",[]); blk,_=rpc("eth_getBlockByNumber",["latest",False])
print("chain",int(chain,16),"block",int(blk["number"],16),"baseFee",int(blk["baseFeePerGas"],16),"timestamp",int(blk["timestamp"],16))
check("chainId 688689",int(chain,16)==688689)
for name,addr in ADDRS.items():
    code,_=rpc("eth_getCode",[addr,"latest"]); size=(len(code)-2)//2 if code and code!="0x" else 0
    sha=hashlib.sha256(bytes.fromhex(code[2:])).hexdigest() if size else "-"
    check(f"{name} code size EIP-170",size==SIZES[name] and size<=24576,f"{addr} {size}B expected {SIZES[name]}B sha256={sha}")
reg,sa,df,pm,rs=ADDRS["registry"],ADDRS["scopedAuthorization"],ADDRS["defender"],ADDRS["paymaster"],ADDRS["reservation"]
check("registry.scopedAuthorization==SA",eq(caddr(reg,"0x4a54e2a4"),sa))
check("SA.registry==registry",eq(caddr(sa,"0x7b103999"),reg))
check("SA.entryPoint==EP",eq(caddr(sa,"0xb0d691fe"),EP))
check("pm.registry==registry",eq(caddr(pm,"0x7b103999"),reg))
check("pm.defender==defender",eq(caddr(pm,"0x7f4c91c5"),df))
check("pm.reservation==reservation",eq(caddr(pm,"0x2a5c4675"),rs))
check("pm.entryPoint==EP",eq(caddr(pm,"0xb0d691fe"),EP))
sc=caddr(pm,"0x586eefa0"); check("pm.streamController==0 streams OFF",sc and int(sc,16)==0,sc)
check("defender.registry==registry",eq(caddr(df,"0x7b103999"),reg))
r,e=call(df,"0xee89ef3a"); check("defender.policyId==policyId",r and r.lower()=="0x"+POLICY[2:],r)
check("reservation.registry==registry",eq(caddr(rs,"0x7b103999"),reg))
check("reservation.paymaster==pm",eq(caddr(rs,"0x16e4cbf9"),pm))
check("reservation.reservers(A)==true",cuint(rs,"0x2b57d768",wa(A))==1)
check("reservation.reservers(user)==false",cuint(rs,"0x2b57d768",wa(USER))==0)
check("pm.feeCeiling==5gwei",cuint(pm,"0x1cc2b66b")==5_000_000_000)
check("pm.isLive",cuint(pm,"0xb8f7a665")==1)
check("pm.getDeposit==0.1 PHRS",cuint(pm,"0xc399ec88")==100_000_000_000_000_000,cuint(pm,"0xc399ec88"))
check("pm.fundingSnapshot==0.1",cuint(pm,"0x951eb40f",wb(POLICY))==100_000_000_000_000_000)
check("pm.allowedPolicies(policy)",cuint(pm,"0xf27220bd",wb(POLICY))==1)
r,e=call(pm,"0x5c8e77ae"); check("pm.boundPolicyId==policyId",r and r.lower()=="0x"+POLICY[2:],r)
check("registry.isPolicyActive",cuint(reg,"0x94b9d1d9",wb(POLICY))==1)
r,e=call(reg,"0x9f2d79cd",) if False else call(reg,"0x9f2d79cd"+wa(pm))
check("registry.paymasterPolicy(pm)==policyId",r and r.lower()=="0x"+POLICY[2:],r)
# defender params
cap=cuint(df,"0x10b25751"); thr=cuint(df,"0x31f7585b"); win=cuint(df,"0x9cdd72b7")
check("defender.globalSpendCap derived ~0.029247",cap==29247000000000000 or (cap and 29_000_000_000_000_000<cap<30_000_000_000_000_000),cap)
check("defender.spendRateThreshold derived",thr==6499333333333,thr)
check("defender.spendRateWindow==3600",win==3600,win)
check("defender.isPaused==false",cuint(df,"0xb187bd26")==0)
check("defender.isCircuitBreakerTripped==false",cuint(df,"0xd8da3b49")==0)
check("pm.paused==false",cuint(pm,"0x5c975abb")==0)
# policy decode
r,e=call(reg,"0xa3f685f9"+wb(POLICY))
words=[r[2+i*64:2+(i+1)*64] for i in range((len(r)-2)//64)]
# first word offset to tuple
base=int(words[0],16)//32
def W(i): return words[base+i]
def Waddr(i): return "0x"+W(i)[-40:]
def Wint(i): return int(W(i),16)
pol={"policyId":"0x"+W(0),"sponsor":Waddr(1),"paymaster":Waddr(2),"entitlementTokenId":Wint(3),
"maxGasPerTx":Wint(5),"maxSpendPerTx":Wint(9),"perUserCap":Wint(10),"sponsorBudget":Wint(11),
"expiry":Wint(19),"status":Wint(20),"requiresReservation":Wint(21)}
# arrays at offsets 16,17 relative to tuple base
for idx,key in [(17,"allowedTargets"),(18,"allowedSelectors")]:
    off=base+Wint(idx)//32; ln=int(words[off],16)
    pol[key]=[words[off+1+j] for j in range(ln)]
print("policy",json.dumps(pol))
check("policy.policyId",pol["policyId"].lower()==POLICY)
check("policy.sponsor==A",eq(pol["sponsor"],A))
check("policy.paymaster==pm",eq(pol["paymaster"],pm))
check("policy.maxGasPerTx==500000",pol["maxGasPerTx"]==500000)
check("policy.maxSpendPerTx==0.01",pol["maxSpendPerTx"]==10_000_000_000_000_000)
check("policy.perUserCap==0.05",pol["perUserCap"]==50_000_000_000_000_000)
check("policy.sponsorBudget==1",pol["sponsorBudget"]==1_000_000_000_000_000_000)
check("policy.status ACTIVE(1)",pol["status"]==1)
check("policy.requiresReservation==true",pol["requiresReservation"]==1)
check("policy.allowedTargets==[RefApp]",len(pol["allowedTargets"])==1 and eq("0x"+pol["allowedTargets"][0][-40:],REFAPP),pol["allowedTargets"])
check("policy.allowedSelectors==[run]",len(pol["allowedSelectors"])==1 and pol["allowedSelectors"][0][:8]=="a444f5e9",pol["allowedSelectors"])
# authorization / scope fail-closed (no grant registered)
def auth_calls(to,sel,targets,selectors):
    head=wb(POLICY)+wa(USER)+wi(128)+wi(128+32+32*len(targets))
    tail=wi(len(targets))+"".join(wa(t) for t in targets)+wi(len(selectors))+"".join(s.ljust(64,"0") for s in selectors)
    r,e=call(to,sel+head+tail)
    if e or not r: return None,e
    return (int(r[2:66],16)!=0, int(r[66:130],16) if len(r)>=130 else None),None
for nm,t,s in [("in-scope(no grant)",[REFAPP],["a444f5e9"]),("out-target",[DUMMY],["a444f5e9"]),
               ("out-selector",[REFAPP],["12345678"]),("mixed",[REFAPP,DUMMY],["a444f5e9","a444f5e9"]),("empty",[],[])]:
    got,e=auth_calls(reg,"0xf40e8a41",t,s)
    check(f"registry.getAuthorizationForCalls {nm} == false (fail-closed, grant pending)",got is not None and got[0]==False,f"{got} err={e}")
got,e=auth_calls(sa,"0x3ad8233d",[REFAPP],["a444f5e9"])
check("SA.isAuthorizedScopedForCalls in-scope == false (no grant)",got is not None and got[0]==False,f"{got} err={e}")
check("registry.isAuthorized(policy,user)==false",cuint(reg,"0x956db465",wb(POLICY)+wa(USER))==0)
check("SA.isAuthorizedScoped==false",cuint(sa,"0xa7001e66",wb(POLICY)+wa(USER))==0)
# evaluateSponsorship(address,address,bytes4,uint256,bytes) context=abi.encode(policyId)?
# try context = policyId bytes; eligible must be false without grant either way
for nm,t,s in [("in-scope",REFAPP,"a444f5e9"),("out-target",DUMMY,"a444f5e9"),("out-selector",REFAPP,"12345678")]:
    ctx=bytes.fromhex(POLICY[2:])
    data="0x28457b89"+wa(USER)+wa(t)+s.ljust(64,"0")+wi(500000)+wi(160)+wi(len(ctx))+ctx.hex().ljust(64,"0")
    r,e=call(pm,data)
    elig=int(r[2:66],16) if r and len(r)>=66 else None
    check(f"pm.evaluateSponsorship {nm} eligible==false (no grant)",elig==0,f"elig={elig} err={e} ret={str(r)[:80]}")
# validatePaymasterUserOp from EP, in-scope and out-scope: both UserNotAuthorized (no grant)
def validate(target,selector_inner):
    inner=bytes.fromhex(selector_inner)+int(1).to_bytes(32,"big")
    # execute(address,uint256,bytes)
    calldata=bytes.fromhex("b61d27f6")+bytes.fromhex(wa(target))+int(0).to_bytes(32,"big")+int(96).to_bytes(32,"big")+len(inner).to_bytes(32,"big")+inner.ljust(((len(inner)+31)//32)*32,b"\x00")
    valid_until=int(blk["timestamp"],16)+900
    pmd=bytes.fromhex(pm[2:])+(150000).to_bytes(16,"big")+(50000).to_bytes(16,"big")+bytes.fromhex(POLICY[2:])+valid_until.to_bytes(32,"big")[-6:].rjust(32,b"\x00")[-32:]
    # NOTE abi.encode(bytes32,uint48) = 64 bytes; total must be 116: 52+64=116
    assert len(pmd)==116,len(pmd)
    # PackedUserOperation tuple encoding
    sender=wa(USER); nonce=wi(0)
    agl=((200000<<128)|100000); pre=wi(50000); fees=((1<<128)|1_000_000_000)
    # head: sender,nonce,off init,off call,agl,pre,fees,off pmd,off sig = 9 words
    def dyn(b): return wi(len(b))+b.hex().ljust(((len(b)+31)//32)*64,"0")
    init=dyn(b""); calld=dyn(calldata); pmdd=dyn(pmd); sig=dyn(b"")
    head_len=9*32
    off_init=head_len; off_call=off_init+len(init)//2; off_pmd=off_call+len(calld)//2; off_sig=off_pmd+len(pmdd)//2
    tup=sender+nonce+wi(off_init)+wi(off_call)+wi(agl)+pre+wi(fees)+wi(off_pmd)+wi(off_sig)+init+calld+pmdd+sig
    data="0x52b7512c"+wi(96)+wb("0x"+"11"*32)+wi(1_000_000_000_000_000)+tup
    return call(pm,data,frm=EP)
for nm,t,s in [("in-scope",REFAPP,"a444f5e9"),("out-target",DUMMY,"a444f5e9"),("out-selector",REFAPP,"12345678")]:
    r,e=validate(t,s)
    errdata=""
    if e: errdata=str(e.get("data") or e)[:200]
    check(f"pm.validatePaymasterUserOp {nm} reverts UserNotAuthorized (0xb61b3834, no grant)",
          e is not None and "b61b3834" in errdata.lower(),f"err={errdata} ret={str(r)[:80]}")
# S1-02: reserve() by reserver A naming unauthorized user -> revert; by stranger -> revert
exp=int(blk["timestamp"],16)+1800
rdata="0x8c20c3bb"+wb("0x"+"22"*32)+wb(POLICY)+wa(USER)+wi(1_000_000_000_000_000)+wb("0x"+"00"*32)+wi(exp)
r,e=call(rs,rdata,frm=A)
check("S1-02 reserve() reserver naming unauthorized user reverts",e is not None,f"err={str(e)[:220]} ret={r}")
r,e=call(rs,rdata,frm=DUMMY)
check("reserve() stranger reverts (onlyReserverOrSelf)",e is not None,f"err={str(e)[:220]} ret={r}")
# singleton/unit/proof unchanged
for nm,addr,dep in [("singleton","0x1CD0503bacfa3De01239C38987308c718A67e50E",4999355403000000000),
                    ("unit","0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc",1998788892000000000),
                    ("proof","0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4",45000000000000000)]:
    d=cuint(addr,"0xc399ec88"); live=cuint(addr,"0xb8f7a665"); fee=cuint(addr,"0x1cc2b66b")
    code,_=rpc("eth_getCode",[addr,"latest"]); size=(len(code)-2)//2
    check(f"{nm} unchanged deposit/isLive/feeCeiling",d==dep and live==1 and fee==5_000_000_000,f"code={size}B deposit={d} isLive={live} fee={fee}")
bal,_=rpc("eth_getBalance",[A,"latest"]); nonce,_=rpc("eth_getTransactionCount",[A,"latest"])
print("A final balance",int(bal,16),"nonce",int(nonce,16))
check("A nonce==92",int(nonce,16)==92)
check("A balance reconciles 139432283942360224-122674281022674281",int(bal,16)==139432283942360224-122674281022674281,int(bal,16))
pmbal,_=rpc("eth_getBalance",[pm,"latest"]); print("pm balance",int(pmbal,16))
print(f"\n{sum(1 for x in results if x['pass'])}/{len(results)} checks passed")
json.dump({"checks":results,"policy":pol,"aBalance":int(bal,16),"aNonce":int(nonce,16),
 "defender":{"globalSpendCap":cap,"spendRateThreshold":thr,"spendRateWindow":win}},
 open("/tmp/verify-results.json","w"),indent=2)
sys.exit(0 if all(x["pass"] for x in results) else 1)
