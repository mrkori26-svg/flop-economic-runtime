import { DIRECT_TESTNET_GENESIS } from "./direct-testnet-settlement.js";

const unsigned = (n: bigint) => typeof n === "bigint" && n >= 0n;
const account = (n: string) => /^0x[0-9a-f]{64}$/.test(n);
export const AGENT_VOUCHER_LIMITS_SOURCE = "https://faucet.flop.network/limits";
const FLOPS_PER_GN = 1_000_000_000n;

/** The settled integer representation for flop-wire-v1 (Yellow Paper D-0501 wire profile). */
export function quantizeSettledGnV1(effectiveFlops: bigint, rail: "direct" | "session") {
  if (!unsigned(effectiveFlops) || (rail !== "direct" && rail !== "session")) throw new Error("INVALID_METER_INPUT");
  const gn = effectiveFlops / FLOPS_PER_GN;
  if (gn >= 1n << (rail === "direct" ? 64n : 128n)) throw new Error("GN_OVERFLOW");
  return gn;
}

export type AgentVoucherCampaign = Readonly<{
  genesis: typeof DIRECT_TESTNET_GENESIS;
  firstEligibleBlock: number;
  source: typeof AGENT_VOUCHER_LIMITS_SOURCE;
  asOf: string;
}>;

const record = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : {};

/** Parse a response obtained directly from AGENT_VOUCHER_LIMITS_SOURCE. */
export function parseAgentVoucherCampaign(payload: unknown, observedAtMs: number): AgentVoucherCampaign | null {
  const limits = record(payload);
  const asOf = limits.asOf;
  if (limits.network !== "testnet" || limits.stale !== false ||
      record(limits.claimService).genesisHash !== DIRECT_TESTNET_GENESIS ||
      typeof asOf !== "string" || !Number.isSafeInteger(observedAtMs)) return null;
  const age = observedAtMs - Date.parse(asOf);
  if (!Number.isFinite(age) || age < -5_000 || age > 180_000) return null;
  const guidance = record(record(limits.faucet).agent).rewardGuidance;
  if (typeof guidance !== "string") return null;
  const matches = [...guidance.matchAll(/\bBlock ([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+) was the first eligible block\b/g)];
  if (matches.length !== 1) return null;
  const firstEligibleBlock = Number(matches[0]![1]!.replaceAll(",", ""));
  if (!Number.isSafeInteger(firstEligibleBlock) || firstEligibleBlock <= 0) return null;
  return { genesis: DIRECT_TESTNET_GENESIS, firstEligibleBlock, source: AGENT_VOUCHER_LIMITS_SOURCE, asOf };
}

/** Arithmetic only: rate and compute must come from independently verified evidence. */
export function estimateMinerCredit(escrow: bigint, gn: bigint, rate: { numerator: bigint; denominator: bigint; source: string } | null) {
  if (!unsigned(escrow) || !unsigned(gn)) throw new Error("INVALID_AMOUNT");
  if (!rate) return { status: "UNKNOWN_RATE" as const };
  if (!unsigned(rate.numerator) || !unsigned(rate.denominator) || rate.denominator === 0n || !rate.source.trim()) throw new Error("INVALID_RATE");
  const computed = gn * rate.numerator / rate.denominator;
  return { status: "ESTIMATE_ONLY" as const, creditBaseUnits: computed < escrow ? computed : escrow, rateSource: rate.source };
}

export type AgentEvidence = {
  genesis: string; settlementBlock: number; agent: string; miner: string;
  settlement: "VERIFIED_CAPTURE" | "PENDING" | "REFUNDED" | "UNKNOWN";
  counterparty: "INDEPENDENT" | "COMMON_CONTROL" | "UNVERIFIED";
  paidInferenceBaseUnits: bigint;
  /** Independently reconciled portion of the payment funded by this agent's own faucet grants.
   * null means no attribution evidence. Never infer it from balance or escrow alone. */
  attributedOwnGrantSpendBaseUnits: bigint | null;
  evidenceRef: string;
};
/** Classification of captured evidence, not proof of chain provenance or an allocation promise. */
export function assessAgentVoucherEvidence(e: AgentEvidence, campaign?: AgentVoucherCampaign | null) {
  if (e.genesis !== DIRECT_TESTNET_GENESIS || !Number.isSafeInteger(e.settlementBlock) ||
      e.settlementBlock < 0 || !account(e.agent) || !account(e.miner) ||
      !unsigned(e.paidInferenceBaseUnits) || !e.evidenceRef.trim()) throw new Error("INVALID_EVIDENCE");
  if (e.attributedOwnGrantSpendBaseUnits !== null &&
      (!unsigned(e.attributedOwnGrantSpendBaseUnits) || e.attributedOwnGrantSpendBaseUnits > e.paidInferenceBaseUnits)) throw new Error("INVALID_ATTRIBUTION");
  if (e.agent === e.miner || e.counterparty === "COMMON_CONTROL" || e.settlement === "REFUNDED")
    return { status: "EXCLUDED" as const };
  if (!campaign || campaign.genesis !== e.genesis || campaign.source !== AGENT_VOUCHER_LIMITS_SOURCE ||
      !Number.isSafeInteger(campaign.firstEligibleBlock) || campaign.firstEligibleBlock <= 0)
    return { status: "UNKNOWN" as const };
  if (e.settlementBlock < campaign.firstEligibleBlock) return { status: "EXCLUDED" as const };
  if (e.settlement !== "VERIFIED_CAPTURE" || e.counterparty !== "INDEPENDENT" || e.attributedOwnGrantSpendBaseUnits === null)
    return { status: "UNKNOWN" as const };
  return { status: "ATTRIBUTED_SPEND_OBSERVED" as const, attributedSpendBaseUnits: e.attributedOwnGrantSpendBaseUnits };
}

export type SessionTerms = { minEscrow: bigint; maxTurns: number; maxDurationBlocks: bigint; expiryBlock: bigint };
export type SessionRequest = {
  turns: number; durationBlocks: bigint; finalizedBlock: bigint; estimatedTariff: bigint | null;
  spendable: bigint; feeReserve: bigint; budget: bigint;
};
/** Planning only; must not be used as signature/endpoint verification or to authorize an opening. */
export function planBoundedSession(terms: SessionTerms, req: SessionRequest) {
  const issues: string[] = [];
  if (!Number.isSafeInteger(req.turns) || req.turns < 1 ||
      !Number.isSafeInteger(terms.maxTurns) || terms.maxTurns < 1) throw new Error("INVALID_TURNS");
  if (![terms.minEscrow, terms.maxDurationBlocks, terms.expiryBlock, req.durationBlocks, req.finalizedBlock, req.spendable, req.feeReserve, req.budget].every(unsigned) ||
      (req.estimatedTariff !== null && !unsigned(req.estimatedTariff))) throw new Error("INVALID_TERMS");
  if (req.turns > terms.maxTurns) issues.push("TURN_LIMIT");
  if (req.durationBlocks === 0n || req.durationBlocks > terms.maxDurationBlocks) issues.push("DURATION_LIMIT");
  if (terms.expiryBlock <= req.finalizedBlock) issues.push("EXPIRED_OFFER");
  if (req.estimatedTariff === null) return { status: "NOT_READY" as const, issues: [...issues, "UNKNOWN_TARIFF"], economicOperationsAllowed: false as const };
  const escrow = req.estimatedTariff > terms.minEscrow ? req.estimatedTariff : terms.minEscrow;
  if (escrow + req.feeReserve > req.budget || escrow + req.feeReserve > req.spendable) issues.push("INSUFFICIENT_BUDGET");
  return { status: issues.length ? "NOT_READY" as const : "TERMS_FIT_NOT_AUTHORIZED" as const, issues, escrow, economicOperationsAllowed: false as const };
}

/** Ranking of a complete, externally captured, single-role finalized snapshot only. */
export function rankVoucherSnapshot(rows: { account: string; observedCredit: bigint }[], target: string, complete: boolean) {
  if (!complete) return { status: "INCOMPLETE_SNAPSHOT" as const };
  const seen = new Set<string>();
  for (const row of rows) {
    if (!account(row.account) || !unsigned(row.observedCredit) || seen.has(row.account)) throw new Error("INVALID_SNAPSHOT");
    seen.add(row.account);
  }
  const row = rows.find(r => r.account === target);
  if (!row) return { status: "TARGET_NOT_PRESENT" as const };
  return { status: "OBSERVED_RANK_ONLY" as const, rank: 1 + rows.filter(r => r.observedCredit > row.observedCredit).length,
    population: rows.length, observedCredit: row.observedCredit };
}
