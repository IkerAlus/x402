import type { OperationTokenBinding } from "./operationToken";

const HEX_HASH = /^(0x)?[0-9a-fA-F]+$/;

/**
 * Canonical form of a transaction hash for equality checks: hex hashes are case-insensitive
 * and are lowercased; every other encoding (base58 and the like) is kept as is.
 *
 * @param txHash - Transaction hash as presented
 * @returns The canonical form
 */
export function normalizeTxHash(txHash: string): string {
  return HEX_HASH.test(txHash) ? txHash.toLowerCase() : txHash;
}

/**
 * Identity of an operation on every role: `<network>:<depositAddress>[:<depositMemo>]`.
 * The parts are used as presented, since the operation token binds them byte for byte.
 *
 * @param network - CAIP-2 origin network
 * @param depositAddress - 1Click deposit address
 * @param depositMemo - Deposit memo, on origin networks that require one
 * @returns The operation key
 */
export function operationKey(
  network: string,
  depositAddress: string,
  depositMemo?: string,
): string {
  const memo = depositMemo === undefined ? "" : `:${depositMemo}`;
  return `${network}:${depositAddress}${memo}`;
}

/**
 * Consumption key of an instrument: `<network>:<payTo>[:<depositMemo>]`. It takes the
 * instrument as the operation token binds it, so the token check and the claim use the same
 * canonical values. An empty memo is no memo, as in the token's binding.
 *
 * @param instrument - The instrument members of the token binding
 * @returns The consumption key
 */
export function consumptionKey(
  instrument: Pick<OperationTokenBinding, "network" | "payTo" | "depositMemo">,
): string {
  const { network, payTo, depositMemo } = instrument;
  return depositMemo ? `${network}:${payTo}:${depositMemo}` : `${network}:${payTo}`;
}
