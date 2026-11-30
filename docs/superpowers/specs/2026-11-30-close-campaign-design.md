# Close campaign — design

Date: 2026-11-30
Status: approved 2026-11-30
Builds on: `docs/superpowers/specs/2026-11-29-dashboard-redesign-design.md`
Related: `docs/superpowers/specs/2026-11-30-metamask-sepolia-design.md`

## Intent

A disaster campaign eventually ends. Today a campaign stays open forever, and nothing can be done with SOL left in its escrow. The project needs a way to end a campaign that keeps ChainRelief's promises: nothing is ever erased, and no money moves without the 5-of-7 validator vote.

## Goals

- Any validator can request that a campaign be closed. The request names another active campaign to receive the leftover SOL.
- The close takes effect only after 5 of 7 validators approve. The requesting validator cannot vote on its own request.
- The BPK auditor can freeze a close request, the same way they freeze proposals.
- When the vote passes, the leftover SOL moves into the receiving campaign's escrow, and the closed campaign stops accepting donations, proposals and proposal votes.
- Every step is recorded in the PBFT ledger and shown in the dashboard.
- Closed campaigns stay visible with a "Closed" status, never deleted.

## Non-goals

- Deleting campaigns, or closing Solana accounts.
- Refunding donors. Most donations are relayed by the gateway's key, so the contract does not know the real donors.
- Paying leftover SOL to the vendor.
- Reopening a closed campaign.

## Anti-goals

- A close that moves money without the 5-of-7 vote.
- A closed campaign that still pays out a pending proposal.
- Donor totals that count moved SOL as new donations.

## Approaches considered

- **Separate closure account with its own vote (chosen).** It follows the proposal pattern the contract already uses: a program account with an approval bitmap and a status.
- **Reuse the proposal account with a "close" flag.** Rejected: proposals are bound to the NGO signer and the verified vendor. Overloading them would weaken the checks the security tests rely on.
- **Dashboard-only hiding.** Rejected: the dashboard would disagree with the ledger and the chain, which undermines the transparency story.

## Design

### Contract (`programs/chainrelief`)

New account `Closure`:
- `TAG_CLOSURE = 5`, PDA seeds `["closure", campaign]`.
- Fields: requester, destination campaign, reason hash, approval bitmap and count, status (`Voting`, `Closed`, `Frozen`), amount moved, slot.
- If a closure was frozen, a new request may reinitialise the same account. A `Voting` or `Closed` closure blocks new requests.

New instructions:
- **9 `RequestCampaignClose`.** Data: `destination_campaign_id` (8 bytes) and `reason_sha256` (32 bytes, non-zero).
  - The signer must be an active validator.
  - Both campaigns must be active, belong to the same consortium, and be different from each other.
  - Creates or reinitialises the closure in `Voting`.
- **10 `ApproveCampaignClose`.**
  - The signer must be an active validator other than the requester. Duplicate votes are rejected.
  - At quorum (5):
    - Re-check that the destination is still active.
    - Set the source campaign's active flag to 0.
    - Move `lamports − rent minimum` from the source to the destination escrow.
    - Record the amount moved in the closure and mark it `Closed` (checks, then effects, then the transfer).
  - Neither campaign's donated total changes.
- **11 `FreezeCampaignClose`.**
  - BPK auditor only, the same check as `FlagDispute`.
  - The closure must be in `Voting`. It moves to `Frozen` and stores the evidence hash.

Changes to existing instructions:
- `ApproveProposal` rejects proposals whose campaign is no longer active.
- `Donate` and `CreateProposal` already check the active flag.

New errors:
- `CampaignClosed = 6017`
- `InvalidCloseDestination = 6018`
- `InvalidCloseStatus = 6019`

### Validator nodes (`services/node/src/pbft.ts`)

- `POST /solana/approve-close` signs `ApproveCampaignClose` with the node's own key, like `/solana/approve-proposal`.
- A byzantine node refuses to vote.

### Gateway (`services/node/src/gateway.ts`, `solanaClient.ts`)

- `fetchAllOnChainState` also returns closures and each campaign's active flag.
- New endpoints:
  - `POST /api/campaigns/:id/close` takes `{ requesterNodeId, destinationCampaignId, reason }`. It signs `RequestCampaignClose` with the chosen validator's key, and the PBFT round records `CAMPAIGN_CLOSE_REQUESTED`.
  - `POST /api/campaigns/:id/close/consensus` asks the other validator containers to vote. The PBFT round records `CAMPAIGN_CLOSED` with the amount moved once quorum is reached.
  - `POST /api/campaigns/:id/close/freeze` takes `{ evidence }`. The BPK auditor signs, and the PBFT round records `CAMPAIGN_CLOSE_FROZEN`.

### Dashboard (`web/`)

- **Campaigns page**
  - A status column shows Active, "Closing: n of 5 votes", "Close frozen by BPK" or Closed.
  - Each row has a menu:
    - **Close campaign** opens a dialog. It shows the requesting validator, the receiving campaign (active campaigns only, excluding this one), the reason, and how much SOL will move.
    - **Collect votes** and **Freeze** appear while the closure is voting.
  - A "Show closed campaigns" toggle. Closed campaigns show where their SOL went, and receiving campaigns show "received from closed campaigns".
- **Donations and Proposals pages:** campaign selectors list only active campaigns.
- **Overview activity:** the three new events appear in plain words.
- **Errors:** `friendlyError` maps errors 6017–6019 to plain words.

### Interaction with the Sepolia design

- The Sepolia donation form lists only active campaigns.
- The Sepolia contract does not know about closures. If a Sepolia donation names a closed campaign, the gateway records it with a "campaign closed" flag, and the dashboard shows it that way.

### Testing

- New cases in `tests/security-and-pbft.test.mjs`:
  - A request naming the same campaign as its destination is rejected.
  - The requester's own vote is rejected.
  - After 5 votes the source campaign is inactive and the destination's escrow grew by the leftover amount.
  - Donations, proposals and proposal votes on the closed campaign are rejected.
  - The auditor can freeze a closure.
- Vitest covers the new pure helpers: closure status text, campaign filters and error mapping.

## Constraints

- The contract change needs `npm run solana:build` and a restart of `solana-svm`. The local chain starts fresh, so existing local campaigns are recreated by the bootstrap.
- Existing security and PBFT tests (8/8) and dashboard tests (63/63) must keep passing.
- Nothing is committed without approval.

## Left to the builder

- Exact byte layout of the closure account.
- Which validator the dashboard pre-selects as requester.
- Visual details of the status column, dialog and toggle, within the existing components.
