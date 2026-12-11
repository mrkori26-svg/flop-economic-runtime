// Normalized Testnet event verification. The caller must obtain block/hash/event
// evidence independently from the pinned finalized RPC; a file is not proof of provenance.
export const DIRECT_TESTNET_GENESIS = "0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800";
type Event = { method: string; data: unknown[] };
type Block = { number: number; hash: string; events: Event[] };
export type DirectExpectation = { channel: string; payer: string; miner: string; modelHash: string; escrow: string };
export type DirectObservation = { genesis: string; finalized: number; channel: string; channelState: Record<string, unknown>; blocks: Block[] };
type Result = { status: "VERIFIED_CAPTURE" | "PENDING" | "INVALID"; reason: string; gross?: string; minerPaid?: string; validatorFee?: string; auditFee?: string; burned?: string };
const hex = (x: unknown): x is string => typeof x === "string" && /^0x[0-9a-f]{64}$/.test(x);
const amount = (x: unknown): bigint => {
  if (typeof x === "number" && Number.isSafeInteger(x) && x >= 0) return BigInt(x);
  if (typeof x === "string" && (/^(0|[1-9][0-9]{0,38})$/.test(x) || /^0x[0-9a-f]{1,32}$/.test(x))) {
    const n=BigInt(x); if(n < (1n<<128n)) return n;
  }
  throw new Error("INVALID_AMOUNT");
};
const account = (x: unknown): x is string => typeof x === "string" && /^[1-9A-HJ-NP-Za-km-z]{46,50}$/.test(x);
const invalid = (reason: string): Result => ({status:"INVALID",reason});
const pending = (reason: string): Result => ({status:"PENDING",reason});
export function verifyDirectTestnetCapture(obs: DirectObservation, expected: DirectExpectation): Result {
  try {
    if (!obs || !expected || obs.genesis !== DIRECT_TESTNET_GENESIS) return invalid("NETWORK");
    if (!hex(expected.channel)||!hex(expected.modelHash)||!account(expected.payer)||!account(expected.miner)||expected.payer===expected.miner) return invalid("EXPECTED_IDENTITY");
    if (obs.channel!==expected.channel) return invalid("CHANNEL");
    const gross=amount(expected.escrow);
    if(gross===0n) return invalid("ESCROW");
    if(!Number.isSafeInteger(obs.finalized)||obs.finalized<0||!Array.isArray(obs.blocks)||obs.blocks.length>256) return invalid("BLOCKS");
    const c=obs.channelState;
    if(!c||c.agent!==expected.payer||c.miner!==expected.miner||c.modelHash!==expected.modelHash||amount(c.escrow)!==gross) return invalid("CHANNEL_BINDING");
    const seen=new Set<number>(), hashes=new Set<string>();
    const events: {block:number; event:Event}[]=[];
    for(const b of obs.blocks){
      if(!Number.isSafeInteger(b.number)||b.number<0||b.number>obs.finalized||!hex(b.hash)||seen.has(b.number)||hashes.has(b.hash)||!Array.isArray(b.events)||b.events.length>10000) return invalid("FINALITY_OR_DUPLICATE_BLOCK");
      seen.add(b.number); hashes.add(b.hash);
      for(const e of b.events){
        if(!e||typeof e.method!=="string"||!Array.isArray(e.data)) return invalid("MALFORMED_EVENT");
        if(e.data[0]===expected.channel) events.push({block:b.number,event:e});
      }
    }
    const get=(m:string)=>events.filter(e=>e.event.method===m);
    const opened=get("ChannelOpened"), requested=get("ForceOpenRequested"), settled=get("Settled"), validator=get("ValidatorFeeAccrued"), audit=get("AuditFeeEarmarked");
    const refunds=events.filter(e=>["TimedOutRefunded","ForceOpenExpired","ForceOpenExpiredRefunded","ChannelRefunded"].includes(e.event.method));
    if(refunds.length&&settled.length) return invalid("CONFLICTING_TERMINAL_EVENTS");
    if(refunds.length) return pending("REFUND_REQUIRES_SEPARATE_RECONCILIATION");
    if(settled.length===0) return pending("NO_FINALIZED_SETTLEMENT");
    if(settled.length!==1||opened.length!==1||requested.length!==1||validator.length!==1||audit.length!==1) return invalid("INCOMPLETE_OR_DUPLICATE_EVENT_SET");
    const [rq,op,st,v,a]=[requested[0],opened[0],settled[0],validator[0],audit[0]];
    if(!rq||!op||!st||!v||!a) return invalid("MISSING_EVENT");
    const rd=rq.event.data,od=op.event.data,sd=st.event.data,vd=v.event.data,ad=a.event.data;
    if(rd.length!==5||od.length!==5||sd.length!==5||vd.length!==4||ad.length!==2) return invalid("EVENT_ABI");
    if(rd[1]!==expected.payer||rd[2]!==expected.miner||amount(rd[3])!==gross||od[1]!==expected.payer||od[2]!==expected.miner||amount(od[3])!==gross||od[4]!==expected.modelHash) return invalid("OPEN_BINDING");
    if(!(rq.block<=op.block&&op.block<=st.block&&v.block===st.block&&a.block===st.block)) return invalid("EVENT_ORDER");
    if(!c.state||typeof c.state!=="object"||!Object.prototype.hasOwnProperty.call(c.state,"closed")) return invalid("CHANNEL_NOT_CLOSED");
    const minerPaid=amount(sd[1]), burned=amount(sd[2]), validatorFee=amount(vd[3]), auditFee=amount(ad[1]);
    if(sd[4]!==true||amount(sd[3])===0n||minerPaid===0n||minerPaid+burned+validatorFee+auditFee!==gross) return invalid("PAYOUT_CONSERVATION_OR_NONCOOPERATIVE");
    return {status:"VERIFIED_CAPTURE",reason:"COOPERATIVE_DIRECT_SETTLEMENT",gross:String(gross),minerPaid:String(minerPaid),validatorFee:String(validatorFee),auditFee:String(auditFee),burned:String(burned)};
  } catch { return invalid("MALFORMED_CAPTURE"); }
}

type HistoricalEvent = Event & {section:string; index:number};
type HistoricalBlock = {number:number; hash:string; events:HistoricalEvent[]};
type HistoricalObservation = {genesis:string; finalizedHeight:number; channel:string; owner:string;
  open:HistoricalBlock; close:HistoricalBlock};
type WalletFeeClaim = {blockHash:string;index:number;amountRaw:string};

export function sumUniqueTestnetWalletFees(claims: readonly WalletFeeClaim[]) {
  const seen = new Map<string,bigint>();
  for (const claim of claims) {
    if (!hex(claim.blockHash) || !Number.isSafeInteger(claim.index) || claim.index<0) throw Error("INVALID_WALLET_FEE_REFERENCE");
    const id = claim.blockHash+":"+claim.index;
    const fee = amount(claim.amountRaw);
    const prior = seen.get(id);
    if (prior!==undefined && prior!==fee) throw Error("CONFLICTING_WALLET_FEE");
    seen.set(id,fee);
  }
  return String([...seen.values()].reduce((sum,fee)=>sum+fee,0n));
}

/** Reconcile only events read from the caller's independently bound finalized blocks. */
export function reconcileOwnedTestnetChannel(observation: HistoricalObservation) {
  const unverified = (reason:string) => ({status:"UNVERIFIED" as const,reason});
  try {
    const {genesis, finalizedHeight,channel,owner,open,close} = observation;
    if (genesis !== DIRECT_TESTNET_GENESIS || !hex(channel) || !account(owner) ||
        !Number.isSafeInteger(finalizedHeight) || ![open,close].every(b => hex(b.hash) &&
          Number.isSafeInteger(b.number) && b.number>0 && b.number<=finalizedHeight) || open.number>close.number ||
        (open.number===close.number)!==(open.hash===close.hash)) return unverified("FINALITY_OR_CHANNEL_INVALID");
    const matches = (block:HistoricalBlock,methods:string[]) => block.events.filter(e =>
      e.section==="computeChannel" && methods.includes(e.method) && e.data[0]===channel);
    const succeeded = (block:HistoricalBlock,event:HistoricalEvent) => Number.isSafeInteger(event.index) && event.index>=0 &&
      block.events.filter(e=>e.index===event.index && e.section==="system" && e.method==="ExtrinsicSuccess").length===1;
    const opened = matches(open,["ChannelOpened"]);
    const requested = matches(open,["ForceOpenRequested"]);
    const origin = opened[0] ?? requested[0];
    if (!origin || opened.length>1 || requested.length>1 || !succeeded(open,origin)) return unverified("OPENING_UNBOUND");
    const [,payer,miner,rawEscrow] = origin.data;
    const escrow = amount(rawEscrow);
    if (payer!==owner || !account(miner) || miner===owner || escrow===0n ||
        [...opened,...requested].some(e=>e.data[1]!==payer || e.data[2]!==miner || amount(e.data[3])!==escrow))
      return unverified("OPENING_TERMS_UNBOUND");

    const termini = matches(close,["Settled","TimedOutRefunded","ForceOpenExpired","DegradedRefunded"]);
    const terminal = termini[0];
    if (!terminal || termini.length!==1 || !succeeded(close,terminal)) return unverified("TERMINAL_EVENT_UNBOUND");
    if (open.number===close.number && origin.index>terminal.index) return unverified("TERMINAL_EVENT_ORDER");
    const walletFee = (block:HistoricalBlock,index:number):WalletFeeClaim[] => {
      const fees = block.events.filter(e=>e.index===index && e.section==="transactionPayment" &&
        e.method==="TransactionFeePaid" && e.data[0]===owner);
      if (fees.length>1) throw Error("DUPLICATE_WALLET_FEE");
      return fees[0] ? [{blockHash:block.hash,index,amountRaw:String(amount(fees[0].data[1]))}] : [];
    };
    const walletFeeClaims = [...walletFee(open,origin.index),...walletFee(close,terminal.index)];
    const transactionFeeRaw = sumUniqueTestnetWalletFees(walletFeeClaims);
    const bound = {channel,miner,escrowRaw:String(escrow),transactionFeeRaw,walletFeeClaims,openBlock:open.number,terminalBlock:close.number};
    if (terminal.method!=="Settled") {
      const refund = amount(terminal.data[terminal.method==="TimedOutRefunded" ? 1 : 2]);
      if (refund>escrow) return unverified("REFUND_EXCEEDS_ESCROW");
      return {status:"REFUNDED" as const,...bound,refundRaw:String(refund),unallocatedRaw:String(escrow-refund)};
    }

    const [,paid,burn,gn,cooperative] = terminal.data;
    const minerPaid=amount(paid), burned=amount(burn), settledGn=amount(gn);
    const protocolFee = (method:string, offset:number) => {
      const events = matches(close,[method]).filter(e=>e.index===terminal.index);
      if (events.length>1) throw Error("DUPLICATE_PROTOCOL_FEE");
      return events[0] ? amount(events[0].data[offset]) : 0n;
    };
    const validatorFee = protocolFee("ValidatorFeeAccrued",3), auditFee = protocolFee("AuditFeeEarmarked",1);
    const distributed = minerPaid+burned+validatorFee+auditFee;
    if (typeof cooperative!=="boolean" || distributed>escrow) return unverified("PAYOUT_OR_ABI_INVALID");
    return {status:"SETTLED" as const,...bound,minerPaidRaw:String(minerPaid),burnedRaw:String(burned),
      validatorFeeRaw:String(validatorFee),auditFeeRaw:String(auditFee),unallocatedRaw:String(escrow-distributed),
      refundRaw:null,settledGn:String(settledGn),cooperative};
  } catch {
    return unverified("CHANNEL_EVIDENCE_MALFORMED");
  }
}
