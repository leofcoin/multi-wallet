/** Compatibility names for the same canonical implementation; no separate wallet. */
export {
  PqWallet as PqH3Wallet,
  PQ_PROFILE as PQ_H3_PROFILE,
  PQ_NETWORK as PQ_H3_NETWORK,
  PQ_SCHEME as PQ_H3_SCHEME,
  PQ_WALLET_PROFILE_FORMAT as PQ_H3_WALLET_PROFILE_FORMAT,
  PQ_RECOVERY_FORMAT as PQ_H3_RECOVERY_FORMAT,
  assertPqChainId as assertPqH3ChainId,
  pqSignatureContext as pqH3SignatureContext,
  type PqPurpose as PqH3Purpose,
  type PqWalletProfile as PqH3WalletProfile,
} from './wallet.js';
