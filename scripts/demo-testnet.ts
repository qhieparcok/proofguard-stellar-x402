/**
 * End-to-end demo against Stellar TESTNET (no real funds):
 * 1. Generate throwaway server (payee) + agent (payer) keypairs at runtime.
 * 2. Fund both via friendbot.
 * 3. Start the ProofGuard x402 server in-process.
 * 4. Agent requests the resource, gets HTTP 402, pays XLM with memo = nonce,
 *    retries with X-PAYMENT proof, receives resource + signed receipt.
 * 5. Agent replays the same proof -> must be rejected (409).
 * Prints the testnet transaction hash for judges. Secret keys are never printed
 * or written anywhere.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { createProofGuardServer } from "../src/server.js";
import { agentFetch } from "../src/client.js";
import { fundWithFriendbot } from "../src/stellar.js";
import { verifyReceipt } from "../src/receipt.js";

const payee = Keypair.random();
const agent = Keypair.random();
console.log(`payee (server account): ${payee.publicKey()}`);
console.log(`agent (payer account):  ${agent.publicKey()}`);

await fundWithFriendbot(payee.publicKey());
await fundWithFriendbot(agent.publicKey());
console.log("both accounts funded via friendbot (testnet)");

const server = createProofGuardServer({
  payTo: payee.publicKey(),
  priceXlm: process.env.PRICE_XLM ?? "0.1000000",
  mode: "stellar",
});
await new Promise<void>((r) => server.listen(0, r));
const port = (server.address() as any).port;
const base = `http://127.0.0.1:${port}`;
console.log(`server: ${base}/resource/premium`);

try {
  const result = await agentFetch(base, agent);
  console.log(`\nagent result: HTTP ${result.status}`);
  console.log(JSON.stringify(result.body, null, 2));
  if (result.txHash) {
    console.log(`\nTESTNET TX HASH: ${result.txHash}`);
    console.log(`explorer: https://stellar.expert/explorer/testnet/tx/${result.txHash}`);
    console.log(`horizon:  https://horizon-testnet.stellar.org/transactions/${result.txHash}`);
  }
  if (result.body?.receipt) {
    console.log(`receipt signature valid: ${verifyReceipt(result.body.receipt)}`);
  }

  // Replay attack: same proof again must not unlock the resource twice.
  const proof = Buffer.from(
    JSON.stringify({ txHash: result.txHash, nonce: result.nonce }),
  ).toString("base64");
  const replay = await fetch(`${base}/resource/premium`, { headers: { "x-payment": proof } });
  console.log(`replay attempt: HTTP ${replay.status} (expected 409)`);
  console.log(JSON.stringify(await replay.json(), null, 2));

  if (result.status !== 200 || replay.status !== 409) process.exitCode = 1;
} finally {
  server.close();
}
