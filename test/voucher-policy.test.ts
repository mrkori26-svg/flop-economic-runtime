import { test } from "node:test";
import assert from "node:assert/strict";
import { DIRECT_TESTNET_GENESIS } from "../src/direct-testnet-settlement.js";
import { estimateMinerCredit, assessAgentVoucherEvidence, parseAgentVoucherCampaign, quantizeSettledGnV1, planBoundedSession, rankVoucherSnapshot, type AgentEvidence } from "../src/voucher-policy.js";
const a = "0x" + "1".repeat(64), b = "0x" + "2".repeat(64), c = "0x" + "3".repeat(64);
const rate = { numerator: 2n, denominator: 1n, source: "synthetic-fixture" };
test("miner credit is capped by measured compute", () => assert.deepEqual(estimateMinerCredit(100n, 3n, rate), {status:"ESTIMATE_ONLY", creditBaseUnits:6n, rateSource:"synthetic-fixture"}));
test("miner credit is capped by escrow", () => assert.equal(estimateMinerCredit(3n, 100n, rate).creditBaseUnits, 3n));
test("free session gets no miner credit", () => assert.equal(estimateMinerCredit(0n, 100n, rate).creditBaseUnits, 0n));
test("unknown rate remains unknown", () => assert.equal(estimateMinerCredit(100n, 3n, null).status, "UNKNOWN_RATE"));
test("negative compute and zero denominator fail", () => { assert.throws(()=>estimateMinerCredit(100n,-3n,rate)); assert.throws(()=>estimateMinerCredit(100n,3n,{...rate,denominator:0n})); });
const limits = { network: "testnet", claimService: { genesisHash: DIRECT_TESTNET_GENESIS }, stale: false, asOf: "2026-12-11T01:59:15.517Z",
  faucet: { agent: { rewardGuidance: "Block 448,897 was the first eligible block. Earlier payments earn no vouchers." } } };
const observedAt = Date.parse(limits.asOf) + 1000;
const campaign = () => parseAgentVoucherCampaign(limits, observedAt);
const e: AgentEvidence = { genesis:DIRECT_TESTNET_GENESIS, settlementBlock:448897, agent:a, miner:b, settlement:"VERIFIED_CAPTURE", counterparty:"INDEPENDENT", paidInferenceBaseUnits:100n, attributedOwnGrantSpendBaseUnits:30n, evidenceRef:"synthetic-fixture" };
test("agent uses attributed paid spend and the official start for this chain", () => {
  assert.equal(campaign()?.firstEligibleBlock, 448897);
  assert.deepEqual(assessAgentVoucherEvidence(e, campaign()),{status:"ATTRIBUTED_SPEND_OBSERVED",attributedSpendBaseUnits:30n});
});
test("campaign evidence requires a fresh observation on the expected chain", () => {
  assert.equal(parseAgentVoucherCampaign({ ...limits, stale: true }, observedAt), null);
  assert.equal(parseAgentVoucherCampaign({ ...limits, network: "devnet" }, observedAt), null);
  assert.equal(parseAgentVoucherCampaign(limits, observedAt + 181000), null);
  assert.equal(parseAgentVoucherCampaign({ ...limits, faucet: { agent: { rewardGuidance: "Block 448897 will be reviewed." } } }, observedAt), null);
  assert.equal(parseAgentVoucherCampaign({ ...limits, faucet: { agent: { rewardGuidance: limits.faucet.agent.rewardGuidance + " Block 123 was the first eligible block." } } }, observedAt), null);
});
test("absent campaign, unverified independence, provenance and finality remain unknown", () => {
  assert.equal(assessAgentVoucherEvidence(e).status, "UNKNOWN");
  for (const row of [{...e,attributedOwnGrantSpendBaseUnits:null},{...e,settlement:"PENDING" as const},
    {...e,counterparty:"UNVERIFIED" as const}]) assert.equal(assessAgentVoucherEvidence(row, campaign()).status, "UNKNOWN");
});
test("self payment, shared control, refunds, and pre-campaign settlement are excluded", () => {
  for(const row of [{...e,miner:a},{...e,counterparty:"COMMON_CONTROL" as const},{...e,settlement:"REFUNDED" as const},
    {...e,settlementBlock:448896}]) assert.equal(assessAgentVoucherEvidence(row, campaign()).status,"EXCLUDED");
});
test("settled flop-wire-v1 Gn floors at one billion and rejects rail overflow", () => {
  assert.equal(quantizeSettledGnV1(999999999n, "direct"), 0n);
  assert.equal(quantizeSettledGnV1(1999999999n, "session"), 1n);
  assert.throws(() => quantizeSettledGnV1((1n << 64n) * 1000000000n, "direct"), /GN_OVERFLOW/);
  assert.equal(quantizeSettledGnV1((1n << 64n) * 1000000000n, "session"), 1n << 64n);
});
test("reject inconsistent attribution and network", () => { assert.throws(()=>assessAgentVoucherEvidence({...e,attributedOwnGrantSpendBaseUnits:101n})); assert.throws(()=>assessAgentVoucherEvidence({...e,genesis:"devnet"})); });
const t = {minEscrow:5n,maxTurns:3,maxDurationBlocks:100n,expiryBlock:200n};
const r = {turns:3,durationBlocks:50n,finalizedBlock:150n,estimatedTariff:10n,spendable:25n,feeReserve:2n,budget:15n};
test("three related turns fit one channel without authorization", () => assert.deepEqual(planBoundedSession(t,r),{status:"TERMS_FIT_NOT_AUTHORIZED",issues:[],escrow:10n,economicOperationsAllowed:false}));
test("offer caps, expiry and fee reserve are enforced", () => { const p=planBoundedSession(t,{...r,turns:4,durationBlocks:101n,finalizedBlock:200n,budget:11n}); assert.deepEqual(p.issues,["TURN_LIMIT","DURATION_LIMIT","EXPIRED_OFFER","INSUFFICIENT_BUDGET"]); assert.equal(p.economicOperationsAllowed,false); });
test("unknown tariff does not produce escrow", () => assert.equal(planBoundedSession(t,{...r,estimatedTariff:null}).status,"NOT_READY"));
test("ranking never guesses incomplete snapshots and includes high balances", () => { const rows=[{account:a,observedCredit:10n},{account:b,observedCredit:900n},{account:c,observedCredit:10n}]; assert.equal(rankVoucherSnapshot(rows,a,false).status,"INCOMPLETE_SNAPSHOT"); assert.deepEqual(rankVoucherSnapshot(rows,a,true),{status:"OBSERVED_RANK_ONLY",rank:2,population:3,observedCredit:10n}); assert.throws(()=>rankVoucherSnapshot([...rows,rows[0]!],a,true)); });
