import base58check from "@vandeurenglenn/base58check";
import typedArraySmartConcat from "@vandeurenglenn/typed-array-smart-concat";
import MultiHDNode from "./multi-node.js";
import HDAccount from "./hd-account.js";
import HdNode from "./hd-node.js";
import type { network } from "./index.js";

class LegacyMultiWallet extends MultiHDNode {
  constructor(network: string | network, hdnode?: HdNode) {
    super(network, hdnode);
  }

  get id(): Promise<string> {
    return base58check.encode(
      typedArraySmartConcat([
        new TextEncoder().encode(this.version.toString()),
        this.publicKey,
      ])
    );
  }

  get multiWIF(): Promise<string> {
    return this.toMultiWif();
  }

  get neutered(): HDAccount {
    const network = this.networkName ?? this.network;
    const neuteredWallet = new LegacyMultiWallet(network, this.hdnode.neutered);
    return new HDAccount(
      network,
      neuteredWallet,
      this.hdnode.depth,
    );
  }

  account(index: number): HDAccount {
    return new HDAccount(this.networkName ?? this.network, this, index);
  }

  async fromAccount(
    privateKey: Uint8Array,
    depth: number,
    network: string | network,
  ): Promise<HDAccount> {
    const wallet = new LegacyMultiWallet(network);
    await wallet.fromPrivateKey(privateKey);
    return new HDAccount(wallet.network, wallet, depth);
  }

  async derivePath(path: string): Promise<LegacyMultiWallet> {
    return new LegacyMultiWallet(
      this.networkName ?? this.network,
      await this.hdnode.derivePath(path)
    );
  }

  async derive(index: number): Promise<LegacyMultiWallet> {
    return new LegacyMultiWallet(
      this.networkName ?? this.network,
      await this.hdnode.derive(index),
    );
  }
}

export { LegacyMultiWallet as default };
