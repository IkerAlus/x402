// Error reasons of the near-intents delivery method (spec, Error Codes).

/** A `quote` payload fails the structure check. */
export const ERROR_QUOTE_REQUEST = "invalid_exact_near_intents_quote_request";
/** 1Click returned no quote for the requested entry. */
export const ERROR_QUOTE_UNAVAILABLE = "invalid_exact_near_intents_quote_unavailable";
/** 1Click's `quoteRequest` does not match the server's destination terms. */
export const ERROR_QUOTE_MISMATCH = "invalid_exact_near_intents_quote_mismatch";
/** No delivery. `extra.status` tells whether the deposit was returned. */
export const ERROR_PAYMENT_FAILED = "invalid_exact_near_intents_payment_failed";

// Error reasons of the `transaction-proof` transfer method that `instrument` mode can return.

/** A payload field is missing, unexpected for the binding mode, or malformed for the network. */
export const ERROR_PROOF_PAYLOAD = "invalid_exact_transaction_proof_payload";
/** `extra.paymentFlow` is missing or not `upfront`. */
export const ERROR_PROOF_PAYMENT_FLOW = "invalid_exact_transaction_proof_payment_flow";
/** `extra.bindingMode` is unknown, unsupported, or differs between the two requirements. */
export const ERROR_PROOF_BINDING_MODE = "invalid_exact_transaction_proof_binding_mode";
/** `accepted.network` or `asset` differs from `paymentRequirements`. */
export const ERROR_PROOF_REQUIREMENTS_MISMATCH =
  "invalid_exact_transaction_proof_requirements_mismatch";
/** The request binding fields of `paymentRequirements` are incomplete or malformed. */
export const ERROR_PROOF_REQUEST_BINDING = "invalid_exact_transaction_proof_request_binding";
/** The request binding of `accepted` differs from that of `paymentRequirements`. */
export const ERROR_PROOF_REQUEST_MISMATCH = "invalid_exact_transaction_proof_request_mismatch";
/** The off-chain credential is missing, expired, invalid, or binds other terms. */
export const ERROR_PROOF_CREDENTIAL = "invalid_exact_transaction_proof_credential";
/** The transaction is unknown on the network. The client may retry. */
export const ERROR_PROOF_TRANSACTION_NOT_FOUND =
  "invalid_exact_transaction_proof_transaction_not_found";
/** The transaction failed onchain. */
export const ERROR_PROOF_TRANSACTION_FAILED = "invalid_exact_transaction_proof_transaction_failed";
/** The transaction contains no matching transfer of the asset to the instrument. */
export const ERROR_PROOF_TRANSFER_MISMATCH = "invalid_exact_transaction_proof_transfer_mismatch";
/** The transfer to the instrument is below the amount. */
export const ERROR_PROOF_INSUFFICIENT_AMOUNT =
  "invalid_exact_transaction_proof_insufficient_amount";

// Shared reasons.

/** The instrument was already redeemed. */
export const ERROR_DUPLICATE_SETTLEMENT = "duplicate_settlement";
/** Not yet final: the client retries with the same payload. */
export const ERROR_SETTLEMENT_PENDING = "settlement_pending";
/** A minted quote: the requirements are resolved by a second 402, not a receipt. */
export const ERROR_REQUIREMENTS_UNRESOLVED = "requirements_unresolved";

// Reasons of the pre-merge shape, used only by the facilitator that predates the merged
// specification.

/** The operation token does not verify, or its key id is unknown. */
export const ERROR_TOKEN_INVALID = "invalid_exact_near_intents_token_invalid";
/** The operation token is past its expiry. */
export const ERROR_TOKEN_EXPIRED = "invalid_exact_near_intents_token_expired";
/** `txHash` does not pay the instrument. */
export const ERROR_DEPOSIT_NOT_FOUND = "invalid_exact_near_intents_deposit_not_found";
/** Refunded because the deposit was partial. */
export const ERROR_INSUFFICIENT_DEPOSIT = "exact_near_intents_insufficient_deposit";
/** The resource server already executed this operation. */
export const ERROR_OPERATION_EXECUTED = "exact_near_intents_operation_executed";
