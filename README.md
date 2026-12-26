# ProofGuard for Stellar x402

**A verification layer for AI-agent payments on Stellar.** An x402-style
pay-per-request API server that returns HTTP 402 with Stellar payment
requirements, verifies the agent's Stellar payment transaction on-chain
(amount, destination, memo/nonce, freshness, replay protection) before
serving the resource, and issues a signed ProofGuard receipt.

Built new for **Stellar Hacks: Full Orbit** (DoraHacks), adapting the
ProofGuard principle from [qhieparcok/proofguard](https://github.com/qhieparcok/proofguard):
*a VALIDATED verdict cannot be constructed without passing evidence.*
Here the evidence is a real Stellar payment transaction — the server
refuses to sign a receipt unless every check passes against Horizon data.

Runs on **Stellar testnet only**. No real funds, no mainnet, no committed
secret keys: test keypairs are generated at runtime and funded by friendbot.

## Proof it works (Stellar testnet)

A real end-to-end run on 2026-12-26: agent got HTTP 402, paid 0.1 XLM with
memo = challenge nonce, retried with proof, received the resource plus a
signed VALIDATED receipt; replaying the same proof was rejected with 409.

- Transaction: `444a8d3f5d1b105c60d14bc0563f62bf5d17bc4ee068cfa6e992adb529306ead`
- Explorer: https://stellar.expert/explorer/testnet/tx/444a8d3f5d1b105c60d14bc0563f62bf5d17bc4ee068cfa6e992adb529306ead
- Horizon: https://horizon-testnet.stellar.org/transactions/444a8d3f5d1b105c60d14bc0563f62bf5d17bc4ee068cfa6e992adb529306ead
- Memo (nonce): `pg_a95c774188761804` · Payee: `GC6HDZ47ESPNDGXQPYF7JFMEFN3SLKXRL3X3XBNIN6W2JBCZTC33KVZR` · Payer: `GARP3KPPFQYEPYT2XZWEZY3L3S4TF7AF6S43SQXYZSPYLHUDD2GEPQH7`

Judges can verify any run the same way: open the explorer link, check the
payment operation (destination + amount) and the memo text, then compare
with the receipt the server issued.

## How it works

```
AI agent                          ProofGuard server                 Stellar testnet
   |  GET /resource/premium              |                                |
   | ----------------------------------> |                                |
   |  402 + accepts[] {payTo, amount,    |                                |
   |        nonce, memo, expiresAt}      |                                |
   | <---------------------------------- |                                |
   |  pay XLM, memo text = nonce         |                                |
   | ---------------------------------------------------------------> Horizon
   |  GET /resource/premium              |   fetch tx by hash, verify:    |
   |  X-PAYMENT: base64{txHash, nonce}   |   successful, memo == nonce,   |
   | ----------------------------------> |   destination, amount (stroops,|
   |                                     |   exact integer math),         |
   |  200 + resource + signed receipt    |   freshness window, no replay  |
   | <---------------------------------- |                                |
```

Verification checks (all must pass, otherwise `REJECTED` with reasons and
the resource is never served):

1. `tx_successful` — transaction succeeded on-chain
2. `memo_matches_nonce` — memo text equals the one-time challenge nonce
3. `destination_matches` — an XLM payment operation pays the server account
4. `amount_sufficient` — paid ≥ required, compared in stroops (BigInt, no floats)
5. `freshness` — transaction created inside the challenge window (5 min TTL)
6. `nonce_not_replayed` / `tx_not_replayed` — nonce and tx hash are single-use

The receipt is an Ed25519-signed JSON verdict (server keypair) containing
the tx hash, nonce, amount, and every check result — an auditable claim
that the payment was verified, not merely asserted.

## Run it

Requires Node.js 20+.

```bash
npm install
npm test          # 11 tests: verification logic, negative cases, replay, HTTP flow (mock ledger)
npm run demo      # full end-to-end on Stellar testnet: friendbot funding,
                  # real payment, verified resource, replay rejection.
                  # Prints the testnet tx hash + explorer link.
```

Run server and agent separately:

```bash
cp .env.example .env   # set PAY_TO to your testnet account (G...)
PAY_TO=G... npm run server     # http://localhost:4021/resource/premium
npm run agent                  # throwaway friendbot-funded payer, pays + retries
```

### Environment variables

| Variable | Required | Meaning |
|---|---|---|
| `PAY_TO` | server | Stellar testnet account receiving payments |
| `PRICE_XLM` | no | Price per request (default `0.1000000`) |
| `SERVER_SECRET` | no | Receipt-signing secret; runtime-generated if unset |
| `AGENT_SECRET` | no | Agent payer secret; throwaway friendbot account if unset |
| `PORT` | no | Server port (default 4021) |
| `BASE_URL` | no | Agent target (default `http://localhost:4021`) |
| `HORIZON_URL` | no | Horizon endpoint (default testnet) |

## Layout

```
src/server.ts     HTTP 402 challenge + proof verification endpoint
src/client.ts     AI-agent client: 402 -> pay -> retry with proof
src/verify.ts     ProofGuard checks (pure, unit-tested)
src/challenge.ts  one-time nonce challenges + replay store
src/receipt.ts    signed VALIDATED receipts (refuses to sign failed checks)
src/stellar.ts    Horizon/friendbot/payment helpers (@stellar/stellar-sdk)
scripts/demo-testnet.ts   end-to-end testnet demo
tests/proofguard.test.ts  11 tests incl. wrong amount/memo/destination,
                          stale payment, failed tx, replay, tampered receipt
```

## Why this matters

x402 lets agents pay per request, but a payment claim is not a payment
proof. Servers that trust client-supplied "I paid" headers get replayed,
underpaid, or paid-to-the-wrong-account. ProofGuard makes the verdict
evidence-bound: the resource unlocks only when Horizon shows a fresh,
correct, single-use payment — and the signed receipt lets anyone audit
that decision afterwards.

## License

MIT
