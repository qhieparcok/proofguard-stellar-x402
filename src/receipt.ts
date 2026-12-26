import { Keypair } from "@stellar/stellar-sdk";
import type { Challenge, CheckResult, Receipt } from "./types.js";

function canonicalBody(r: Omit<Receipt, "signature">): string {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(r).sort()) {
    sorted[key] = (r as Record<string, unknown>)[key];
  }
  return JSON.stringify(sorted);
}

/**
 * Issue a signed ProofGuard receipt. Only callable with a VALIDATED verdict's
 * checks — there is no code path that signs a receipt for a failed payment.
 */
export function issueReceipt(
  serverKeypair: Keypair,
  challenge: Challenge,
  txHash: string,
  checks: CheckResult[],
): Receipt {
  if (!checks.every((c) => c.passed)) {
    throw new Error("refusing to sign receipt: not all checks passed");
  }
  const body: Omit<Receipt, "signature"> = {
    proofguard: "stellar-x402",
    verdict: "VALIDATED",
    resource: challenge.resource,
    nonce: challenge.nonce,
    txHash,
    amount: challenge.amount,
    asset: "XLM",
    payTo: challenge.payTo,
    network: "stellar-testnet",
    checks,
    issuedAt: new Date().toISOString(),
    serverPublicKey: serverKeypair.publicKey(),
  };
  const signature = Buffer.from(serverKeypair.sign(new TextEncoder().encode(canonicalBody(body)))).toString("base64");
  return { ...body, signature };
}

export function verifyReceipt(receipt: Receipt): boolean {
  const { signature, ...body } = receipt;
  const kp = Keypair.fromPublicKey(receipt.serverPublicKey);
  return kp.verify(new TextEncoder().encode(canonicalBody(body)), Uint8Array.from(Buffer.from(signature, "base64")));
}
