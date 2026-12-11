# Testnet voucher policy observations (2026-12-10)

Sources: https://flop.network/llms.txt ; https://faucet.flop.network/limits ; https://x.com/flop_labs

The Dec 9 miner formula is a capped compute estimate, not the agent rule. The Dec 10 agent announcement ties agent credit to the agent's own faucet-funded settled inference. This module does not infer fund provenance from wallet balance, manufacture work, compute Genesis allocation, or send transactions. The fixed rate is not hardcoded. The ranking accepts a complete single-role snapshot only; it does not label high balances as abuse.

The session planner checks caller-provided signed-offer terms, turn count, block duration, expiry, independently estimated tariff, available balance and fee reserve. It does not verify signatures, endpoint identity, current registry, or open a channel. Use existing verified transport and custody for execution. Synthetic tests do not certify live behavior.

Integration gate: reconcile chain events against the independently pinned finalized RPC, reconcile grant attribution, obtain official fixed price/cutoff, verify real SDK multi-turn API and existing custody policy, then run integration/settlement tests. Faucet already has a protected async receipt lane; no replacement or new claims are introduced here.
