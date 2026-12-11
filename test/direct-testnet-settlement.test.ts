import {test} from "node:test";
import assert from "node:assert/strict";
import {DIRECT_TESTNET_GENESIS,verifyDirectTestnetCapture,type DirectObservation,type DirectExpectation} from "../src/direct-testnet-settlement.js";
const h=(n:string)=>"0x"+n.repeat(64);
const payer="5EADPd3MrSZsCVx5cQdzCNF7TBNfvruntjzoS9btTfL2TgBm",miner="5EA9iNrZzNS2eAiZNQv55pA1hUYGVS8aK4ZQsfxuQcnx48ZD";
const expected:DirectExpectation={channel:h("a"),payer,miner,modelHash:h("b"),escrow:"50000000000000000"};
const fixture=():DirectObservation=>({genesis:DIRECT_TESTNET_GENESIS,finalized:300,channel:expected.channel,channelState:{agent:payer,miner,modelHash:expected.modelHash,escrow:"0x000000000000000000b1a2bc2ec50000",state:{closed:null}},blocks:[
{number:100,hash:h("1"),events:[{method:"ForceOpenRequested",data:[expected.channel,payer,miner,expected.escrow,695]}]},
{number:110,hash:h("2"),events:[{method:"ChannelOpened",data:[expected.channel,payer,miner,expected.escrow,expected.modelHash]}]},
{number:260,hash:h("3"),events:[{method:"ValidatorFeeAccrued",data:[expected.channel,payer,miner,"7000000000000000"]},{method:"AuditFeeEarmarked",data:[expected.channel,500000000000000]},{method:"Settled",data:[expected.channel,"42500000000000000",0,180,true]}]}
]});
test("direct capture reconciles full escrow and fees",()=>assert.deepEqual(verifyDirectTestnetCapture(fixture(),expected),{status:"VERIFIED_CAPTURE",reason:"COOPERATIVE_DIRECT_SETTLEMENT",gross:expected.escrow,minerPaid:"42500000000000000",validatorFee:"7000000000000000",auditFee:"500000000000000",burned:"0"}));
const invalidCases:[string,(x:DirectObservation)=>void][]=[
["wrong network",x=>{x.genesis=h("f")}],["wrong channel",x=>{x.channel=h("f")}],
["wrong payer",x=>{x.channelState.agent=miner}],["wrong model",x=>{x.channelState.modelHash=h("f")}],
["nonfinal event",x=>{x.finalized=259}],["duplicate block",x=>{x.blocks.push(x.blocks[2]!)}],
["missing fee",x=>{x.blocks[2]!.events.shift()}],["duplicate settlement",x=>{x.blocks[2]!.events.push(x.blocks[2]!.events[2]!)}],
["payout mismatch",x=>{x.blocks[2]!.events[2]!.data[1]="1"}],["wrong opening payer",x=>{x.blocks[0]!.events[0]!.data[1]=miner}],
["unsafe JSON integer",x=>{x.blocks[2]!.events[2]!.data[1]=42500000000000000}],["no verified output",x=>{x.blocks[2]!.events[2]!.data[3]=0}],
["noncooperative",x=>{x.blocks[2]!.events[2]!.data[4]=false}],["not closed",x=>{x.channelState.state={open:null}}],
["conflicting refund",x=>{x.blocks[2]!.events.push({method:"TimedOutRefunded",data:[expected.channel]})}],
["bad ABI",x=>{x.blocks[2]!.events[2]!.data.pop()}]
];
for(const [name,mutate] of invalidCases)test("reject "+name,()=>{const x=fixture();mutate(x);assert.equal(verifyDirectTestnetCapture(x,expected).status,"INVALID")});
test("missing finalized settlement stays pending",()=>{const x=fixture();x.blocks.pop();assert.equal(verifyDirectTestnetCapture(x,expected).status,"PENDING")});
test("refund is not spend",()=>{const x=fixture();x.blocks[2]!.events=[{method:"TimedOutRefunded",data:[expected.channel]}];assert.equal(verifyDirectTestnetCapture(x,expected).status,"PENDING")});
test("third-party capture cannot settle own reservation",()=>assert.equal(verifyDirectTestnetCapture(fixture(),{...expected,payer:miner}).status,"INVALID"));
