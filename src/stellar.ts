import {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import type { PaymentRecord } from "./types.js";

export const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";

export function horizonServer(url = HORIZON_TESTNET): Horizon.Server {
  return new Horizon.Server(url);
}

/** Fund a fresh testnet account via friendbot. Testnet only — no real funds. */
export async function fundWithFriendbot(publicKey: string): Promise<void> {
  const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`friendbot failed: HTTP ${res.status}`);
}

/** Pay `amount` XLM to `destination` with memo text = nonce. Returns tx hash. */
export async function payXlm(
  server: Horizon.Server,
  payer: Keypair,
  destination: string,
  amount: string,
  memoText: string,
): Promise<string> {
  const account = await server.loadAccount(payer.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.payment({ destination, asset: Asset.native(), amount }))
    .addMemo(Memo.text(memoText))
    .setTimeout(120)
    .build();
  tx.sign(payer);
  const result = await server.submitTransaction(tx);
  return result.hash;
}

/** Fetch and normalize a transaction + its payment operations from Horizon. */
export async function fetchPaymentRecord(
  server: Horizon.Server,
  txHash: string,
): Promise<PaymentRecord> {
  const tx = await server.transactions().transaction(txHash).call();
  const ops = await server.operations().forTransaction(txHash).limit(50).call();
  const payments = ops.records
    .filter((op: any) => op.type === "payment")
    .map((op: any) => ({
      to: op.to as string,
      amount: op.amount as string,
      asset: op.asset_type === "native" ? "XLM" : `${op.asset_code}:${op.asset_issuer}`,
    }));
  return {
    hash: tx.hash,
    successful: tx.successful,
    memoType: tx.memo_type ?? null,
    memo: tx.memo ?? null,
    createdAt: Date.parse(tx.created_at),
    payments,
  };
}
