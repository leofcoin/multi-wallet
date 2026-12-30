/** Compatibility names for the canonical compact lfc: address codec. */
export {
  PQ_ADDRESS_PREFIX as PQ_H3_ADDRESS_PREFIX,
  PQ_ACCOUNT_DIGEST_BYTES as PQ_H3_ACCOUNT_DIGEST_BYTES,
  PQ_ACCOUNT_KEY_BYTES as PQ_H3_ACCOUNT_KEY_BYTES,
  pqAccountDigest as pqH3AccountDigest,
  encodePqAddressDigest as encodePqH3AddressDigest,
  decodePqAddress as decodePqH3Address,
  pqAddress as pqH3Address,
  assertPqAddress as assertPqH3Address,
  pqBoundPublicKey as pqH3BoundPublicKey,
} from './address.js';
