# ChainRelief on Sepolia

`ChainReliefSepolia` is a small Ethereum contract for the Sepolia testnet. It does two jobs:

- **`donate(campaignId, noteHash)`** accepts SepoliaETH for a ChainRelief campaign and emits `Donated`. `noteHash` is the SHA-256 of the donor's alias, so no name goes on chain.
- **`anchor(height, blockHash)`** is owner-only. It stores the PBFT ledger's block hash at a height and emits `Anchored`, so anyone can check on Etherscan that the ledger was not rewritten later.

The ChainRelief gateway only **reads** these events and records them in the PBFT ledger. It never holds an Ethereum key. The contract has no withdraw function on purpose: payouts stay on Solana under the 5-of-7 validator vote.

## Compile and test (offline)

```bash
cd contracts-evm
npm install
npm test          # 5 tests on Hardhat's built-in local chain, no SepoliaETH needed
npm run export    # writes the ABI into deployment.sepolia.json and prints the Remix settings
```

## Deploy with Remix and MetaMask

You deploy from your browser, so your private key never leaves MetaMask.

1. **Get SepoliaETH.** In MetaMask, switch to the Sepolia network and get test ETH from a Sepolia faucet. About 0.05 SepoliaETH covers deploying, anchoring and a few demo donations.
2. **Open Remix.** Go to https://remix.ethereum.org, create `ChainReliefSepolia.sol`, and paste the contents of `contracts/ChainReliefSepolia.sol`. Remix downloads the `@openzeppelin/contracts` import automatically.
3. **Compile with the same settings.** In the *Solidity compiler* tab:
   - Compiler: **0.8.28**
   - Advanced configurations → Optimization **enabled**, **200** runs
   - EVM version: **cancun**

   Then click **Compile ChainReliefSepolia.sol**.
4. **Deploy.** In the *Deploy & run transactions* tab:
   - Environment: **Injected Provider – MetaMask**. Check that it shows chain ID **11155111** (Sepolia).
   - Contract: **ChainReliefSepolia**.
   - Click **Deploy** and confirm in MetaMask.
   - The account you deploy with becomes the **owner**, the only account that can anchor the ledger.
5. **Record the deployment.** Open the deploy transaction on https://sepolia.etherscan.io (Remix's console links to it). Copy:
   - the **contract address** into `"address"` in `deployment.sepolia.json`
   - the **block number** into `"deployBlock"`

   Leave the ABI as `npm run export` wrote it.
6. **Restart the services that read it:**

   ```bash
   docker compose up -d --build realtime-gateway web-ui
   ```

   The dashboard's Ledger and Donations pages then show the Sepolia panels. If the address is wrong, the dashboard shows `Sepolia misconfigured` with the reason.

`deployment.sepolia.json` holds only public data (chain ID, address, block, ABI) and is committed. Never commit a private key or seed phrase anywhere in this repository.
