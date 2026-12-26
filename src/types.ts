export interface Challenge {
  nonce: string;
  resource: string;
  /** Exact amount required, in XLM decimal string, e.g. "0.1000000". */
  amount: string;
  /** Stellar account (G...) that must receive the payment. */
  payTo: string;
  asset: "XLM";
  network: "stellar-testnet";
  issuedAt: number; // epoch ms
  expiresAt: number; // epoch ms
}

/** Normalized view of a Stellar payment transaction, from Horizon or a mock ledger. */
export interface PaymentRecord {
  hash: string;
  successful: boolean;
  memoType: string | null;
  memo: string | null;
  createdAt: number; // epoch ms
  payments: Array<{ to: string; amount: string; asset: string }>;
}

export interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export interface Verdict {
  verdict: "VALIDATED" | "REJECTED";
  checks: CheckResult[];
  reasons: string[];
}

export interface Receipt {
  proofguard: "stellar-x402";
  verdict: "VALIDATED";
  resource: string;
  nonce: string;
  txHash: string;
  amount: string;
  asset: "XLM";
  payTo: string;
  network: "stellar-testnet";
  checks: CheckResult[];
  issuedAt: string;
  serverPublicKey: string;
  signature: string; // base64 Ed25519 signature over canonical receipt body
}
