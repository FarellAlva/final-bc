# ChainRelief Dashboard Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-file neon dashboard in `web/` with a calm, Cloudflare-style sidebar dashboard (8 pages) that keeps every existing demo action and live update.

**Architecture:** Pure logic (formatting, status sentence, routing, chart bucketing, theme) lives in `web/src/lib/` and is unit-tested with Vitest. A `ClusterProvider` wraps the unchanged `useRealtimeCluster` hook so every page reads the same snapshot. A shell (sidebar, top bar, toasts) renders one page component per hash route; pages are thin views over the lib functions and `callApi`.

**Tech Stack:** React 19, Vite 6, TypeScript 5, Vitest 3, lucide-react, recharts, @radix-ui/react-dialog / react-dropdown-menu / react-toast, @fontsource/ibm-plex-sans + ibm-plex-mono.

**Spec:** `docs/superpowers/specs/2026-11-29-dashboard-redesign-design.md`

## Global Constraints

- Only `web/` changes. `web/src/hooks/useRealtimeCluster.ts` is not modified. No gateway, node, Solana or compose changes.
- No Tailwind, shadcn, styled component kits, or animation libraries.
- Fonts come from `@fontsource` (bundled); no CDN at runtime.
- Colours, type scale, radii exactly as spec 5.2. Mono font only for hashes, signatures and public keys.
- Copy: sentence case, English, Indonesian organisation and campaign names unchanged. Never use: ALL-CAPS labels, `→` in link/button text, `A · B · C` meta strings, emoji, the words "Boss", "AF3", "SINTA".
- Light theme default; `localStorage` access wrapped in try/catch.
- `prefers-reduced-motion: reduce` disables all transitions.
- Commits: only after the user has agreed to commits in this repo; otherwise skip the commit steps and leave changes in the working tree.

## Review Focus

1. **Gateway still booting (`snapshot === null`)**: every page renders an empty/loading state and never throws. Pinned by `computeStatus([], [])` test (Task 2) and the null-snapshot walk in Task 9.
2. **An action fails at the gateway** (e.g. vote on a frozen proposal): an error toast `"{Action} failed: {message}"` appears and buttons re-enable. Pinned by the `runAction` tests (Task 4).
3. **Empty data** (no campaigns, proposals, transactions): each page shows a sentence naming the next action instead of an empty table. Pinned by `txPerMinute([])` (Task 3) and Task 9 walk.
4. **Unknown event kind from the backend**: falls back to a readable sentence. Pinned by `eventSentence` fallback test (Task 1).
5. **`localStorage` unavailable** (private window): theme still applies, no crash. Pinned by `readTheme` test (Task 3).

---

### Task 1: Tooling and formatting library

**Files:**
- Modify: `web/package.json` (dependencies + `"test": "vitest run"`)
- Create: `web/src/lib/format.ts`
- Test: `web/src/lib/format.test.ts`

**Interfaces:**
- Produces:
  - `formatSol(lamports?: number): string` — two decimals + " SOL"; undefined → "0.00 SOL".
  - `shortHash(value?: string, head = 6, tail = 4): string` — `"2bMyvk…QZpv"`; undefined/empty → "—"; strings ≤ head+tail+1 returned unchanged.
  - `orgShortName(orgName?: string): string` — strips leading `"N. "` and a trailing `" (…)"`.
  - `SECTOR_NAMES: readonly string[]` = `['Government','Philanthropy','Auditor','Finance','Civil society']`.
  - `proposalStatus(status: number): { label: string; tone: 'ok' | 'warn' | 'bad' }` — table in spec 7a.
  - `eventSentence(ev: ClusterEvent): string`, with `interface ClusterEvent { id: string; kind: string; ts: string; orgName?: string; blockHash?: string; height?: number; signature?: string; reason?: string; scenario?: string; mode?: string; amountSol?: number; campaignId?: number; [k: string]: unknown }`.
  - `sha256HexBrowser(input: ArrayBuffer | string): Promise<string>` (moved unchanged from old `App.tsx`).

- [ ] **Step 1: Add dependencies.** Run `cd web && npm install lucide-react recharts @radix-ui/react-dialog @radix-ui/react-dropdown-menu @radix-ui/react-toast @fontsource/ibm-plex-sans @fontsource/ibm-plex-mono && npm install -D vitest`, then add script `"test": "vitest run"` to `web/package.json`. Expected: exit 0, and each package's peer range accepts React 19 (npm prints no ERESOLVE). If one doesn't, pin the newest version of that package that supports React 19.

- [ ] **Step 2: Write the failing tests** in `format.test.ts`:

```ts
expect(formatSol(1_400_000_000)).toBe('1.40 SOL');
expect(formatSol(undefined)).toBe('0.00 SOL');
expect(shortHash('2bMyvkbo1M2UzhS8o5hTHgL9iBmzJtVnxYP3HB5QQZpv')).toBe('2bMyvk…QZpv');
expect(shortHash(undefined)).toBe('—');
expect(shortHash('abc')).toBe('abc');
expect(orgShortName('4. BPK (Auditor)')).toBe('BPK');
expect(orgShortName('6. Bank BUMN')).toBe('Bank BUMN');
expect(orgShortName('7. Konsorsium NGO/PMI')).toBe('Konsorsium NGO/PMI');
expect(orgShortName(undefined)).toBe('');
expect(proposalStatus(0)).toEqual({ label: 'Waiting for votes', tone: 'warn' });
expect(proposalStatus(2)).toEqual({ label: 'Frozen by BPK', tone: 'bad' });
expect(proposalStatus(9)).toEqual({ label: 'Unknown', tone: 'warn' });
expect(eventSentence({ id: '1', kind: 'BLOCK_COMMITTED', ts: '', height: 5 })).toBe('Block 5 committed');
expect(eventSentence({ id: '2', kind: 'WATCHDOG_TAMPER_ALERT', ts: '', orgName: '4. BPK (Auditor)' })).toBe('Edited ledger detected on BPK');
expect(eventSentence({ id: '3', kind: 'SOME_NEW_THING', ts: '' })).toBe('Some new thing');
```

- [ ] **Step 3: Run** `cd web && npx vitest run src/lib/format.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 4: Implement `format.ts`.** `eventSentence` is a `switch` on `kind` covering every kind listed in spec 7a, using `orgShortName(ev.orgName)`, `ev.height`, `ev.amountSol`, `ev.campaignId`, `ev.reason`, `ev.scenario` when present (omit a clause when its field is missing); default case: lower-case, underscores → spaces, first letter upper-case. Before writing the switch, check the real payload fields with `grep -n "kind: '" services/node/src/*.ts` and use the field names actually sent.

- [ ] **Step 5: Run** the same command. Expected: PASS.

- [ ] **Step 6: Commit** `git add web/package.json web/src/lib/format.ts web/src/lib/format.test.ts && git commit -m "feat(web): formatting helpers and test setup"`.

---

### Task 2: Status sentence rules

**Files:**
- Create: `web/src/lib/status.ts`
- Test: `web/src/lib/status.test.ts`

**Interfaces:**
- Consumes: `orgShortName` (Task 1).
- Produces: `interface NodeView { nodeId: string; orgName: string; online: boolean; mode: 'healthy' | 'byzantine' | 'offline'; blockHeight: number; nodeIndex: number; sector: number; latencyMs?: number; isLeader?: boolean; view?: number; tipHash?: string; phase?: string }` and `computeStatus(nodes: NodeView[], tamperedNodeIds: string[]): StatusLine` where `interface StatusLine { tone: 'ok' | 'warn' | 'bad'; headline: string; detail: string; repairNodeId?: string }`.

- [ ] **Step 1: Write the failing tests** (helper `node(i, over)` builds a healthy online node with `orgName` from `['1. BNPB','2. Kemensos','3. BAZNAS','4. BPK (Auditor)','5. OJK','6. Bank BUMN','7. Konsorsium NGO/PMI']`, `blockHeight: 5`):

```ts
// rule 4
expect(computeStatus(all7, [])).toEqual({ tone: 'ok', headline: 'All 7 validators agree on block 5.', detail: 'The watchdog found no edited ledgers.' });
// rule 1 (also the null-snapshot case)
expect(computeStatus([], [])).toEqual({ tone: 'bad', headline: 'Only 0 of 7 validators are online.', detail: "The network can't approve anything until 5 are back." });
// rule 2 wins over rule 3; detail mentions the offline node and quorum
expect(computeStatus(withOffline6, ['val-3-bpk'])).toEqual({ tone: 'bad', headline: "BPK's ledger no longer matches the other validators.", detail: 'Konsorsium NGO/PMI is offline. 6 of 7 still reach quorum.', repairNodeId: 'val-3-bpk' });
// rule 2, nothing else wrong
expect(computeStatus(all7, ['val-3-bpk']).detail).toBe('The other 6 validators still agree.');
// rule 3, byzantine
expect(computeStatus(withByzantine1, [])).toEqual({ tone: 'warn', headline: '7 of 7 validators are online, quorum still holds.', detail: 'Kemensos is sending conflicting votes.' });
```

- [ ] **Step 2: Run** `npx vitest run src/lib/status.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `computeStatus`** per spec 5.4, first matching rule wins. "Online" = `online === true`. Block height in rule 4 = max `blockHeight` of online nodes. Several problem nodes in rule 2/3 details are joined as separate sentences in node order.
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): status sentence rules`.

---

### Task 3: Router, chart bucketing, theme

**Files:**
- Create: `web/src/lib/router.ts`, `web/src/lib/charts.ts`, `web/src/lib/theme.ts`
- Test: `web/src/lib/router.test.ts`, `web/src/lib/charts.test.ts`, `web/src/lib/theme.test.ts`

**Interfaces:**
- Produces:
  - `ROUTES = ['overview','validators','ledger','campaigns','donations','proposals','security','costs'] as const`; `type Route = typeof ROUTES[number]`; `parseHash(hash: string): Route`; `useRoute(): Route` (listens to `hashchange`); `navigate(route: Route): void` (sets `location.hash = '#/' + route`).
  - `txPerMinute(events: ClusterEvent[]): { minute: string; count: number }[]` — only events with a `signature`, bucketed by the `HH:MM` of `ts`, oldest first, empty minutes between first and last filled with 0.
  - `type ThemeMode = 'light' | 'dark' | 'system'`; `readTheme(): ThemeMode` (default `'light'`); `saveTheme(mode: ThemeMode): void`; `applyTheme(mode: ThemeMode): void` (sets/removes `data-theme` on `<html>`).

- [ ] **Step 1: Write the failing tests:**

```ts
expect(parseHash('#/proposals')).toBe('proposals');
expect(parseHash('')).toBe('overview');
expect(parseHash('#/nope')).toBe('overview');
expect(txPerMinute([])).toEqual([]);
expect(txPerMinute([
  { id: 'a', kind: 'DONATION_CONFIRMED', ts: '2026-11-29T14:01:10Z', signature: 's1' },
  { id: 'b', kind: 'BLOCK_COMMITTED',   ts: '2026-11-29T14:01:20Z' },
  { id: 'c', kind: 'SOLANA_VOTE_SIGNED', ts: '2026-11-29T14:03:05Z', signature: 's2' },
])).toEqual([{ minute: '14:01', count: 1 }, { minute: '14:02', count: 0 }, { minute: '14:03', count: 1 }]);
// theme: localStorage throwing
vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
expect(readTheme()).toBe('light');
expect(() => saveTheme('dark')).not.toThrow();
```

Bucket by UTC `HH:MM` so the test is timezone-independent; display uses the same string.

- [ ] **Step 2: Run** `npx vitest run src/lib`. Expected: the three new files FAIL.
- [ ] **Step 3: Implement** the three modules.
- [ ] **Step 4: Run** `npx vitest run`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(web): hash router, tx bucketing, theme storage`.

---

### Task 4: Shell, tokens, providers

**Files:**
- Create: `web/src/styles/tokens.css`, `web/src/styles/app.css`, `web/src/components/ClusterProvider.tsx`, `web/src/components/Toasts.tsx`, `web/src/components/Sidebar.tsx`, `web/src/components/TopBar.tsx`, `web/src/components/NetworkMenu.tsx`, `web/src/components/SettingsMenu.tsx`, `web/src/pages/*.tsx` (8 pages, each only `<PageHeader title=…/>` for now; Tasks 5–8 fill them)
- Modify: `web/src/App.tsx` (rewrite as shell), `web/src/main.tsx` (font + CSS imports), `web/index.html` (`lang="en"`, title `ChainRelief`)
- Delete: `web/src/styles.css`
- Test: `web/src/components/Toasts.test.ts`

**Interfaces:**
- Consumes: `useRealtimeCluster` (unchanged), `useRoute`/`navigate` (Task 3), theme functions (Task 3).
- Produces:
  - `ClusterProvider` and `useCluster(): { snapshot: Snapshot | null; wsConnected: boolean; beams: BeamPacket[]; callApi: (path: string, body?: unknown) => Promise<any>; refresh: () => Promise<void>; pollMs: number; setPollMs: (ms: number) => void }`. `Snapshot` is a loose interface in `ClusterProvider.tsx` with the fields listed in spec section 3 (`nodes: NodeView[]`, `events: ClusterEvent[]`, the rest `any`).
  - `interface Toast { tone: 'ok' | 'bad'; text: string }`.
  - `ToastProvider` and `useActions(): { busy: string | null; runAction: (action: string, fn: () => Promise<unknown>, success: string | ((result: any) => string)) => Promise<void> }`. While running, `busy === action`; on success a toast with `success`; on error a toast `"{action} failed: {error.message}"` (tone bad); `busy` returns to `null` in both cases.
  - `PageHeader({ title, context?, actions? })` and `Panel({ title, aside?, children })` exported from `web/src/components/Layout.tsx` (create in this task).
  - CSS classes used by every later task: `.panel`, `.panel-head`, `.table`, `.num` (right-aligned tabular cell), `.btn`, `.btn-primary`, `.btn-quiet`, `.dot` + `.dot-ok|-warn|-bad|-off`, `.mono`, `.muted`, `.empty`, `.field`, `.strip`.

- [ ] **Step 1: Write the failing test** for `runAction` (export the pure core as `createActionRunner(push: (t: Toast) => void, setBusy: (s: string | null) => void)` from `Toasts.tsx` so it is testable without React):

```ts
const toasts: Toast[] = []; const busy: (string | null)[] = [];
const run = createActionRunner((t) => toasts.push(t), (b) => busy.push(b));
await run('Freeze proposal', async () => { throw new Error('Proposal is not in voting'); }, 'Proposal frozen');
expect(toasts[0]).toEqual({ tone: 'bad', text: 'Freeze proposal failed: Proposal is not in voting' });
expect(busy).toEqual(['Freeze proposal', null]);
await run('Record donation', async () => ({ id: 3 }), (r) => `Donation ${r.id} recorded`);
expect(toasts[1]).toEqual({ tone: 'ok', text: 'Donation 3 recorded' });
```

- [ ] **Step 2: Run** `npx vitest run src/components/Toasts.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `Toasts.tsx` (Radix Toast, bottom-right, 5 s duration) and the providers, then the shell: `tokens.css` holds spec 5.2 exactly (light on `:root`, dark under `[data-theme="dark"]` and under `@media (prefers-color-scheme: dark)` for `system`); `app.css` builds the layout of spec 5.3 at 212px sidebar / 50px top bar / max 1280px content. Sidebar groups and labels exactly: Overview, Validators, Ledger; **Funds**: Campaigns, Donations, Proposals; **Audit**: Security tests, Transaction costs; counts = validators 7, campaigns length, proposals with status 0. NetworkMenu shows RPC URL, slot, devnet reachability and deployer `shortHash`, and switches with `callApi('/api/cluster/switch-rpc', { rpcUrl })` using `http://solana-svm:8899` and `https://api.devnet.solana.com`. SettingsMenu: Theme (Light / Dark / System) and Update speed (0.25 s / 0.5 s / 1.5 s → `setPollMs(250|500|1500)`). TopBar wallet button: move `connectBrowserWallet` from old `App.tsx`, wallet pubkey kept in `ClusterProvider` state as `wallet: string | null` + `setWallet`. Below 900px the sidebar becomes an overlay toggled by a menu button.
- [ ] **Step 4: Run** `npx vitest run && npm run build`. Expected: tests PASS, build exits 0.
- [ ] **Step 5: Look.** `npm run dev`, open http://localhost:3000 with the Docker stack running (gateway on :4000). Expected: sidebar, top bar, Live indicator green, theme and network menus open, hash links switch pages.
- [ ] **Step 6: Commit** `feat(web): dashboard shell, tokens and providers`.

---

### Task 5: Overview page and shared status components

**Files:**
- Create: `web/src/components/StatusLine.tsx`, `web/src/components/SummaryStrip.tsx`, `web/src/components/StatusDot.tsx`, `web/src/components/ValidatorTable.tsx`, `web/src/components/ActivityList.tsx`, `web/src/components/TxChart.tsx`
- Modify: `web/src/pages/Overview.tsx`

**Interfaces:**
- Consumes: `computeStatus`, `formatSol`, `proposalStatus`, `eventSentence`, `txPerMinute`, `orgShortName`, `SECTOR_NAMES`, `useCluster`, `useActions`, `PageHeader`, `Panel`.
- Produces: `<StatusLine nodes tamperedNodeIds />` (renders the Repair button itself via `runAction('Repair ' + name, () => callApi('/api/nodes/' + id + '/repair', {}), name + ' repaired from quorum')`); `<StatusDot tone label />`; `<ValidatorTable nodes tamperedNodeIds withActions={boolean} onOpenLedger?(nodeId) />`; `<ActivityList events limit />` (skips `PBFT_PACKET`); `<TxChart events />`.

- [ ] **Step 1: Build Overview** per spec 5.5: header context = first campaign's title and location ("Donations for Campaign #1, {title}") or "No campaigns yet" ; actions "Record donation" (navigates to `donations`) and "New proposal" (navigates to `proposals` and opens its dialog via `#/proposals?new`; extend `parseHash` to ignore the query part and add test `parseHash('#/proposals?new') === 'proposals'` in `router.test.ts`); StatusLine; SummaryStrip four cells as spec 5.5 (Paid to vendors from status 1 or 3); ValidatorTable without actions; TxChart (empty → `.empty` "No transactions yet. Record a donation to see one here."); ActivityList limit 6 with "View ledger" link. Motion (spec 5.7): StatusLine and StatusDot cross-fade colour/text over 150ms when they change; nothing animates on page load.
- [ ] **Step 2: Run** `npx vitest run && npm run build`. Expected: PASS, exit 0.
- [ ] **Step 3: Look** with the stack running; then in a second terminal run `curl -X POST localhost:4000/api/nodes/val-3-bpk/tamper -H 'content-type: application/json' -d '{}'`. Expected: status line turns red with "BPK's ledger no longer matches the other validators." and a working "Repair BPK from quorum" button.
- [ ] **Step 4: Commit** `feat(web): overview page`.

---

### Task 6: Validators and Ledger pages

**Files:**
- Create: `web/src/components/ConsensusRing.tsx`, `web/src/components/LedgerDialog.tsx`, `web/src/components/NodeMenu.tsx`
- Modify: `web/src/pages/Validators.tsx`, `web/src/pages/Ledger.tsx`

**Interfaces:**
- Consumes: Task 5 components, `beams` from `useCluster`.
- Produces: `<LedgerDialog nodeId={string | null} onClose />` (Radix Dialog; reads `snapshot.ledgers[nodeId]`; shows "Hash chain valid" / "Hash chain broken: {reason}", block count, blocks JSON in `.mono`; offline → "This validator is offline, so its ledger can't be read."); `<NodeMenu node tampered />` (Radix dropdown: View ledger, Stop / Start, Make Byzantine / Heal, Edit ledger / Repair — same endpoints and bodies as old `App.tsx` lines 506–557).

- [ ] **Step 1: Validators page:** StatusLine; ConsensusRing (7 nodes around escrow total, outline colour from StatusDot tone, leader in `--warn`, offline dashed `--faint`; each beam = 1.5px lines from source to the other nodes, colour `--accent` or `--bad` when `byzantine`, opacity fading over its remaining life; click a node opens LedgerDialog); ValidatorTable with actions; watchdog row last ("Watchdog (read-only)", status from `watchdog.audit`); "Consensus messages" panel listing the last 15 `PBFT_PACKET` events as "{Org} sent {step}".
- [ ] **Step 2: Ledger page:** "Ledgers compared by the watchdog" table (validator, block, tip hash `shortHash` in mono, verdict as StatusDot: Matches / Edited / Unreachable); "Committed blocks" table from `watchdog.replicaBlocks` newest first (block, view and leader, transaction type in sentence case, previous → current hash as two mono cells, signatures "n of 7" or "Genesis", Solana transaction link using the explorer URL logic from old `App.tsx` lines 788–799, link text = `shortHash(signature)`).
- [ ] **Step 3: Run** `npx vitest run && npm run build`. Expected: PASS, exit 0.
- [ ] **Step 4: Look:** stop a node, make one Byzantine, tamper and repair, open a ledger. Expected: ring, table and status line all update within a second; dialog shows the broken-chain reason while tampered.
- [ ] **Step 5: Commit** `feat(web): validators and ledger pages`.

---

### Task 7: Funds pages (Campaigns, Donations, Proposals)

**Files:**
- Create: `web/src/components/FormDialog.tsx`, `web/src/components/PhotoCheck.tsx`, `web/src/lib/phantom.ts`
- Modify: `web/src/pages/Campaigns.tsx`, `web/src/pages/Donations.tsx`, `web/src/pages/Proposals.tsx`

**Interfaces:**
- Consumes: `useActions`, `useCluster` (incl. `wallet`), `formatSol`, `proposalStatus`, `sha256HexBrowser`.
- Produces: `donateWithPhantom(args: { snapshot: Snapshot; wallet: string; campaignId: number; amountSol: number; alias: string }): Promise<string>` in `phantom.ts` (old `App.tsx` lines 143–184 moved as-is, returns the signature); `<FormDialog title submitLabel open onOpenChange onSubmit children />`.

- [ ] **Step 1: Campaigns:** table (number, title, location, target, held in escrow, thin neutral progress bar); empty → "No campaigns yet. Create one to start collecting donations."; "New campaign" FormDialog with defaults from old `App.tsx` lines 41–43; submit `runAction('Create campaign', () => callApi('/api/campaigns', …), r => 'Campaign ' + r.campaignId + ' created')`.
- [ ] **Step 2: Donations:** form (campaign select, amount, donor alias with hint "Stored only as a SHA-256 hash"), button "Record donation" → `/api/donate`, success "Donation recorded"; "Sign with Phantom" button only when `wallet` is set, using `donateWithPhantom`, success "Donation signed in Phantom"; recent donations list = `DONATION_CONFIRMED` events via ActivityList.
- [ ] **Step 3: Proposals:** table per spec 5.5 (votes "n of 5", status via `proposalStatus` + StatusDot, delivery proof "n of 3" + roles); row actions by status exactly as old `App.tsx` lines 1062–1129, labels "Run vote and pay", "Freeze (BPK)", "Attest as vendor", "Attest as NGO", "Attest as BPBD" (disabled once that role attested); separation-of-duties note under the header: "The proposer, the vendor and the validators are different accounts. Vendor wallet: {formatSol}"; "New proposal" FormDialog (defaults lines 49–51), opened automatically when the hash has `?new`; `PhotoCheck` panel "Check a delivery photo" (file → hash → verdict: "Matches the proof recorded on-chain.", "Doesn't match the proof recorded on-chain. The file may have been changed.", "No proof recorded for this proposal yet. This hash can be submitted as one.").
- [ ] **Step 4: Run** `npx vitest run && npm run build`. Expected: PASS, exit 0.
- [ ] **Step 5: Look:** create a campaign, donate, create a proposal, run vote and pay, attest twice, freeze a second proposal, try voting on the frozen one. Expected: each shows its toast; the failed vote shows "Run vote and pay failed: …" and buttons re-enable.
- [ ] **Step 6: Commit** `feat(web): campaigns, donations and proposals pages`.

---

### Task 8: Audit pages (Security tests, Transaction costs)

**Files:**
- Modify: `web/src/pages/SecurityTests.tsx`, `web/src/pages/TxCosts.tsx`
- Create: `web/src/lib/markdown.ts`
- Test: `web/src/lib/markdown.test.ts`

**Interfaces:**
- Produces: `metricsMarkdown(metrics: Metric[]): string` with `interface Metric { opcode: string; slot: number; feeLamports: number; latencyMs: number; signature: string; explorerUrl?: string }`.

- [ ] **Step 1: Write the failing test:** for one metric `{ opcode: 'Donate', slot: 42, feeLamports: 5000, latencyMs: 410, signature: '3RDPSDW8JFaZ3TtrEYMrNdm7Wk1Zz9Zf' }` the output's lines are exactly
  `| No | Instruction | Slot | Fee (lamports) | Confirmation latency (ms) | Signature |`,
  `| :-: | :--- | :-: | --: | --: | :--- |`,
  ``| 1 | `Donate` | 42 | 5000 | 410 ms | `3RDPSDW8JF…9Zf` |`` (signature via `shortHash(sig, 10, 3)`), and at most 15 rows.
- [ ] **Step 2: Run** `npx vitest run src/lib/markdown.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `metricsMarkdown`, then the pages. Security tests: three rows, each a title, one sentence, "Run test": "Too many validators from one sector" — "Registers a third government validator; the contract must reject it." → `/api/security/test-sector-collusion`; "NGO acting as its own vendor" — "Submits a proposal where the NGO is also the vendor; the contract must reject it." → `/api/security/test-conflict-of-interest`; "Replacing a compromised key" — "Rotates a leaked validator key with 5 of 7 approvals." → `/api/security/test-key-rotation`. Results panel lists `securityReports` (scenario in sentence case, latency, rejection reason or signatures in mono). Transaction costs: two recharts bar charts (latency ms, fee lamports by instruction, last 15 metrics), the metrics table, button "Copy as Markdown table" → clipboard, toast "Markdown table copied".
- [ ] **Step 4: Run** `npx vitest run && npm run build`. Expected: PASS, exit 0.
- [ ] **Step 5: Commit** `feat(web): security tests and transaction costs pages`.

---

### Task 9: Cleanup, Docker build, end-to-end check

**Files:**
- Modify: remove any leftover code from the old `App.tsx`; remove `beams`/wiretap code paths not used by Task 6.

- [ ] **Step 1: Forbidden-copy scan.** Run `grep -rniE "boss|af3|sinta|→|👑|⏳| · " web/src web/index.html`. Expected: no matches (the `·` check is a space-dot-space meta string).
- [ ] **Step 2: Null-snapshot walk.** Stop the gateway (`docker stop cr-realtime-gateway`), run `npm run dev`, open every page. Expected: no console errors; status line "Only 0 of 7 validators are online."; empty states shown. Then `docker start cr-realtime-gateway`.
- [ ] **Step 3: Docker build.** `docker compose up -d --build web-ui`. Expected: build exits 0, `cr-web-ui` becomes `(healthy)`, http://localhost:3000 serves the new dashboard.
- [ ] **Step 4: End-to-end test.** From the repo root `npm test`. Expected: `ALL 8 END-TO-END & SECURITY TESTS PASSED 100%!`.
- [ ] **Step 5: Screenshots** of Overview (normal and tampered), Validators, Proposals, in light and dark, at 1440px and 1024px wide. Compare against spec section 2 anti-goals and the approved mockup; fix anything that reads as templated.
- [ ] **Step 6: Commit** `chore(web): remove old dashboard code`.
