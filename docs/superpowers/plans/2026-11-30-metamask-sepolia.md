# MetaMask and Sepolia Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let donors give SepoliaETH through MetaMask and let the operator anchor the PBFT ledger on Sepolia. Both are recorded in the ledger and shown in the dashboard.

**Architecture:**
- A Solidity contract, `ChainReliefSepolia`, is compiled and tested with Hardhat. The user deploys it from Remix with MetaMask, and its public details live in `contracts-evm/deployment.sepolia.json`.
- The gateway only reads Sepolia through ethers v6. It turns `Donated` and `Anchored` events into PBFT rounds and exposes a `sepolia` snapshot section.
- The dashboard discovers wallets with EIP-6963 (MetaMask) plus Phantom, sends `donate()` and `anchor()` through MetaMask, and shows Sepolia panels on the Donations and Ledger pages.

**Tech Stack:** Hardhat 3 with Mocha and ethers, OpenZeppelin Contracts 5 (`Ownable`), ethers v6 in the gateway and the web app, and Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-metamask-sepolia-design.md` (Remix deployment route)

## Global Constraints

- The Sepolia chain ID is 11155111 (`0xaa36a7`). Etherscan base URL: `https://sepolia.etherscan.io`.
- No Ethereum private key exists anywhere in the repo, the containers or the browser bundle. The gateway only reads.
- If `deployment.sepolia.json` has no address, or Sepolia can't be reached, everything else keeps working. The dashboard then shows `Sepolia not configured` or `Sepolia unreachable: <reason>`.
- ETH and SOL amounts are never added together.
- PBFT event types are `SEPOLIA_DONATION_RECEIVED` and `SEPOLIA_LEDGER_ANCHORED`.
- `SEPOLIA_RPC_URL` defaults to `https://ethereum-sepolia-rpc.publicnode.com` and can be overridden in `docker-compose.yml`.
- The existing suites keep passing: `npm test`, `npm run test:close`, `services/node` Vitest and `web` Vitest.
- Never commit without the user's explicit approval. Work continues on `feat/close-campaign-and-sepolia`, after the close-campaign plan.

## Review Focus

1. **MetaMask is on the wrong network.** Donating or anchoring must first ask MetaMask to switch to Sepolia. If the user refuses, show the plain error `Switch MetaMask to Sepolia to continue`. Covered in Task 4 (`ensureSepolia` test).
2. **The gateway restarts after events have already been recorded.** Re-scanning from the deploy block must not record a donation or anchor twice. Covered in Task 2 (`unseenEvents` dedupe test against the ledger's existing tx hashes).
3. **Anchoring when the quorum tip has moved.** The anchor targets exactly the height and hash from `/api/sepolia/anchor-target`, and `matchesQuorum` is computed at that height, not the tip. Covered in Task 2 (`anchorMatches` test).
4. **A non-owner account presses Anchor.** The button is disabled and explains why, so no transaction reaches MetaMask to revert. Covered in Task 5 (`anchorButtonState` test).
5. **A donation names a closed or unknown campaign.** It is recorded with `campaignStatus: 'closed' | 'unknown'` and labelled that way. Covered in Task 2 (`donationPayload` test).

---

### Task 1: Hardhat project and contract

**Files:**
- Create in `contracts-evm/`:
  - `package.json`
  - `hardhat.config.ts`
  - `contracts/ChainReliefSepolia.sol`
  - `test/ChainReliefSepolia.ts`
  - `scripts/export.ts`
  - `deployment.sepolia.json`
  - `README.md`
  - `.gitignore` (`node_modules`, `artifacts`, `cache`, `types`)

**Interfaces:**
- Contract:
  - `ChainReliefSepolia is Ownable`, with `constructor() Ownable(msg.sender)`.
  - `event Donated(uint64 indexed campaignId, address indexed donor, uint256 amount, bytes32 noteHash)`
  - `event Anchored(uint64 height, bytes32 blockHash, address indexed anchoredBy)`
  - `function donate(uint64 campaignId, bytes32 noteHash) external payable`. It reverts with `ZeroAmount()` when `msg.value == 0`.
  - `function anchor(uint64 height, bytes32 blockHash) external onlyOwner`. It reverts with `HeightNotIncreasing(uint64 last)` when `height <= lastHeight` and a previous anchor exists.
  - `function latestAnchor() external view returns (uint64 height, bytes32 blockHash, uint64 timestamp)`
  - Solidity `0.8.28`, optimizer on with 200 runs. The import is `@openzeppelin/contracts/access/Ownable.sol` (Remix resolves the same path).
- `deployment.sepolia.json` shape: `{ "chainId": 11155111, "address": "", "deployBlock": 0, "compiler": "0.8.28", "optimizerRuns": 200, "abi": [...] }`.

- [ ] **Step 1: Scaffold.** Scaffold a Hardhat 3 TypeScript project with the Mocha and ethers toolbox and install `@openzeppelin/contracts@^5`. Ask the user before running `npm install` in a new folder.
- [ ] **Step 2: Write the failing tests:**
  - `donate` emits `Donated` with the given args and the contract balance equals `msg.value`.
  - A zero-value `donate` reverts with `ZeroAmount`.
  - A non-owner `anchor` reverts with `OwnableUnauthorizedAccount`.
  - Anchoring at height 10 and then at 10 again reverts with `HeightNotIncreasing(10)`.
  - Anchors at 10 then 12 leave `latestAnchor().height == 12`.
- [ ] **Step 3: Run them.** Run `cd contracts-evm && npx hardhat test`. Expected: FAIL, because the contract doesn't exist yet.
- [ ] **Step 4: Implement the contract.**
- [ ] **Step 5: Run the tests again.** Run `npx hardhat test`. Expected: 5 passing.
- [ ] **Step 6: Write `scripts/export.ts` and the README.**
  - `scripts/export.ts` (`npm run export`) writes the ABI, compiler and runs into `deployment.sepolia.json`. It keeps any existing `address` and `deployBlock`, and prints the Remix settings to use.
  - The README covers the Remix deployment step by step:
    1. Get SepoliaETH from a faucet.
    2. In Remix, paste the contract and choose compiler 0.8.28 with the optimizer at 200.
    3. Choose Injected Provider (MetaMask) on Sepolia and deploy.
    4. Copy the address and the block number from Etherscan into `deployment.sepolia.json`.
    5. Run `docker compose up -d --build realtime-gateway web-ui`.

### Task 2: Gateway Sepolia core (pure, tested)

**Files:**
- Create: `services/node/src/sepoliaCore.ts`
- Create: `services/node/src/sepoliaCore.test.ts`

**Interfaces:**
- Produces:
  - `type SepoliaDeployment = { chainId: number; address: string; deployBlock: number; abi: any[] }`
  - `parseDeployment(json: unknown): { ok: true; deployment: SepoliaDeployment } | { ok: false; reason: string }`. Reasons: `no contract address yet`, `wrong chain id <n>`, `missing ABI`.
  - `eventKey(txHash: string, logIndex: number): string`, which returns `${txHash}:${logIndex}`
  - `unseenEvents<T extends {txHash:string; logIndex:number}>(events: T[], recordedKeys: Set<string>): T[]`
  - `recordedSepoliaKeys(ledgerBlocks: {txType:string; payload:any}[]): Set<string>`, which collects `payload.eventKey` from the two Sepolia event types
  - `donationPayload(ev, campaigns: {campaignId:number; active:boolean}[])` returns `{ eventKey, txHash, campaignId, donor, amountWei: string, noteHash, campaignStatus: 'active'|'closed'|'unknown' }`
  - `anchorPayload(ev, quorumBlockHashAt: (h:number)=>string|undefined)` returns `{ eventKey, txHash, height, blockHash, anchoredBy, matchesQuorum: boolean | null }`. `null` means the height isn't in the ledger.

- [ ] **Step 1: Write the failing tests, one per function, covering every reason and status value above.** Include a dedupe case where events come back after a restart, using the recorded keys built from ledger blocks.
- [ ] **Step 2: Run them.** Run `cd services/node && npm test`. Expected: FAIL.
- [ ] **Step 3: Implement the functions.** Hashes compare case-insensitively, with or without `0x`.
- [ ] **Step 4: Run the tests again.** Run `npm test`. Expected: PASS.

### Task 3: Gateway Sepolia reader and endpoints

**Files:**
- Create: `services/node/src/sepoliaReader.ts`
- Modify: `services/node/src/gateway.ts`, `services/node/package.json` (dependency `ethers@^6`) and `docker-compose.yml`
  - The gateway gets `SEPOLIA_RPC_URL: ${SEPOLIA_RPC_URL:-https://ethereum-sepolia-rpc.publicnode.com}`, `SEPOLIA_DEPLOYMENT: /config/deployment.sepolia.json` and the volume `./contracts-evm/deployment.sepolia.json:/config/deployment.sepolia.json:ro`.

**Interfaces:**
- Consumes: the Task 2 functions, plus `executePbftRound`, the quorum ledger blocks the watchdog audit already fetches, and `onChainState.campaigns`.
- Produces:
  - `startSepoliaReader(opts: { rpcUrl: string; deploymentPath: string; getLedgerBlocks: () => Promise<any[]>; getCampaigns: () => any[]; record: (txType: string, payload: any) => Promise<void> }): { status(): SepoliaStatus }`
  - `SepoliaStatus`:
    - `state: 'not-configured' | 'unreachable' | 'misconfigured' | 'ok'`, plus `reason?`
    - `address`, `owner`, `lastPolledAt`
    - `donations` (the latest 20 donation payloads)
    - `totalsByCampaign: Record<number, string>` (wei)
    - `latestAnchor` (the anchor payload or null)
  - The snapshot gains a `sepolia: SepoliaStatus` field.
  - `GET /api/sepolia/anchor-target` returns `{ ok, height, blockHash }` from the watchdog's quorum tip.

- [ ] **Step 1: Implement the reader.**
  - At start, read the deployment with `parseDeployment`.
  - Check `getCode(address) !== '0x'`, otherwise the state is `misconfigured` with the reason `no contract at <address>`. Read `owner()`.
  - Every 12 s, use `queryFilter` for `Donated` and `Anchored` from `deployBlock`, in chunks of at most 10,000 blocks.
  - Keep the last scanned block in memory and rescan from `deployBlock` on boot. Dedupe with `recordedSepoliaKeys` and `unseenEvents`.
  - Record each new event in block order through `record`.
  - Errors set the state to `unreachable` with the message and keep polling.
- [ ] **Step 2: Wire it into `gateway.ts`.** Add the snapshot field and the anchor-target endpoint. Start the reader after bootstrap.
- [ ] **Step 3: Verify the unconfigured path.** Run `docker compose up -d --build realtime-gateway`, then `curl -s localhost:4000/api/snapshot`.
  - Expected: with an empty address, `sepolia.state` is `not-configured`.
  - `npm test` and `npm run test:close` still pass.

### Task 4: Wallet discovery and picker

**Files:**
- Create: `web/src/lib/wallets.ts`
- Create: `web/src/lib/wallets.test.ts`
- Create: `web/src/lib/sepolia.ts`
- Create: `web/src/lib/sepolia.test.ts`
- Create: `web/src/components/WalletMenu.tsx`
- Modify: `web/src/components/TopBar.tsx` (use `WalletMenu`), `web/src/components/ClusterProvider.tsx`, and `web/package.json` (dependency `ethers@^6`)
- Modify: `web/src/lib/phantom.ts` (unchanged behaviour; it reads the provider from the wallet entry)
- Modify: `web/src/pages/Donations.tsx` (reads `wallet.address` and `wallet.kind`)

**Interfaces:**
- Produces:
  - `type ConnectedWallet = { kind: 'evm' | 'solana'; name: string; address: string; provider: any }`. `ClusterProvider`'s `wallet` becomes `ConnectedWallet | null`.
  - `type WalletOption = { id: string; kind: 'evm'|'solana'; name: string; icon?: string; installed: boolean; installUrl?: string; provider?: any }`
  - `buildWalletOptions(eip6963: {info:{rdns:string;name:string;icon:string}; provider:any}[], phantom: any | undefined): WalletOption[]`.
    - MetaMask (`io.metamask`) comes first, then other EVM wallets, then Phantom.
    - When MetaMask is missing, its entry has `installed: false` and the install URL `https://metamask.io/download/`.
    - When Phantom is missing, its entry has `installed: false` and the install URL `https://phantom.com/download`.
  - `discoverEip6963(timeoutMs = 300): Promise<{info; provider}[]>`, which listens for `eip6963:announceProvider` after dispatching `eip6963:requestProvider`.
  - In `sepolia.ts`:
    - `SEPOLIA_CHAIN_ID_HEX = '0xaa36a7'`
    - `ensureSepolia(provider): Promise<void>` calls `wallet_switchEthereumChain`. On error code 4902 it calls `wallet_addEthereumChain` with the Sepolia params. If the user rejects, it throws `Error('Switch MetaMask to Sepolia to continue')`.
    - `formatEth(wei: string|bigint): string` gives 4 decimals plus ` ETH`.
    - `etherscanTx(hash)`
    - `etherscanAddress(addr)`

- [ ] **Step 1: Write the failing tests:**
  - Ordering and installed flags of `buildWalletOptions`, with both wallets missing, both present, and an extra EVM wallet.
  - `ensureSepolia` with a fake provider:
    - Already switched: one request.
    - 4902: switch, then add.
    - 4001 (rejected): throws the exact message.
  - `formatEth('1234500000000000000') === '1.2345 ETH'`.
- [ ] **Step 2: Run them.** Run `cd web && npm test`. Expected: FAIL.
- [ ] **Step 3: Implement the libraries and `WalletMenu`.**
  - `WalletMenu` is a Radix dropdown in the top bar listing the options with their icons. Uninstalled wallets show an `Install` link.
  - Connecting MetaMask calls `eth_requestAccounts`, then `ensureSepolia`. Phantom keeps the existing connect.
  - When connected, the menu shows the address, the network name and `Disconnect`.
  - Listen for `accountsChanged` and `chainChanged` to update or clear the wallet.
- [ ] **Step 4: Run the tests and the build.** Run `cd web && npm test && npm run build`. Expected: PASS.

### Task 5: Sepolia donations and ledger anchoring UI

**Files:**
- Create: `web/src/lib/anchor.ts`
- Create: `web/src/lib/anchor.test.ts`
- Create: `web/src/components/SepoliaPanels.tsx`
- Modify:
  - `web/src/pages/Donations.tsx`
  - `web/src/pages/Ledger.tsx`
  - `web/src/lib/format.ts` (`eventSentence` and `codeToText` for the two Sepolia events)
  - `web/src/lib/format.test.ts`

**Interfaces:**
- Consumes: `ConnectedWallet`, `ensureSepolia`, `formatEth` and the etherscan helpers from Task 4, plus `snapshot.sepolia` and `GET /api/sepolia/anchor-target` from Task 3, plus `activeCampaigns` from the close-campaign plan.
- Produces:
  - `anchorButtonState(wallet: ConnectedWallet|null, sepolia: SepoliaStatus|undefined): { enabled: boolean; hint: string }`. Hints:
    - `Sepolia is not configured`
    - `Connect MetaMask to anchor`
    - `Only the contract owner (0xab…cd) can anchor`
    - `Anchor the current ledger tip on Sepolia`
  - `anchorStatusText(latestAnchor): { tone: Tone; text: string }`:
    - `Matches the quorum ledger at block N`
    - `Does not match: the ledger changed after it was anchored`
    - `Block N is not in the ledger yet`
    - `Nothing anchored yet`

- [ ] **Step 1: Write the failing tests.**
  - Every hint of `anchorButtonState`, with an owner compared case-insensitively.
  - Every text of `anchorStatusText`.
  - `eventSentence` for `SEPOLIA_DONATION_RECEIVED` reads `0.0500 ETH donated on Sepolia to campaign 2`.
  - `eventSentence` for `SEPOLIA_LEDGER_ANCHORED` reads `Ledger block 41 anchored on Sepolia`.
- [ ] **Step 2: Run them.** Run `cd web && npm test`. Expected: FAIL.
- [ ] **Step 3: Implement the helpers.**
- [ ] **Step 4: Build the Donations page.**
  - With an EVM wallet connected, the sign-it-yourself button reads `Donate with MetaMask`. Its amount field is labelled `Amount (SepoliaETH)`.
  - It calls `ensureSepolia`, then `new Contract(address, abi, await new BrowserProvider(provider).getSigner()).donate(campaignId, '0x' + sha256(alias), { value: parseEther(amount) })` and waits for 1 confirmation.
  - Success toast: `Donation sent on Sepolia, transaction 0xabcd…1234`.
  - A `Sepolia donations` panel shows the per-campaign ETH totals and a recent list with an Etherscan link per row. A closed campaign is tagged `campaign closed`. When `snapshot.sepolia.state` isn't `ok`, the panel shows the state text instead.
- [ ] **Step 5: Build the Ledger page.**
  - A `Sepolia anchor` panel shows `anchorStatusText`, the latest height and hash, an Etherscan link and the time.
  - The `Anchor to Sepolia` button follows `anchorButtonState`.
  - On click: GET `/api/sepolia/anchor-target`, `ensureSepolia`, `contract.anchor(height, blockHash)`, wait for 1 confirmation.
  - Success toast: `Ledger block N anchored on Sepolia`. Recording then appears through the gateway reader within about 12 s.
- [ ] **Step 6: Run the tests and the build.** Run `cd web && npm test && npm run build`. Expected: PASS.

### Task 6: Live check and final verification

- [ ] **Step 1: Ask the user to deploy.** The user deploys from Remix following `contracts-evm/README.md` and fills in `deployment.sepolia.json`. This is the user's step; wait for it.
- [ ] **Step 2: Rebuild.** Run `docker compose up -d --build`. Expected: `snapshot.sepolia.state === 'ok'` and `owner` equals the user's address.
- [ ] **Step 3: Live walk-through, done by the user in their MetaMask.**
  - Connect MetaMask, then donate 0.001 SepoliaETH. The Sepolia donations panel shows it within about 15 s, and every validator's ledger has a `SEPOLIA_DONATION_RECEIVED` block.
  - Press Anchor. The panel reads `Matches the quorum ledger at block N`.
  - Restart the gateway: no duplicate blocks are created.
- [ ] **Step 4: Run all suites.** `npm test`, `npm run test:close`, `services/node` and `web` Vitest, and `contracts-evm` Hardhat tests. Then check the screenshots of Donations and Ledger in light and dark mode.
- [ ] **Step 5: Report and ask for commit approval.** Suggest the message `feat: MetaMask wallet, Sepolia donations and ledger anchoring`.
