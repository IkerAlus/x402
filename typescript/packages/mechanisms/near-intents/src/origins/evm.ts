import { findDefaultAsset } from "@x402/evm";
import {
  erc20Abi,
  isAddress,
  isHash,
  parseEventLogs,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  WaitForTransactionReceiptTimeoutError,
} from "viem";
import type { Log } from "viem";
import type {
  DepositOrder,
  DepositReading,
  DepositTarget,
  OriginAdapter,
  TransferReading,
  TransferTarget,
} from "./index";

type Hex = `0x${string}`;

/**
 * When an included transaction counts as final. `confirmations` counts blocks from the
 * including block, so 1 means included; a block tag makes it final once its block is at or
 * below that tag.
 */
export type EvmFinality = { confirmations: number } | { blockTag: "safe" | "finalized" };

/** The viem `PublicClient` methods the adapter uses. */
export interface EvmPublicClient {
  /** Configured chain, when the client carries one; checked against the bound network. */
  chain?: { id: number };
  getTransactionReceipt(args: {
    hash: Hex;
  }): Promise<{ status: string; logs: Log[]; blockNumber: bigint }>;
  getTransaction(args: { hash: Hex }): Promise<unknown>;
  getBlockNumber(): Promise<bigint>;
  getBlock(args: { blockTag: "safe" | "finalized" }): Promise<{ number: bigint | null }>;
  waitForTransactionReceipt(args: {
    hash: Hex;
    timeout?: number;
    onReplaced?: (replacement: { transaction: { hash: Hex } }) => void;
  }): Promise<unknown>;
}

/** The viem `WalletClient` method the adapter uses; the client must carry its account and chain. */
export interface EvmWalletClient {
  /** Configured chain, when the client carries one; checked against the bound network. */
  chain?: { id: number };
  writeContract(args: {
    address: Hex;
    abi: readonly unknown[];
    functionName: string;
    args: readonly unknown[];
  }): Promise<Hex>;
}

export interface EvmOriginConfig {
  /**
   * CAIP-2 network the clients are connected to, e.g. `eip155:8453`. The adapter then refuses
   * targets on any other network. Omit only for a single-chain deployment keyed by namespace.
   */
  network?: string;
  /** Enables `readTransfer` and `readDeposit`, and the confirmation wait of `sendDeposit`. */
  publicClient?: EvmPublicClient;
  /** Enables `sendDeposit`, together with `publicClient`. */
  walletClient?: EvmWalletClient;
  /** Bound on the confirmation wait after sending. Defaults to viem's 180 000. */
  confirmationTimeoutMs?: number;
  /** Finality policy of `readTransfer`. Defaults to one confirmation. */
  finality?: EvmFinality;
}

/**
 * Origin adapter for `eip155` networks: ERC-20 deposits, read through `Transfer` logs.
 *
 * @param config - viem clients, the network they serve and the confirmation bound
 * @returns The adapter, with reading and sending only where the clients allow
 */
export function createEvmOrigin(config: EvmOriginConfig = {}): OriginAdapter {
  const { network, publicClient, walletClient, confirmationTimeoutMs } = config;
  const finality = config.finality ?? { confirmations: 1 };
  const validFinality =
    "blockTag" in finality
      ? finality.blockTag === "safe" || finality.blockTag === "finalized"
      : Number.isInteger(finality.confirmations) && finality.confirmations >= 1;
  if (!validFinality) {
    throw new Error(
      'near-intents: finality must be { confirmations: <positive integer> } or { blockTag: "safe" | "finalized" }',
    );
  }
  if (network !== undefined) {
    const chainId = evmChainId(network);
    for (const [label, client] of [
      ["publicClient", publicClient],
      ["walletClient", walletClient],
    ] as const) {
      if (client?.chain !== undefined && client.chain.id !== chainId) {
        throw new Error(
          `near-intents: ${label} is connected to chain ${client.chain.id}, not to ${network}`,
        );
      }
    }
  }
  const assertNetwork = (requested: string): void => {
    if (network !== undefined && requested !== network) {
      throw new Error(`near-intents: origin adapter for ${network} cannot serve ${requested}`);
    }
  };
  const adapter: OriginAdapter = {
    ...(network !== undefined && { network }),
    isAddress: address => isAddress(address),
    isTxHash: hash => isHash(hash) && !/^0x0+$/.test(hash),
    canonicalAddress: address => address.toLowerCase(),
    canonicalTransactionId: transactionId => transactionId.toLowerCase(),
    findDefaultAsset,
  };
  if (publicClient) {
    adapter.readDeposit = async (target, txHash) => {
      assertNetwork(target.network);
      return readDeposit(publicClient, target, txHash);
    };
    adapter.readTransfer = async (target, transactionId) => {
      assertNetwork(target.network);
      return readTransfer(publicClient, finality, target, transactionId);
    };
  }
  if (publicClient && walletClient) {
    adapter.sendDeposit = async (order, onBroadcast) => {
      assertNetwork(order.network);
      return sendDeposit(publicClient, walletClient, confirmationTimeoutMs, order, onBroadcast);
    };
  }
  return adapter;
}

/**
 * Chain id of an `eip155` CAIP-2 network.
 *
 * @param network - CAIP-2 network
 * @returns The chain id
 */
function evmChainId(network: string): number {
  const match = /^eip155:(\d+)$/.exec(network);
  if (!match) {
    throw new Error(`near-intents: "${network}" is not an eip155 network`);
  }
  return Number(match[1]);
}

/**
 * Reads the receipt of `txHash` and looks for an ERC-20 `Transfer` of the target's asset to
 * its deposit address.
 *
 * @param client - Public client
 * @param target - Instrument and asset
 * @param txHash - Transaction to read
 * @returns The reading
 */
async function readDeposit(
  client: EvmPublicClient,
  target: DepositTarget,
  txHash: string,
): Promise<DepositReading> {
  const hash = txHash as Hex;
  let receipt: { status: string; logs: Log[] };
  try {
    receipt = await client.getTransactionReceipt({ hash });
  } catch (error) {
    if (!(error instanceof TransactionReceiptNotFoundError)) {
      throw error;
    }
    try {
      await client.getTransaction({ hash });
      return { state: "pending" };
    } catch (inner) {
      if (inner instanceof TransactionNotFoundError) {
        return { state: "unknown" };
      }
      throw inner;
    }
  }
  if (receipt.status !== "success") {
    return { state: "confirmed-no-match" };
  }
  const asset = target.asset.toLowerCase();
  const depositAddress = target.depositAddress.toLowerCase();
  const transfer = parseEventLogs({
    abi: erc20Abi,
    eventName: "Transfer",
    logs: receipt.logs,
  }).find(
    log => log.address.toLowerCase() === asset && log.args.to.toLowerCase() === depositAddress,
  );
  return transfer
    ? { state: "confirmed", payer: transfer.args.from }
    : { state: "confirmed-no-match" };
}

/**
 * Reads the receipt of a transaction as the EVM `transaction-proof` binding identifies a
 * transfer: status 1 and an ERC-20 `Transfer` log emitted by the asset, to the deposit address,
 * of at least the amount. The log's `from` is the payer.
 *
 * @param client - Public client
 * @param finality - Finality policy
 * @param target - Instrument, asset and amount
 * @param transactionId - Transaction to read
 * @returns The reading
 */
async function readTransfer(
  client: EvmPublicClient,
  finality: EvmFinality,
  target: TransferTarget,
  transactionId: string,
): Promise<TransferReading> {
  if (!/^\d+$/.test(target.amount)) {
    throw new TypeError("near-intents: transfer amount must be a base-unit integer string");
  }
  if (target.depositMemo !== undefined) {
    return { state: "no_transfer" };
  }
  let receipt: { status: string; logs: Log[]; blockNumber: bigint };
  try {
    receipt = await client.getTransactionReceipt({ hash: transactionId as Hex });
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) {
      return { state: "not_found" };
    }
    throw error;
  }
  if (receipt.status !== "success") {
    return { state: "failed" };
  }
  const asset = target.asset.toLowerCase();
  const payTo = target.payTo.toLowerCase();
  const transfers = parseEventLogs({
    abi: erc20Abi,
    eventName: "Transfer",
    logs: receipt.logs,
  }).filter(log => log.address.toLowerCase() === asset && log.args.to.toLowerCase() === payTo);
  if (transfers.length === 0) {
    return { state: "no_transfer" };
  }
  const amount = BigInt(target.amount);
  const paying = transfers.find(log => log.args.value >= amount);
  if (!paying) {
    return { state: "insufficient" };
  }
  const final = await isFinal(client, finality, receipt.blockNumber);
  return { state: final ? "final" : "included", payer: paying.args.from };
}

/**
 * Applies the finality policy to an including block.
 *
 * @param client - Public client
 * @param finality - Finality policy
 * @param blockNumber - Block that includes the transaction
 * @returns Whether the block is final
 */
async function isFinal(
  client: EvmPublicClient,
  finality: EvmFinality,
  blockNumber: bigint,
): Promise<boolean> {
  if ("blockTag" in finality) {
    const tagged = await client.getBlock({ blockTag: finality.blockTag });
    return tagged.number !== null && blockNumber <= tagged.number;
  }
  if (finality.confirmations === 1) {
    return true;
  }
  const head = await client.getBlockNumber();
  return head - blockNumber + 1n >= BigInt(finality.confirmations);
}

/**
 * Sends an ERC-20 `transfer` and waits for it to confirm, following wallet replacements.
 *
 * @param publicClient - Public client for the confirmation wait
 * @param walletClient - Wallet client that sends the transfer
 * @param timeout - Confirmation wait bound in milliseconds
 * @param order - Instrument, asset and amount
 * @param onBroadcast - Called with the broadcast hash before the wait
 * @returns The hash to present
 */
async function sendDeposit(
  publicClient: EvmPublicClient,
  walletClient: EvmWalletClient,
  timeout: number | undefined,
  order: DepositOrder,
  onBroadcast?: (txHash: string) => void | Promise<void>,
): Promise<{ txHash: string }> {
  const sent = await walletClient.writeContract({
    address: order.asset as Hex,
    abi: erc20Abi,
    functionName: "transfer",
    args: [order.depositAddress as Hex, BigInt(order.amount)],
  });
  await onBroadcast?.(sent);
  let confirmed: Hex = sent;
  try {
    await publicClient.waitForTransactionReceipt({
      hash: sent,
      timeout,
      onReplaced: replacement => {
        confirmed = replacement.transaction.hash;
      },
    });
  } catch (error) {
    if (!(error instanceof WaitForTransactionReceiptTimeoutError)) {
      throw error;
    }
  }
  return { txHash: confirmed };
}
