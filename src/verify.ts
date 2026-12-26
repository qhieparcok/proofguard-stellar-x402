import type { Challenge, CheckResult, PaymentRecord, Verdict } from "./types.js";

/** Parse an XLM decimal string into stroops (1 XLM = 10^7 stroops), exact integer math. */
export function toStroops(amount: string): bigint {
  const [whole, frac = ""] = amount.split(".");
  if (!/^\d+$/.test(whole) || !/^\d{0,7}$/.test(frac)) {
    throw new Error(`invalid XLM amount: ${amount}`);
  }
  return BigInt(whole) * 10_000_000n + BigInt(frac.padEnd(7, "0") || "0");
}

const CLOCK_SKEW_MS = 120_000;

/**
 * ProofGuard core rule, carried over from the original ProofGuard:
 * a VALIDATED verdict cannot be constructed unless every check passes
 * against real evidence (here: an on-chain Stellar payment record).
 */
export function verifyPayment(
  challenge: Challenge,
  record: PaymentRecord,
  opts: { nonceUsed: boolean; txUsed: boolean; now?: number },
): Verdict {
  const now = opts.now ?? Date.now();
  const checks: CheckResult[] = [];
  const add = (name: string, passed: boolean, detail: string) =>
    checks.push({ name, passed, detail });

  add("tx_successful", record.successful, record.successful ? "transaction succeeded on-chain" : "transaction failed on-chain");

  add(
    "memo_matches_nonce",
    record.memoType === "text" && record.memo === challenge.nonce,
    `memo=${JSON.stringify(record.memo)} expected=${JSON.stringify(challenge.nonce)}`,
  );

  const matching = record.payments.filter((p) => p.to === challenge.payTo && p.asset === "XLM");
  add(
    "destination_matches",
    matching.length > 0,
    matching.length > 0 ? `payment to ${challenge.payTo}` : `no XLM payment to ${challenge.payTo}`,
  );

  const paid = matching.reduce((sum, p) => sum + toStroops(p.amount), 0n);
  const required = toStroops(challenge.amount);
  add(
    "amount_sufficient",
    paid >= required,
    `paid=${paid} stroops required=${required} stroops`,
  );

  const fresh =
    record.createdAt >= challenge.issuedAt - CLOCK_SKEW_MS &&
    record.createdAt <= challenge.expiresAt + CLOCK_SKEW_MS &&
    now <= challenge.expiresAt + CLOCK_SKEW_MS;
  add(
    "freshness",
    fresh,
    `tx_created=${new Date(record.createdAt).toISOString()} challenge_window=${new Date(challenge.issuedAt).toISOString()}..${new Date(challenge.expiresAt).toISOString()}`,
  );

  add("nonce_not_replayed", !opts.nonceUsed, opts.nonceUsed ? "nonce already consumed" : "nonce unused");
  add("tx_not_replayed", !opts.txUsed, opts.txUsed ? "transaction hash already consumed" : "transaction hash unused");

  const reasons = checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`);
  return {
    verdict: reasons.length === 0 ? "VALIDATED" : "REJECTED",
    checks,
    reasons,
  };
}
