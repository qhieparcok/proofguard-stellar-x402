# Build notes — Stellar Hacks: Full Orbit

Built 2026-12-26 (WIB) for DoraHacks Stellar Hacks: Full Orbit.
Deadline 30 Dec 2026 03:00 WIB. Solo, GitHub qhieparcok.
Testnet only — no mainnet, no real funds, no secret keys recorded anywhere.

## Testnet evidence (real run, 2026-12-26 08:41 WIB)

- Tx hash: `444a8d3f5d1b105c60d14bc0563f62bf5d17bc4ee068cfa6e992adb529306ead`
- Explorer: https://stellar.expert/explorer/testnet/tx/444a8d3f5d1b105c60d14bc0563f62bf5d17bc4ee068cfa6e992adb529306ead
- Horizon: https://horizon-testnet.stellar.org/transactions/444a8d3f5d1b105c60d14bc0563f62bf5d17bc4ee068cfa6e992adb529306ead
- Verified independently via Horizon GET: successful=true, memo_type=text,
  memo=`pg_a95c774188761804`, created 2026-12-26T01:41:44Z.
- Payee: `GC6HDZ47ESPNDGXQPYF7JFMEFN3SLKXRL3X3XBNIN6W2JBCZTC33KVZR`
- Payer (agent): `GARP3KPPFQYEPYT2XZWEZY3L3S4TF7AF6S43SQXYZSPYLHUDD2GEPQH7`
- Flow: 402 challenge -> 0.1 XLM payment memo=nonce -> retry X-PAYMENT ->
  HTTP 200 + signed VALIDATED receipt (signature verified) -> replay HTTP 409.
- First demo attempt failed on a transient Horizon POST fetch error
  (friendbot funding had succeeded); second run completed end-to-end.

## Tests

`npm test` — 11/11 pass. `npm run typecheck` clean.
Negative coverage: wrong amount, wrong memo, wrong destination, stale
payment, failed tx, nonce/tx replay, tampered receipt, receipt-signing
refusal on failed checks, wrong-amount HTTP flow (402, resource withheld).

## Remaining before submission (not done here)

1. Create public GitHub repo (e.g. qhieparcok/proofguard-stellar-x402) and push.
2. Fill DoraHacks BUIDL form: repo link, testnet tx hash above, description.
3. Optional demo video (screen-record `npm run demo` + explorer page).
4. Join Stellar Hacks Telegram group (registration answered "No but I will soon").
