# Testnet voucher policy observations (2026-12-10)

The [official faucet limits](https://faucet.flop.network/limits) identified block 448,897 as the first eligible agent block on the December 10 Uruguay observation. The runtime reads the height from a fresh, Testnet-bound response. Run `flop-economic agent-voucher-campaign` to verify the currently published value.

[FLOP Labs' December 9 miner announcement](https://x.com/flop_labs/status/2130606135707398374) describes retroactive caps using delivered G_n and the fixed reference price. The agent campaign start serves a different purpose from that recalculation's cutoff. Supply separately verified reference pricing before producing a miner estimate. A channel price, a market quote or the unconsented reservation tariff has a different economic role.

Use settled inference and independently reconciled spend from the agent's own grant to assess agent spend. Confirm counterparty independence separately. A voucher balance is an observation of the chain asset. It does not prove fund provenance or a final Genesis allocation. Rank a complete, finalized single-role snapshot and preserve the original height and coverage.

The [flop-wire-v1 entry in the Yellow Paper decisions](https://github.com/flop-labs/yellowpaper/blob/main/decisions/v0.5.md) describes settled G_n as whole units of one billion effective FLOPs, rounded down for that profile. Its direct wire representation is u64 and its session representation is u128. Profile-specific quote estimates may use different rounding. Keep the meter profile with each value.

The session planner checks caller-provided signed-offer terms, turn count, block duration, expiry, independently estimated tariff, available balance and fee reserve. It does not verify signatures, endpoint identity, current registry, or open a channel. Use existing verified transport and custody for execution. Synthetic tests do not certify live behavior.

Integration gate: reconcile chain events against the independently pinned finalized RPC, reconcile grant attribution, obtain official fixed price/cutoff, verify real SDK multi-turn API and existing custody policy, then run integration/settlement tests. Faucet already has a protected async receipt lane; no replacement or new claims are introduced here.
