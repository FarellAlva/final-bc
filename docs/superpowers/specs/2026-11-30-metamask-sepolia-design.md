# MetaMask and Ethereum Sepolia integration — design

Date: 2026-11-30
Status: approved 2026-11-30
Builds on: `docs/superpowers/specs/2026-11-29-dashboard-redesign-design.md` (branch `feat/dashboard-redesign`)

## Intent

The blockchain class taught MetaMask and Ethereum on the Sepolia testnet. ChainRelief currently runs only on Solana (escrow, votes, payouts) with a 7-validator PBFT ledger as its audit trail. The project should show the class material working inside ChainRelief, for the lecturers and examiners, and give users more than one wallet choice.

Two Sepolia features, both visible in the dashboard:

1. **Donate SepoliaETH with MetaMask.** A donor picks MetaMask, chooses a campaign and an amount, and signs. The donation lands in a Sepolia contract and is recorded in the PBFT ledger.
2. **Anchor the ledger on Sepolia.** The operator presses "Anchor to Sepolia" on the Ledger page and signs in MetaMask; the quorum ledger's latest block hash is stored on Sepolia. Anyone can check on Etherscan that the ledger was not rewritten afterwards.

## Goals

- MetaMask appears as a wallet choice beside Phantom, through a wallet picker in the top bar.
- A Sepolia donation signed in MetaMask shows up in the dashboard and in every validator's ledger as a PBFT block, with an Etherscan link.
- A Sepolia anchor signed in MetaMask is recorded in the ledger, and the Ledger page shows whether the anchored hash still matches the quorum ledger at that height.
- The contract is compiled, tested and deployed from the repo, so the setup is reproducible.

## Non-goals

- Moving SepoliaETH into the Solana escrow, or bridging between chains.
- Paying vendors in ETH. Payouts stay on Solana under the 5-of-7 vote. (My call: the contract has no withdraw function. Testnet ETH has no value, and a second payout path would bypass the governance the project is built on. Cost if wrong: donated SepoliaETH stays locked in the contract.)
- Automatic anchoring by the gateway (approach B, declined).
- Mainnet or any other EVM chain.

## Anti-goals

- No Ethereum private key inside the running containers or the browser bundle. The gateway only reads Sepolia.
- The existing Solana flows, PBFT tests (`npm test`, 8/8) and the 63 dashboard unit tests keep passing unchanged.
- The stack still starts and works fully offline or with Sepolia unconfigured; Sepolia features then show as "Sepolia not configured" instead of erroring.

## Approaches considered

- **A. Everything signed in MetaMask (chosen).** Donations and anchors are signed by the user in MetaMask; the gateway only reads Sepolia events and records them through PBFT. No server-held Ethereum key, and every Sepolia step is a visible signing moment in the demo.
- **B. Automatic anchoring.** The gateway holds a funded Sepolia key and anchors every N blocks. Declined: a secret key in the containers, constant faucet ETH spend, nothing visible on screen.
- **C. Two contracts** (donations and anchoring separately). Declined: double the deployment and configuration with no benefit for this project.

## Design

### Contract — `contracts-evm/` (new Hardhat project)

One Solidity contract, `ChainReliefSepolia`:

- `owner` — set to the deployer at construction.
- `donate(uint64 campaignId, bytes32 noteHash) payable` — requires `msg.value > 0`; emits `Donated(campaignId, donor, amount, noteHash)`. `noteHash` is the SHA-256 of the donor alias, as in the existing Solana donation, so no name goes on chain.
- `anchor(uint64 height, bytes32 blockHash)` — `onlyOwner`; requires `height` greater than the last anchored height; stores the latest anchor and emits `Anchored(height, blockHash, anchoredBy)`.
- `latestAnchor()` view returning height, hash and timestamp.
- No withdraw (see non-goals).

Hardhat tests cover: donate emits the event and holds the value; zero-value donate reverts; non-owner anchor reverts; non-increasing height reverts; `latestAnchor` returns the last one.

Deployment uses the **Remix middle route** (decided 2026-11-30): Hardhat is used only to compile and test, offline. No private key is ever exported or stored.

1. `npm run export` in `contracts-evm/` writes `deployment.sepolia.json` with the ABI from the Hardhat build, and prints the exact compiler version and optimizer settings to use in Remix.
2. In Remix, paste the same `.sol` file, set the same compiler settings, choose "Injected Provider – MetaMask" on Sepolia, and deploy.
3. Fill the contract address and deploy block number into `deployment.sepolia.json` (the owner is read from the chain). A README section walks through this step by step.

`deployment.sepolia.json` (chain ID 11155111, address, deploy block, ABI) holds only public data and is committed. The contract inherits OpenZeppelin `Ownable` for the owner check, so Remix must resolve the same OpenZeppelin version, pinned in the import path.

When the gateway starts, it checks that contract code exists at the address on Sepolia and reads `owner()`. If the check fails, Sepolia shows as "misconfigured" with the reason, instead of failing silently.

### Gateway — `services/node/src/sepolia.ts` (new) and `gateway.ts`

- Reads `deployment.sepolia.json` and `SEPOLIA_RPC_URL` (default: a public Sepolia RPC endpoint, overridable in `docker-compose.yml`). If either is missing, Sepolia is reported as not configured and nothing else runs.
- Polls `Donated` and `Anchored` events from the deploy block onward, about every 12 seconds (one Sepolia block), using ethers v6.
- Each new event (deduplicated by transaction hash and log index, and persisted so a restart does not double-record) runs a PBFT round:
  - `SEPOLIA_DONATION_RECEIVED` — campaignId, donor address, amountWei, noteHash, txHash.
  - `SEPOLIA_LEDGER_ANCHORED` — height, blockHash, txHash, plus `matchesQuorum`: whether `blockHash` equals the quorum ledger's block hash at `height`.
- The snapshot gains a `sepolia` section: configured flag, contract address, owner, recent donations, per-campaign ETH totals, latest anchor and its match result, and the last poll time or error.
- New endpoint: `GET /api/sepolia/anchor-target` returns the current quorum height and block hash, so the dashboard anchors exactly what the validators agree on.

### Dashboard — `web/`

- **Wallet picker (top bar).** "Connect wallet" opens a menu listing wallets that are actually installed: EVM wallets discovered through EIP-6963 (MetaMask), and Phantom through its Solana provider. Uninstalled wallets show an install link instead. The wallet state becomes `{ kind: 'evm' | 'solana', name, address }`. When MetaMask is connected on another network, the dashboard asks it to switch to Sepolia (`wallet_switchEthereumChain`).
- **Donations page.**
  - With MetaMask connected, the "sign it yourself" option sends `donate()` on Sepolia with the amount in SepoliaETH, then shows the Etherscan link.
  - With Phantom connected, the existing Solana flow is unchanged.
  - A "Sepolia donations" panel lists recent ETH donations and per-campaign ETH totals, kept separate from SOL totals. The two currencies are never added together.
- **Ledger page.**
  - A "Sepolia anchor" panel shows the latest anchor (height, hash, Etherscan link, time) and a status: "Matches the quorum ledger at block N" or "Does not match — the ledger changed after it was anchored".
  - An "Anchor to Sepolia" button appears when MetaMask is connected. It is enabled only when the connected account is the contract owner; otherwise it explains that only the owner can anchor.
- **Overview.** The activity list shows the two new event types in plain words.
- Copy follows the existing rules: plain language, sentence case, no "Boss", "AF3" or "SINTA".

### Testing

- Hardhat contract tests (above).
- Vitest for new pure helpers: wallet list building from EIP-6963 announcements, ETH formatting, anchor-match status text, event-to-PBFT payload mapping.
- The gateway's Sepolia reader is tested against a recorded set of logs, with no network access.
- Manual check before the presentation: deploy to Sepolia, donate from MetaMask, anchor, and confirm both on Etherscan and in the Ledger page.

## Constraints

- Requires internet access for Sepolia, a MetaMask account holding SepoliaETH for gas and donations, and a one-time deployment.
- Chain ID 11155111.
- No secrets committed: no Ethereum private key exists in the repo or the containers; `keys/*.secret.json` stay gitignored.
- Work happens on a new branch from `feat/dashboard-redesign`, since it builds on the redesigned dashboard. Nothing is committed without approval.

## Left to the builder

- Hardhat version and plugin set (no deploy plugin needed).
- Exact public RPC default and poll interval tuning.
- Where the gateway persists processed Sepolia event IDs (alongside the existing gateway data volume).
- Visual details of the wallet menu and the two new panels, within the existing design tokens and components.
