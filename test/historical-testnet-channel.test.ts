import assert from "node:assert/strict";
import test from "node:test";
import {DIRECT_TESTNET_GENESIS, reconcileOwnedTestnetChannel, sumUniqueTestnetWalletFees} from "../src/direct-testnet-settlement.js";

const channel = "0x"+"1".repeat(64);
const owner = "5"+"A".repeat(47), miner = "5"+"B".repeat(47);
const open = {number:10,hash:"0x"+"2".repeat(64),events:[
  {section:"computeChannel",method:"ChannelOpened",index:3,data:[channel,owner,miner,"100"]},
  {section:"transactionPayment",method:"TransactionFeePaid",index:3,data:[owner,"2","0"]},
  {section:"system",method:"ExtrinsicSuccess",index:3,data:[]},
]};
const close = {number:12,hash:"0x"+"3".repeat(64),events:[
  {section:"computeChannel",method:"Settled",index:1,data:[channel,"70","5","123",true]},
  {section:"computeChannel",method:"ValidatorFeeAccrued",index:1,data:[channel,"Seller",miner,"10"]},
  {section:"computeChannel",method:"AuditFeeEarmarked",index:1,data:[channel,"5"]},
  {section:"transactionPayment",method:"TransactionFeePaid",index:1,data:[miner,"3","0"]},
  {section:"system",method:"ExtrinsicSuccess",index:1,data:[]},
]};
const proof = {genesis:DIRECT_TESTNET_GENESIS,finalizedHeight:20,channel,owner,open,close};

test("finalized historical accounting separates escrow, payout, protocol costs and buyer fees", () => {
  const row = reconcileOwnedTestnetChannel(proof);
  assert.deepEqual(row, {status:"SETTLED",channel,miner,escrowRaw:"100",minerPaidRaw:"70",burnedRaw:"5",
    validatorFeeRaw:"10",auditFeeRaw:"5",unallocatedRaw:"10",transactionFeeRaw:"2",refundRaw:null,
    walletFeeClaims:[{blockHash:open.hash,index:3,amountRaw:"2"}],
    settledGn:"123",cooperative:true,openBlock:10,terminalBlock:12});
});

test("a batched extrinsic charges the wallet fee once across channel records", () => {
  const claim = {blockHash:open.hash,index:3,amountRaw:"2"};
  assert.equal(sumUniqueTestnetWalletFees([claim,claim,{...claim,index:4,amountRaw:"8"}]),"10");
  assert.throws(()=>sumUniqueTestnetWalletFees([claim,{...claim,amountRaw:"100"}]),/CONFLICTING_WALLET_FEE/);
});

test("refunds require an exact terminal block and preserve transaction fees", () => {
  const terminal = {...close,events:[
    {section:"computeChannel",method:"TimedOutRefunded",index:1,data:[channel,"100"]},
    {section:"transactionPayment",method:"TransactionFeePaid",index:1,data:[owner,"8","0"]},
    {section:"system",method:"ExtrinsicSuccess",index:1,data:[]},
  ]};
  const row = reconcileOwnedTestnetChannel({...proof, close:terminal});
  assert.equal(row.status,"REFUNDED");
  if (row.status === "REFUNDED") {
    assert.equal(row.refundRaw,"100");
    assert.equal(row.transactionFeeRaw,"10");
  }
  assert.equal(reconcileOwnedTestnetChannel({...proof, finalizedHeight:11}).status,"UNVERIFIED");
  assert.equal(reconcileOwnedTestnetChannel({...proof, owner:miner}).status,"UNVERIFIED");
  assert.equal(reconcileOwnedTestnetChannel({...proof, close:{...close,events:[...close.events,terminal.events[0]!]}}).status,"UNVERIFIED");
  assert.equal(reconcileOwnedTestnetChannel({...proof, close:{...close,events:close.events.filter(e=>e.section!=="system")}}).status,"UNVERIFIED");
});
