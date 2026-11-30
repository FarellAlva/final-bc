# Close Campaign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let validators close a campaign by a 5-of-7 vote, moving its leftover SOL into another active campaign, recorded in the PBFT ledger and shown in the dashboard.

**Architecture:** Add a `Closure` program account and three instructions (9 request, 10 approve, 11 freeze) to the Solana program. The Solana client gets builders and a parser for them, the validator containers get a `/solana/approve-close` signer endpoint, and the gateway gets three `/api/campaigns/:id/close*` endpoints that run PBFT rounds. The dashboard's Campaigns page gets a status column, a row menu and a close dialog.

**Tech Stack:** Rust `solana_program` (native, no Anchor), TypeScript Node services with `@solana/web3.js`, React 19 with Radix and Vitest, and the end-to-end Node test runner in `tests/`.

**Spec:** `docs/superpowers/specs/2026-11-30-close-campaign-design.md`

## Global Constraints

- New instruction opcodes are 9 `RequestCampaignClose`, 10 `ApproveCampaignClose` and 11 `FreezeCampaignClose`. New errors are `CampaignClosed = 6017`, `InvalidCloseDestination = 6018` and `InvalidCloseStatus = 6019`.
- `TAG_CLOSURE = 5`, with PDA seeds `["closure", campaign_pda]`.
- The quorum is the consortium's stored quorum (5). The requester cannot vote, and duplicate votes fail with `DuplicateApproval`.
- Neither campaign's donated total (offset 136) changes on close.
- The existing `npm test` (8/8) and `web` Vitest (63/63) suites keep passing.
- Dashboard copy uses plain language and sentence case, with no "Boss", "AF3" or "SINTA".
- Never commit without the user's explicit approval. Work on branch `feat/close-campaign-and-sepolia`, created from `feat/dashboard-redesign`.

## Review Focus

1. **Destination closed while the vote is open.** If the receiving campaign closes first, the final approval must fail with `InvalidCloseDestination` and leave both campaigns unchanged. Covered in Task 1, test step.
2. **Campaign with zero leftover SOL.** The close must still succeed and move 0, and the dashboard shows "0.00 SOL will move". Covered in Task 1 and in the Task 4 helper test.
3. **Pending proposal on a campaign being closed.** After the close, voting on it must fail with `CampaignClosed`. Covered in Task 1.
4. **Re-request after a freeze.** A frozen closure can be requested again and reaches `Voting`. A second request while one is `Voting` fails with `InvalidCloseStatus`. Covered in Task 1.
5. **Byzantine or offline node during close voting.** The gateway must pick 5 honest, non-requesting voters and return a plain error if fewer than 5 exist. Covered in Task 3 by gateway voter selection (`pickCloseVoters`) with a Vitest test.

---

### Task 1: End-to-end close tests (RED)

**Files:**
- Create: `tests/close-campaign.test.mjs`
- Modify: `package.json` to add the script `"test:close": "node tests/close-campaign.test.mjs"`

**Interfaces:**
- Produces: the HTTP contract the later tasks implement.
  - `POST /api/campaigns/:id/close` with `{ requesterNodeId, destinationCampaignId, reason }` returns `{ ok, closure, metric, pbft }`.
  - `POST /api/campaigns/:id/close/consensus` with `{}` returns `{ ok, closure, onChainVotes, pbft }`.
  - `POST /api/campaigns/:id/close/freeze` with `{ evidence }` returns `{ ok, metric, pbft }`.
  - The snapshot's `onChain.closures[]` holds `{ pda, campaign, campaignId, requester, requesterIndex, destination, destinationCampaignId, approvalCount, approvedValidatorIndices, status, statusName, amountMoved, reasonHash }`. `statusName` is one of `VOTING`, `CLOSED` or `FROZEN`.

- [ ] **Step 1: Write the test file.** Reuse the `api` and `waitForBootstrap` helpers copied from `tests/security-and-pbft.test.mjs`. Create three fresh campaigns A, B and C through `POST /api/campaigns`, and donate 1 SOL to A. Then assert in order:
  - Closing A into A fails, and the error contains `6018`.
  - Requesting to close A into B with `requesterNodeId: 'val-0-bnpb'` succeeds and leaves `closure.statusName === 'VOTING'`.
  - Requesting the same closure again fails with `6019`.
  - Freeze A's closure, then request again. The request succeeds and is back in `VOTING`.
  - Create proposal P on A. Run consensus for A's close. Afterwards:
    - `campaigns[A].active === false`
    - B's `escrowBalanceLamports` grew by the `amountMoved` that A's closure records
    - B's `totalDonated` is unchanged
    - `closure.approvedValidatorIndices` does not include 0 (the requester)
  - Voting on P (`/api/proposals/:id/consensus`) fails with `6017`. Donating to A fails.
  - Closing C with leftover 0 succeeds, moves 0 and ends `CLOSED`.
  - Close B into C (C is now closed): the request fails with `6018`.
  - Final line: `ALL CLOSE-CAMPAIGN TESTS PASSED`.
- [ ] **Step 2: Run it.** Run `npm run test:close` with the stack up. Expected: it FAILs at the first close request with HTTP 404 (`NOT_FOUND`).

### Task 2: Contract: closure account and instructions

**Files:**
- Modify: `programs/chainrelief/src/state.rs`. Add `TAG_CLOSURE`, `CLOSURE_SIZE = 192`, `CLOSE_VOTING = 0`, `CLOSE_DONE = 1`, `CLOSE_FROZEN = 2`, and the three errors.
- Create: `programs/chainrelief/src/closure.rs`
- Modify: `programs/chainrelief/src/lib.rs` (`mod closure;` and opcodes 9–11), and `programs/chainrelief/src/escrow.rs` (`process_approve_proposal` returns `CampaignClosed` when `camp_data[2] != 1`).

**Interfaces:**
- Closure layout (192 bytes):

  | Offset | Field |
  |---|---|
  | 0 | tag |
  | 1 | bump |
  | 2 | bitmap |
  | 3 | count |
  | 4 | status |
  | 5 | requester index |
  | 8 | campaign pubkey |
  | 40 | requester pubkey |
  | 72 | destination pubkey |
  | 104 | reason hash |
  | 136 | evidence hash |
  | 168 | amount moved (u64) |
  | 176 | slot (u64) |

- Opcode 9 data: `destination_campaign_id` u64 LE (8 bytes) followed by `reason_sha256` (32 bytes, non-zero, else `EmptyHash`). Accounts, in order: payer (signer), validator (signer), consortium, campaign (writable), destination, closure (writable), system program.
- Opcode 10 has no data. Accounts: validator (signer), consortium, campaign (writable), destination (writable), closure (writable).
- Opcode 11 data: `evidence_sha256` (32 bytes). Accounts: auditor (signer), consortium, closure (writable).

- [ ] **Step 1: Implement `process_request_campaign_close`, `process_approve_campaign_close` and `process_freeze_campaign_close` in `closure.rs`.**
  - Follow the checks in the spec. The destination PDA must equal `["campaign", consortium, destination_id]`.
  - The request creates the closure, or reinitialises it in place only when its status is `CLOSE_FROZEN`. Any other existing status fails with `InvalidCloseStatus`.
  - Approve, at quorum: set the source `active` flag to 0, set the closure's amount and status, then move `lamports − rent_min(CAMPAIGN_SIZE)` by direct lamport mutation (both accounts are program-owned).
- [ ] **Step 2: Build.** Run `npm run solana:build`. Expected: it ends with `chainrelief.so` listed and no errors.

### Task 3: Solana client, validator endpoint and gateway endpoints (GREEN)

**Files:**
- Modify: `services/node/src/solanaClient.ts`
- Modify: `services/node/src/pbft.ts`
- Modify: `services/node/src/gateway.ts`
- Create: `services/node/src/closeVoters.ts`
- Create: `services/node/src/closeVoters.test.ts`
- Modify: `services/node/package.json` (devDependency `vitest`, script `"test": "vitest run"`)

**Interfaces:**
- Consumes: the Task 2 layout and opcodes, and the Task 1 HTTP contract.
- Produces, in `solanaClient.ts`:
  - `deriveClosurePda(programId, campaignPda): PublicKey`
  - `parseClosureAccount(pda, data, campaigns): ParsedClosure`, which resolves the campaign IDs from the campaign list
  - Bridge methods:
    - `requestCampaignClose(validator: Keypair, campaignId: number, destinationCampaignId: number, reason: string)`
    - `approveCampaignClose(validator: Keypair, campaignId: number, destinationCampaignId: number)`
    - `freezeCampaignClose(auditor: Keypair, campaignId: number, evidence: string)`

    Each returns `TxExecutionMetric` through `sendTracked` with the labels `RequestCampaignClose`, `ApproveCampaignClose` and `FreezeCampaignClose`.
  - `fetchAllOnChainState()` also returns `closures: ParsedClosure[]` (tag 5, at least 192 bytes).
- Produces, in `closeVoters.ts`: `pickCloseVoters(nodes: {index:number; online:boolean; mode:string}[], requesterIndex: number, quorum: number): number[]`. It returns the first `quorum` indices that are online, in `healthy` mode, and not the requester. If there are too few, it throws `Error('Only N validators can vote; 5 are needed')`.

- [ ] **Step 1: Write the failing `closeVoters.test.ts`:**
  - Excludes the requester.
  - Skips offline and byzantine nodes.
  - Throws `Only 4 validators can vote; 5 are needed` when 3 of 7 are unusable.
- [ ] **Step 2: Run it.** Run `cd services/node && npm test`. Expected: FAIL, because the module isn't found.
- [ ] **Step 3: Implement `pickCloseVoters` and the client methods and parser.**
- [ ] **Step 4: Add the validator endpoint.** `POST /solana/approve-close` with `{ campaignId, destinationCampaignId }` signs with the node keypair. A byzantine node returns 403, the same way `/solana/approve-proposal` does.
- [ ] **Step 5: Add the gateway endpoints.**
  - Close request:
    - Find the requester's keypair in `validatorKeypairs` by peer ID (unknown → 400).
    - Run the PBFT round `CAMPAIGN_CLOSE_REQUESTED` with `{ campaignId, destinationCampaignId, requester, reasonSha256 }`.
    - Respond with the fresh closure from `pollSolanaState()`.
  - Close consensus:
    - Run the PBFT round `CAMPAIGN_CLOSE_APPROVAL`.
    - Choose voters with `pickCloseVoters`, using the snapshot node list and the closure's requester index.
    - POST to each voter's `/solana/approve-close`.
    - Then run PBFT `CAMPAIGN_CLOSED` with `{ campaignId, destinationCampaignId, amountMoved }`.
  - Close freeze: `bpkKeypair` signs, then PBFT `CAMPAIGN_CLOSE_FROZEN`.
  - In every case, attach the last Solana signature to the PBFT block, as the proposal endpoints do.
- [ ] **Step 6: Run the unit tests.** Run `cd services/node && npm test`. Expected: PASS.
- [ ] **Step 7: Rebuild and run the end-to-end tests.**
  - Run `docker compose up -d --build`, wait for the services to be healthy, then run `npm run test:close`.
    - Expected: `ALL CLOSE-CAMPAIGN TESTS PASSED`.
  - Then run `npm test`.
    - Expected: `ALL 8 END-TO-END & SECURITY TESTS PASSED 100%!`

### Task 4: Dashboard helpers

**Files:**
- Create: `web/src/lib/campaigns.ts`
- Create: `web/src/lib/campaigns.test.ts`
- Modify: `web/src/lib/format.ts` (`CONTRACT_ERRORS` 6017–6019, plus `codeToText`/`eventSentence` cases for the four new event types)
- Modify: `web/src/lib/format.test.ts`

**Interfaces:**
- Produces:
  - `campaignState(c, closures): { tone: Tone; label: string; closure?: any }`. Labels: `Active`, `Closing: n of 5 votes`, `Close frozen by BPK`, `Closed`.
  - `activeCampaigns(campaigns): any[]`
  - `closeDestinations(campaigns, sourceId): any[]` returns the active campaigns other than the source.
  - `receivedFromClosures(campaignPda, closures): number` sums `amountMoved` over `CLOSED` closures whose destination is this campaign.

- [ ] **Step 1: Write the failing tests.**
  - Each label for its closure status.
  - `activeCampaigns` drops inactive campaigns.
  - `closeDestinations` excludes the source and closed campaigns.
  - `receivedFromClosures` sums two closures and ignores `VOTING` ones.
  - `friendlyError('custom program error: 0x1781')` contains `error 6017` and "closed".
  - `eventSentence` of `CAMPAIGN_CLOSED` reads `Campaign 3 closed; 0.50 SOL moved to campaign 4`.
- [ ] **Step 2: Run them.** Run `cd web && npm test`. Expected: FAIL.
- [ ] **Step 3: Implement the helpers and the format additions.** Error copy:
  - 6017: `this campaign is closed`
  - 6018: `the receiving campaign must be a different, active campaign`
  - 6019: `this campaign already has a close request in progress or is closed`
- [ ] **Step 4: Run the tests again.** Run `cd web && npm test`. Expected: PASS, 63 plus the new tests.

### Task 5: Dashboard UI

**Files:**
- Modify: `web/src/pages/Campaigns.tsx`, `web/src/pages/Donations.tsx` and `web/src/pages/Proposals.tsx` (selectors use `activeCampaigns`)
- Create: `web/src/components/CloseCampaignDialog.tsx`

**Interfaces:**
- Consumes: the Task 4 helpers, the Task 1 HTTP contract, `FormDialog`, `StatusDot`, the Radix dropdown pattern from `NodeMenu.tsx`, and `runAction`.

- [ ] **Step 1: Campaigns table.**
  - Add a **Status** column using `StatusDot` and `campaignState`.
  - Add a row action menu (`MoreHorizontal` trigger) with these items:
    - **Close campaign…** for active campaigns with no closure in `VOTING`
    - **Collect votes** and **Freeze close** while the closure is `VOTING`
  - Add a "Show closed campaigns" checkbox, off by default.
  - A closed row's name cell adds `muted` text: `Moved X SOL to campaign N`.
  - A row that received money adds: `Includes X SOL from closed campaigns`.
- [ ] **Step 2: `CloseCampaignDialog`.**
  - Fields:
    - **Requested by:** the online validators. BNPB is pre-selected.
    - **Move leftover SOL to:** `closeDestinations`. If the list is empty, the dialog shows `Create another campaign first; the leftover SOL needs somewhere to go.` and submit is disabled.
    - **Reason:** required text.
  - The summary line reads `X SOL will move. 5 of 7 validators must approve; the requester cannot vote.`
  - Submit label `Request close`. Success toast `Close requested for campaign N`.
- [ ] **Step 3: Collect votes and freeze.**
  - **Collect votes** calls `/close/consensus`; the success toast reads `Campaign N closed; X SOL moved to campaign M`.
  - **Freeze close** opens a `FormDialog` with an evidence field and calls `/close/freeze`; the success toast reads `Close frozen by BPK`.
- [ ] **Step 4: Verify.** Run `cd web && npm test && npm run build`. Expected: all pass and the build succeeds.
  - Then rebuild `web-ui` (`docker compose up -d --build web-ui`).
  - Walk through request, collect votes and freeze in the browser.
  - Take screenshots of Campaigns in light and dark at 1440px and 1024px with the scratchpad `shot.sh`.

### Task 6: Final verification

- [ ] **Step 1: Run every suite on a fresh stack.** Run `docker compose up -d --build`, then `npm test`, `npm run test:close`, `cd services/node && npm test` and `cd web && npm test`.
  - Expected: all pass. Report each result line.
- [ ] **Step 2: Copy scan.** Grep `web/src` for `Boss|AF3|SINTA`. Expected: no user-visible matches.
- [ ] **Step 3: Report to the user and ask for commit approval.** Suggest the message `feat: close campaigns by 5-of-7 vote and move leftover SOL`.
