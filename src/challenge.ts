import { randomBytes } from "node:crypto";
import type { Challenge } from "./types.js";

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** Memo text on Stellar is capped at 28 bytes; "pg_" + 16 hex chars = 19. */
export function newNonce(): string {
  return "pg_" + randomBytes(8).toString("hex");
}

export class ChallengeStore {
  private challenges = new Map<string, Challenge>();
  private usedNonces = new Set<string>();
  private usedTxHashes = new Set<string>();

  issue(resource: string, amount: string, payTo: string, now = Date.now()): Challenge {
    const challenge: Challenge = {
      nonce: newNonce(),
      resource,
      amount,
      payTo,
      asset: "XLM",
      network: "stellar-testnet",
      issuedAt: now,
      expiresAt: now + CHALLENGE_TTL_MS,
    };
    this.challenges.set(challenge.nonce, challenge);
    return challenge;
  }

  get(nonce: string): Challenge | undefined {
    return this.challenges.get(nonce);
  }

  isNonceUsed(nonce: string): boolean {
    return this.usedNonces.has(nonce);
  }

  isTxUsed(hash: string): boolean {
    return this.usedTxHashes.has(hash);
  }

  /** Mark a nonce + tx hash consumed. Call only after a VALIDATED verdict. */
  consume(nonce: string, txHash: string): void {
    this.usedNonces.add(nonce);
    this.usedTxHashes.add(txHash);
    this.challenges.delete(nonce);
  }
}
