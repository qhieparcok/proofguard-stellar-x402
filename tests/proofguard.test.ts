import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { ChallengeStore } from "../src/challenge.js";
import { verifyPayment, toStroops } from "../src/verify.js";
import { issueReceipt, verifyReceipt } from "../src/receipt.js";
import { createProofGuardServer } from "../src/server.js";
import type { PaymentRecord } from "../src/types.js";

const PAY_TO = Keypair.random().publicKey();
const PRICE = "0.1000000";

function goodRecord(challengeNonce: string, overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    hash: "a".repeat(64),
    successful: true,
    memoType: "text",
    memo: challengeNonce,
    createdAt: Date.now(),
    payments: [{ to: PAY_TO, amount: PRICE, asset: "XLM" }],
    ...overrides,
  };
}

test("toStroops exact integer math", () => {
  assert.equal(toStroops("0.1000000"), 1_000_000n);
  assert.equal(toStroops("1"), 10_000_000n);
  assert.equal(toStroops("0.0000001"), 1n);
  assert.throws(() => toStroops("0.00000001"));
});

test("valid payment is VALIDATED with all checks passing", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  const v = verifyPayment(c, goodRecord(c.nonce), { nonceUsed: false, txUsed: false });
  assert.equal(v.verdict, "VALIDATED");
  assert.ok(v.checks.every((x) => x.passed));
});

test("wrong amount is REJECTED", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  const rec = goodRecord(c.nonce, { payments: [{ to: PAY_TO, amount: "0.0500000", asset: "XLM" }] });
  const v = verifyPayment(c, rec, { nonceUsed: false, txUsed: false });
  assert.equal(v.verdict, "REJECTED");
  assert.ok(v.reasons.some((r) => r.startsWith("amount_sufficient")));
});

test("wrong memo / nonce is REJECTED", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  const v = verifyPayment(c, goodRecord("pg_deadbeefdeadbeef"), { nonceUsed: false, txUsed: false });
  assert.equal(v.verdict, "REJECTED");
  assert.ok(v.reasons.some((r) => r.startsWith("memo_matches_nonce")));
});

test("wrong destination is REJECTED", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  const other = Keypair.random().publicKey();
  const rec = goodRecord(c.nonce, { payments: [{ to: other, amount: PRICE, asset: "XLM" }] });
  const v = verifyPayment(c, rec, { nonceUsed: false, txUsed: false });
  assert.equal(v.verdict, "REJECTED");
  assert.ok(v.reasons.some((r) => r.startsWith("destination_matches")));
});

test("stale payment (before challenge) is REJECTED", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  const rec = goodRecord(c.nonce, { createdAt: c.issuedAt - 10 * 60 * 1000 });
  const v = verifyPayment(c, rec, { nonceUsed: false, txUsed: false });
  assert.equal(v.verdict, "REJECTED");
  assert.ok(v.reasons.some((r) => r.startsWith("freshness")));
});

test("failed transaction is REJECTED", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  const v = verifyPayment(c, goodRecord(c.nonce, { successful: false }), { nonceUsed: false, txUsed: false });
  assert.equal(v.verdict, "REJECTED");
});

test("replay of nonce or tx hash is REJECTED", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  assert.equal(verifyPayment(c, goodRecord(c.nonce), { nonceUsed: true, txUsed: false }).verdict, "REJECTED");
  assert.equal(verifyPayment(c, goodRecord(c.nonce), { nonceUsed: false, txUsed: true }).verdict, "REJECTED");
});

test("receipt signs only on all-pass checks and verifies; tampering fails", () => {
  const store = new ChallengeStore();
  const c = store.issue("/resource/premium", PRICE, PAY_TO);
  const v = verifyPayment(c, goodRecord(c.nonce), { nonceUsed: false, txUsed: false });
  const kp = Keypair.random();
  const receipt = issueReceipt(kp, c, "a".repeat(64), v.checks);
  assert.equal(receipt.verdict, "VALIDATED");
  assert.ok(verifyReceipt(receipt));
  assert.ok(!verifyReceipt({ ...receipt, amount: "999.0000000" }));
  assert.throws(() =>
    issueReceipt(kp, c, "b".repeat(64), [{ name: "x", passed: false, detail: "no" }]),
  );
});

test("server: 402 challenge -> paid retry 200 + receipt -> replay 409", async () => {
  const ledger = new Map<string, PaymentRecord>();
  const server = createProofGuardServer({ payTo: PAY_TO, priceXlm: PRICE, mode: "mock", mockLedger: ledger });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const first = await fetch(`${base}/resource/premium`);
    assert.equal(first.status, 402);
    const challenge: any = await first.json();
    const nonce = challenge.accepts[0].extra.nonce;
    assert.equal(challenge.accepts[0].payTo, PAY_TO);
    assert.equal(challenge.accepts[0].maxAmountRequired, PRICE);

    const txHash = "c".repeat(64);
    ledger.set(txHash, goodRecord(nonce, { hash: txHash }));
    const proof = Buffer.from(JSON.stringify({ txHash, nonce })).toString("base64");

    const second = await fetch(`${base}/resource/premium`, { headers: { "x-payment": proof } });
    assert.equal(second.status, 200);
    const body: any = await second.json();
    assert.equal(body.receipt.verdict, "VALIDATED");
    assert.ok(verifyReceipt(body.receipt));

    const replay = await fetch(`${base}/resource/premium`, { headers: { "x-payment": proof } });
    assert.equal(replay.status, 409);
  } finally {
    server.close();
  }
});

test("server: wrong-amount payment gets 402 REJECTED, resource not served", async () => {
  const ledger = new Map<string, PaymentRecord>();
  const server = createProofGuardServer({ payTo: PAY_TO, priceXlm: PRICE, mode: "mock", mockLedger: ledger });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const first: any = await (await fetch(`${base}/resource/premium`)).json();
    const nonce = first.accepts[0].extra.nonce;
    const txHash = "d".repeat(64);
    ledger.set(txHash, goodRecord(nonce, {
      hash: txHash,
      payments: [{ to: PAY_TO, amount: "0.0100000", asset: "XLM" }],
    }));
    const proof = Buffer.from(JSON.stringify({ txHash, nonce })).toString("base64");
    const res = await fetch(`${base}/resource/premium`, { headers: { "x-payment": proof } });
    assert.equal(res.status, 402);
    const body: any = await res.json();
    assert.equal(body.verdict, "REJECTED");
    assert.equal(body.data, undefined);
  } finally {
    server.close();
  }
});
