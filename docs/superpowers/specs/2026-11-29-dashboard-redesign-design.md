# ChainRelief dashboard redesign

Date: 2026-11-29
Status: ready for approval
Scope: `web/` only (the React app served by `cr-web-ui` on port 3000). No changes to the gateway, validators, Solana program or Docker topology.

## 1. Intent

The current dashboard (`web/src/App.tsx`, one 1,314-line component, plus `web/src/styles.css`) works, but it reads as machine-generated: ALL-CAPS jargon titles, neon cyan on near-black, ten status pills in the header, emoji markers, long mixed-language headings, everything visible at once.

It will be **presented to lecturers and examiners**, usually on a projector, with the student driving the demo. The redesign should look like a calm, real operations tool — inspired by the Cloudflare dashboard's structure (sidebar, one page per area, slim top bar, plain tables) — so that:

- an examiner can tell the state of the network from across the room;
- every demo action (stop a node, tamper a ledger, reach 5/7 quorum, freeze a proposal) produces a change that is obvious without pointing at it;
- technical proof (hashes, signatures, ledgers) is one click away when an examiner asks for it, not on the main screen.

The approved visual reference is the brainstorming mockup `layout-v2.html` (stored in `.superpowers/brainstorm/1843-1795955720/content/`).

## 2. Goals, non-goals, anti-goals

**Goals**
- Sidebar + page layout matching the approved mockup.
- Every feature of the current UI kept and reachable (inventory in section 6).
- Readable on a projector: 13.5px+ body, high contrast, few elements per screen.
- Light theme by default, dark theme available.
- Plain English copy in sentence case; Indonesian organisation and campaign names unchanged.

**Non-goals**
- No backend or API changes. `useRealtimeCluster` and every endpoint stay as they are.
- No new features beyond what the current UI does (no real search, no auth, no user accounts).
- No mobile-first design; it must not break at narrow widths, but desktop/projector is the target.

**Anti-goals** (would make this a failure even if it works)
- Looking like a generic SaaS/AI template: rows of identical rounded stat cards, coloured pill badges everywhere, gradients, glow, `→` on links, `A · B · C` meta strings, ALL-CAPS labels, monospace for labels, emoji.
- Losing any demo action the student relies on, or the live updates.
- Copying Cloudflare's branding (orange, logo, wording). Structure is the inspiration, not the brand.

## 3. Constraints

- React 19 + Vite 6 + TypeScript, built inside `node:24-alpine` by `web/Dockerfile` (`npm install` with no lockfile, then `npm run build`, served by `serve -s dist`).
- Must build and run offline once dependencies are installed: fonts are bundled (`@fontsource`), no CDN at runtime.
- Data arrives through `useRealtimeCluster(pollMs)` → `{ wsConnected, tickCount, snapshot, beams, callApi, refresh }`. Snapshot shape is the gateway's `/api/snapshot` (rpcUrl, programId, deployerPubkey, actors, nodes, ledgers, watchdog, onChain, metrics, events, securityReports).
- `serve -s` falls back to `index.html`, but hash routing is used so no server config is needed.
- The end-to-end test (`npm test` at repo root) talks to the gateway only, so it is unaffected; it should still pass after the redesign.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Restyle in place inside the single `App.tsx` | Fewest files, but the file roughly doubles and stays hard to change |
| **B** | **Split into page components + hand-written hash routing + one CSS token file, plus a few unstyled/neutral libraries** | **Chosen.** Mirrors the mockup 1:1, keeps the data layer untouched, small dependency footprint |
| C | Adopt a styled UI kit (Tailwind + shadcn) | Fastest to assemble, but adds the most weight and is the most common source of the templated look being removed |

The student chose B and asked that libraries be used where they improve the visuals.

## 5. Decided design

### 5.1 Libraries
- `lucide-react` — line icons in the sidebar, buttons and status rows (16px, 1.75 stroke).
- `recharts` — the Overview transactions chart and the Transaction costs charts.
- `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-toast` — ledger inspector and forms in dialogs, network/settings menus, action results. Styled with our tokens only.
- `@fontsource/ibm-plex-sans` (400, 500, 600) and `@fontsource/ibm-plex-mono` (400).
- Not used: Tailwind, shadcn, any component library with its own visual theme, animation libraries.

### 5.2 Tokens (from the approved mockup)

| Token | Light | Dark |
|---|---|---|
| `--bg` page | `#f4f5f3` | `#121513` |
| `--panel` surfaces | `#ffffff` | `#1a1e1c` |
| `--sidebar` | `#fafbfa` | `#161a18` |
| `--line` borders | `#dcdfdb` | `#2c322f` |
| `--line-soft` row dividers | `#ebedea` | `#232826` |
| `--ink` text | `#1c201e` | `#e6e9e7` |
| `--muted` secondary text | `#5f6762` | `#9aa39e` |
| `--faint` timestamps, hints | `#8a918c` | `#727a75` |
| `--accent` buttons, links, selection | `#1f4fa0` | `#7aa2ef` |
| `--ok` healthy | `#2f7d4f` | `#5cc28a` |
| `--bad` problems | `#b4372f` | `#f07a70` |
| `--bad-bg` problem banner | `#fbefed` | `#2a1917` |
| `--warn` leader marker, pending | `#9a6a14` | `#e0b45a` |

- Type: IBM Plex Sans for everything; IBM Plex Mono **only** for real data values (hashes, signatures, public keys), never labels. Tabular numerals on.
- Scale: page title 22/600, section title 14/600, body 13.5/400, secondary 12.5, summary numbers 20/500.
- Radius: 5px panels, 4px buttons/inputs, 50% only for status dots. No shadows except on dialogs/menus (one soft shadow).
- Colour is used for meaning only: green dot = healthy, red = problem, amber text = leader/pending. Everything else neutral.
- Theme: `data-theme` on `<html>` (`light` default, `dark`, `system`), saved in `localStorage` (wrapped in try/catch).

### 5.3 Layout shell
```
┌────────────┬──────────────────────────────────────────────────┐
│ ChainRelief│ Page title                    ● Live  ⚙  Wallet │  top bar 50px
│ [Network ▾]│──────────────────────────────────────────────────│
│ Overview   │ H1 + one-line context            [secondary][primary]
│ Validators │ ┌ status sentence ─────────────────────────────┐ │
│ Ledger     │ └──────────────────────────────────────────────┘ │
│ Funds      │  page content (panels, tables, charts)           │
│  Campaigns │                                                  │
│  Donations │                                                  │
│  Proposals │                                                  │
│ Audit      │                                                  │
│  Security  │                                                  │
│  Tx costs  │                                                  │
│ program id │                                                  │
└────────────┴──────────────────────────────────────────────────┘
```
- Sidebar 212px: wordmark (simple hexagon-cross mark + "ChainRelief"), network switcher, nav groups (ungrouped, **Funds**, **Audit**), counts where meaningful (validators 7, campaigns n, proposals waiting n), program id at the bottom.
- Network switcher (dropdown): "Local network" ↔ "Solana devnet"; calls `/api/cluster/switch-rpc` with the same URLs as today.
- Top bar: current page name, live indicator ("Live" with green dot / "Reconnecting" with red dot, from `wsConnected`), settings menu (theme; update speed 0.25 s / 0.5 s / 1.5 s), wallet button (Phantom/Solflare, same logic as today).
- Content max width ~1280px, left-aligned, 24px padding.
- Below 900px the sidebar collapses behind a menu button; tables scroll horizontally.

### 5.4 The status sentence (the one memorable element)
Shown at the top of Overview and Validators. One bold sentence + one plain follow-up + right side either "checked N s ago" or the fix button. Rules, first match wins:

1. Fewer than 5 validators online → red: "**Only N of 7 validators are online.** The network can't approve anything until 5 are back." Button: none.
2. Any tampered ledger → red: "**{Org}'s ledger no longer matches the other validators.**" + offline/byzantine note if any. Button: "Repair {Org} from quorum".
3. Any byzantine or offline node (quorum still met) → amber: "**{N} of 7 validators are online, quorum still holds.** {Org} is offline / sending conflicting votes."
4. Otherwise → green: "**All 7 validators agree on block {h}.** The watchdog found no edited ledgers."

### 5.5 Pages

**Overview** — header actions "Record donation" and "New proposal" (open the same dialogs as on their pages). Status sentence. Summary strip (one panel, four divided cells): Validators online (n of 7, 5 needed) · Held in escrow (SOL across campaigns) · Paid to vendors (sum of `amountLamports` of proposals with status 1 or 3) · Waiting for votes (proposals with status 0). Validators table (organisation, sector, status, block, response time; leader marked in amber text). Transactions chart (recharts line, transactions per minute, bucketed from the `ts` of events that carry a `signature`; the gateway keeps only the last 60 events, so the chart covers whatever window those span and has no time-range select). Recent activity (last 6 events as sentences, time on the right, link to Ledger).

**Validators** — status sentence. Consensus ring (a calm version of today's SVG: 7 nodes around the escrow total, status-coloured outlines, PBFT `beams` drawn as thin 1.5px lines that fade out, no dashed neon). Table of all 7 + watchdog with actions per row in a "⋯" dropdown: View ledger, Stop/Start, Make Byzantine/Heal, Edit ledger (tamper)/Repair. Consensus messages: live list of PBFT packet/vote events.

**Ledger** — watchdog comparison table (per node: height, tip hash, watchdog verdict). Committed blocks table (block, view/leader, transaction type, prev → hash, signatures n/7, Solana transaction link to explorer, same URL logic as today). Ledger inspector dialog (opened from here and from Validators): integrity verdict + block count + JSON of the node's blocks in Plex Mono.

**Campaigns** — table of campaigns (id, title, location, target, held in escrow, progress bar thin and neutral). Primary action "New campaign" → dialog with title, location, target SOL (same defaults as today).

**Donations** — "Record donation" form (campaign, amount, donor alias hashed) with the instant demo path; "Sign with Phantom" appears when a wallet is connected (same transaction-building code as today). Recent donations list from events.

**Proposals** — table (campaign/proposal id, description + amount, votes n/5, status as dot + word, delivery proof n/3 with roles, actions). Actions by status exactly as today: pending → "Run vote and pay" / "Freeze (BPK)"; approved/paid → "Attest as vendor / NGO / BPBD". Primary action "New proposal" → dialog. Separation-of-duties note (proposer ≠ vendor ≠ validator, vendor balance). "Check a delivery photo" panel: file picker → SHA-256 computed in the browser → compared with the proposal's on-chain proof, verdict in plain words (match / doesn't match / ready to anchor).

**Security tests** — three rows, each with what the test proves in one sentence and a "Run test" button: sector collusion (more than 2 validators per sector), conflict of interest (NGO as vendor), compromised key rotation (5/7). Results list underneath (scenario, latency, rejection reason or signatures).

**Transaction costs** — two small charts (latency ms and fee lamports per instruction) and the metrics table (instruction, slot, fee, latency, signature link). "Copy as Markdown table" button (same output as today).

### 5.6 Copy
- Sentence case everywhere, plain verbs. Buttons say exactly what happens ("Run vote and pay", "Repair BPK from quorum", "Copy as Markdown table").
- Event kinds from the gateway are mapped to sentences (e.g. `PBFT_COMMITTED` → "Block 5 committed with 7 signatures"; `LEDGER_TAMPER_DETECTED` → "Edited ledger detected on BPK"). Unmapped kinds fall back to the kind lower-cased with underscores replaced by spaces, first letter capitalised.
- Results appear as toasts: success uses the action's own verb ("Donation recorded", "Proposal 2 frozen"); errors state what failed and the gateway's message, no apologies.
- Technical terms stay visible where they belong (PBFT, quorum 5/7, SHA-256, escrow PDA) but are not used as decoration in headings.
- The course labels "Boss 1–3", "AF3" and "SINTA" (including "SINTA Opsi C") are **removed from the UI entirely**: headings, descriptions, buttons and toasts. Decided by the student. The Markdown benchmark export keeps its table but no SINTA wording in the toast.
- `<html lang="en">`, title "ChainRelief".

### 5.7 Motion
- Only in response to data or actions: a row's status dot and the status sentence cross-fade (150ms) when state changes; dialogs/menus open with a short fade/scale; PBFT beams fade over their 950ms life.
- No entrance animations on page load or scroll. `prefers-reduced-motion` turns all of it off.

## 6. Feature inventory (current UI → new home)

| Current feature | New location |
|---|---|
| WS live indicator, tick count | Top bar "Live" indicator (tick count dropped) |
| Poll interval select | Settings menu → Update speed |
| Theme select | Settings menu → Theme |
| Active RPC / SVM slot / devnet probe / deployer | Network switcher dropdown (shows RPC, slot, devnet reachability, deployer short key) |
| Switch to Docker SVM / Devnet buttons | Network switcher |
| Connect Phantom/Solflare | Top bar wallet button |
| Busy message + toast | Button loading state + Radix toast |
| Topology ring + PBFT beams | Validators page |
| Node cards with Ledger / Byzantine / Stop / Tamper / Repair | Validators table row menu |
| P2P wiretap stream | Validators → Consensus messages; Overview → Recent activity |
| Watchdog node matrix | Ledger page |
| Committed block chain with Solana links | Ledger page |
| Create campaign form | Campaigns → New campaign dialog |
| Donate form + Phantom donate | Donations page (+ Overview shortcut) |
| NGO proposal form | Proposals → New proposal dialog (+ Overview shortcut) |
| SHA-256 photo checker | Proposals → Check a delivery photo |
| Proposals table with consensus / freeze / attest | Proposals page |
| Security attack buttons + reports | Security tests page |
| Metrics table + copy Markdown | Transaction costs page |
| Ledger inspector dialog | Radix dialog, opened from Validators and Ledger |

## 7. File structure (proposed)
```
web/src/
  main.tsx                 fonts + styles import, <App/>
  App.tsx                  shell: sidebar, top bar, router outlet, toast + dialog providers
  router.ts                tiny hash router (useRoute, navigate)
  styles/tokens.css        section 5.2 tokens + themes
  styles/app.css           shell, panels, tables, forms, buttons
  hooks/useRealtimeCluster.ts   unchanged
  lib/format.ts            formatSol, shortHash, sha256HexBrowser, event → sentence
  lib/status.ts            status-sentence rules (5.4)
  components/              Sidebar, TopBar, StatusLine, SummaryStrip, StatusDot, LedgerDialog, NetworkMenu, SettingsMenu, ConsensusRing, Toasts
  pages/                   Overview, Validators, Ledger, Campaigns, Donations, Proposals, SecurityTests, TxCosts
```

## 7a. Reference data (from the backend, so the builder doesn't have to dig)

Proposal status (`PROPOSAL_STATUS_NAMES` in `services/node/src/solanaClient.ts`) and the words shown for each:

| status | statusName | Shown as | Dot |
|---|---|---|---|
| 0 | VOTING | Waiting for votes | amber |
| 1 | DISBURSED_TO_VENDOR | Paid to vendor | green |
| 2 | FROZEN_BY_AUDITOR | Frozen by BPK | red |
| 3 | DELIVERY_FINALIZED | Delivered | green |

Event kinds the gateway and nodes emit (map each to a sentence per 5.6): `PBFT_PACKET` (consensus feed only, not Recent activity), `BLOCK_COMMITTED`, `VIEW_CHANGE`, `PBFT_VIEW_CHANGE_TRIGGERED`, `BYZANTINE_REJECTED`, `NODE_MODE_CHANGED`, `LEDGER_TAMPER_INJECTED`, `WATCHDOG_TAMPER_ALERT`, `LEDGER_REPAIRED_FROM_QUORUM`, `DONATION_CONFIRMED`, `CAMPAIGN_CREATED_ONCHAIN`, `SOLANA_CONSORTIUM_INITIALIZED`, `SOLANA_VOTE_SIGNED`, `SECURITY_ATTACK_MITIGATED`, `SECURITY_CRL_ROTATED`.

## 7b. Calls made while writing this up (check these)
- The mockup's top-bar search box is **dropped**: there is nothing real for it to search (non-goal), and a fake control would undercut the "real tool" feel.
- The Overview chart has **no time-range select**, because the gateway only keeps the last 60 events.
- "Paid to vendors" is computed from approved proposals, not the vendor wallet balance (on the local network `ensureAccountFunded` can airdrop SOL to actor wallets for fees, so the balance would overstate payouts).
- The tick counter from the old header is dropped; the Live indicator covers it.

## 8. Left to the builder
- Exact component boundaries and prop shapes; adding light TypeScript types for the snapshot where useful (no need to type it exhaustively).
- How transactions-per-minute is bucketed from the available timestamps.
- Exact wording of the event-to-sentence map beyond the examples, following 5.6.
- Narrow-width behaviour details below 900px.

## 9. Verification
- `npm run build` in `web/` passes (TypeScript + Vite).
- `docker compose up -d --build web-ui`, then open http://localhost:3000 in light and dark themes, at 1440px and ~1024px.
- Walk the demo: stop a node, make one Byzantine, tamper and repair a ledger, donate, create a proposal, run vote and pay, attest twice, freeze one, run the three security tests, copy the Markdown table. Each action shows its result and the status sentence updates.
- `npm test` at the repo root still passes (8/8).
- Anti-goal check against section 2 with screenshots.
