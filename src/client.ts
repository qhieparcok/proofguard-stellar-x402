import { Keypair } from "@stellar/stellar-sdk";
import { fundWithFriendbot, horizonServer, payXlm } from "./stellar.js";

export interface AgentResult {
  status: number;
  body: any;
  txHash?: string;
  nonce?: string;
}

/**
 * AI-agent client: request resource -> HTTP 402 -> pay on Stellar testnet
 * with memo = nonce -> retry with X-PAYMENT proof -> verified resource + receipt.
 */
export async function agentFetch(baseUrl: string, payer: Keypair): Promise<AgentResult> {
  const first = await fetch(`${baseUrl}/resource/premium`);
  if (first.status !== 402) {
    return { status: first.status, body: await first.json().catch(() => null) };
  }
  const challengeBody: any = await first.json();
  const accept = challengeBody.accepts[0];
  const nonce: string = accept.extra.nonce;

  const txHash = await payXlm(
    horizonServer(),
    payer,
    accept.payTo,
    accept.maxAmountRequired,
    nonce,
  );

  const proof = Buffer.from(JSON.stringify({ txHash, nonce })).toString("base64");
  const second = await fetch(`${baseUrl}/resource/premium`, {
    headers: { "x-payment": proof },
  });
  return { status: second.status, body: await second.json(), txHash, nonce };
}

// Run directly: npm run agent  (generates a throwaway testnet payer, friendbot-funded)
if (import.meta.url === `file://${process.argv[1]}`) {
  const baseUrl = process.env.BASE_URL ?? "http://localhost:4021";
  const payer = process.env.AGENT_SECRET ? Keypair.fromSecret(process.env.AGENT_SECRET) : Keypair.random();
  if (!process.env.AGENT_SECRET) {
    console.log(`agent payer (throwaway testnet): ${payer.publicKey()}`);
    await fundWithFriendbot(payer.publicKey());
    console.log("funded via friendbot");
  }
  const result = await agentFetch(baseUrl, payer);
  console.log(JSON.stringify(result, null, 2));
  if (result.txHash) {
    console.log(`explorer: https://stellar.expert/explorer/testnet/tx/${result.txHash}`);
  }
}
