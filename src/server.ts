import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { ChallengeStore } from "./challenge.js";
import { fetchPaymentRecord, horizonServer } from "./stellar.js";
import { verifyPayment } from "./verify.js";
import { issueReceipt } from "./receipt.js";
import type { PaymentRecord } from "./types.js";

export interface ServerConfig {
  /** Account that receives agent payments. */
  payTo: string;
  /** Price per request, XLM decimal string. */
  priceXlm: string;
  /** Signs ProofGuard receipts. Generated at runtime if not supplied. */
  serverKeypair?: Keypair;
  /** "stellar" = verify against Horizon testnet; "mock" = injected ledger (tests). */
  mode: "stellar" | "mock";
  horizonUrl?: string;
  mockLedger?: Map<string, PaymentRecord>;
}

const RESOURCE = "/resource/premium";

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body, null, 2));
}

export function createProofGuardServer(config: ServerConfig): Server {
  const store = new ChallengeStore();
  const serverKeypair = config.serverKeypair ?? Keypair.random();
  const horizon: Horizon.Server | null =
    config.mode === "stellar" ? horizonServer(config.horizonUrl) : null;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.pathname === "/health") {
      return json(res, 200, {
        ok: true,
        service: "proofguard-stellar-x402",
        network: "stellar-testnet",
        mode: config.mode,
        payTo: config.payTo,
        priceXlm: config.priceXlm,
        serverPublicKey: serverKeypair.publicKey(),
      });
    }

    if (url.pathname !== RESOURCE) {
      return json(res, 404, { error: "not found", resource: RESOURCE });
    }

    const paymentHeader = req.headers["x-payment"];
    if (!paymentHeader || typeof paymentHeader !== "string") {
      // x402-style challenge: HTTP 402 + machine-readable payment requirements.
      const challenge = store.issue(RESOURCE, config.priceXlm, config.payTo);
      return json(res, 402, {
        x402Version: 1,
        error: "payment required",
        accepts: [
          {
            scheme: "exact",
            network: "stellar-testnet",
            maxAmountRequired: challenge.amount,
            asset: "XLM",
            payTo: challenge.payTo,
            resource: RESOURCE,
            description: "ProofGuard-verified premium resource, pay per request",
            maxTimeoutSeconds: Math.round((challenge.expiresAt - challenge.issuedAt) / 1000),
            extra: {
              nonce: challenge.nonce,
              memo: challenge.nonce,
              memoType: "text",
              expiresAt: new Date(challenge.expiresAt).toISOString(),
              instructions:
                "Pay maxAmountRequired XLM to payTo on Stellar testnet with memo text = nonce, then retry with header X-PAYMENT: base64(JSON {txHash, nonce}).",
            },
          },
        ],
      });
    }

    let payload: { txHash?: string; nonce?: string };
    try {
      payload = JSON.parse(Buffer.from(paymentHeader, "base64").toString("utf8"));
    } catch {
      return json(res, 400, { error: "X-PAYMENT header is not base64 JSON" });
    }
    if (!payload.txHash || !payload.nonce) {
      return json(res, 400, { error: "X-PAYMENT must contain txHash and nonce" });
    }

    if (store.isNonceUsed(payload.nonce) || store.isTxUsed(payload.txHash)) {
      return json(res, 409, {
        verdict: "REJECTED",
        reasons: ["replay: nonce or transaction hash already consumed"],
      });
    }

    const challenge = store.get(payload.nonce);
    if (!challenge) {
      return json(res, 400, { verdict: "REJECTED", reasons: ["unknown or expired nonce"] });
    }

    let record: PaymentRecord;
    try {
      record =
        config.mode === "mock"
          ? (() => {
              const r = config.mockLedger?.get(payload.txHash!);
              if (!r) throw new Error("transaction not found in mock ledger");
              return r;
            })()
          : await fetchPaymentRecord(horizon!, payload.txHash);
    } catch (err) {
      return json(res, 400, {
        verdict: "REJECTED",
        reasons: [`payment lookup failed: ${(err as Error).message}`],
      });
    }

    const verdict = verifyPayment(challenge, record, {
      nonceUsed: store.isNonceUsed(payload.nonce),
      txUsed: store.isTxUsed(payload.txHash),
    });

    if (verdict.verdict !== "VALIDATED") {
      return json(res, 402, { verdict: "REJECTED", reasons: verdict.reasons, checks: verdict.checks });
    }

    store.consume(payload.nonce, payload.txHash);
    const receipt = issueReceipt(serverKeypair, challenge, payload.txHash, verdict.checks);
    return json(res, 200, {
      data: {
        message: "Premium resource unlocked. Payment verified by ProofGuard on Stellar testnet.",
        resource: RESOURCE,
        servedAt: new Date().toISOString(),
      },
      receipt,
    });
  }

  return createServer((req, res) => {
    handle(req, res).catch((err) => json(res, 500, { error: String(err) }));
  });
}

// Run directly: npm run server
if (import.meta.url === `file://${process.argv[1]}`) {
  const payTo = process.env.PAY_TO;
  if (!payTo) {
    console.error("Set PAY_TO to a Stellar testnet account (G...). See .env.example");
    process.exit(1);
  }
  const serverKeypair = process.env.SERVER_SECRET
    ? Keypair.fromSecret(process.env.SERVER_SECRET)
    : Keypair.random();
  const port = Number(process.env.PORT ?? 4021);
  createProofGuardServer({
    payTo,
    priceXlm: process.env.PRICE_XLM ?? "0.1000000",
    serverKeypair,
    mode: "stellar",
    horizonUrl: process.env.HORIZON_URL,
  }).listen(port, () => {
    console.log(`ProofGuard x402 server on http://localhost:${port}${RESOURCE}`);
    console.log(`payTo=${payTo} price=${process.env.PRICE_XLM ?? "0.1000000"} XLM (testnet)`);
    console.log(`receipt signer=${serverKeypair.publicKey()}`);
  });
}
