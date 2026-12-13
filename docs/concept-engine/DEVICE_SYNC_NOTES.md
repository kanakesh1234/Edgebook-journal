# QR / Other-Device Sync — Phase 1 Investigation & Architecture Notes

**Branch:** `feature/device-sync-fixes` (branched from `feature/concept-engine` at `3e6da25`)  
**Status:** Phase 1 Complete — No code changes made yet. Awaiting approval before Phase 2/3.

---

## 1. Current End-to-End Flow

All 5 files involved in the current QR / second-device sync flow:

| Layer | File | Responsibility |
| --- | --- | --- |
| Trigger | `src/components/backtesting/context-menu.tsx` (`show-qr`) + `src/components/backtesting/chart-bus.ts` | Right-click on a single chart pane emits `{ type: "show-qr", paneId, x, y }`. |
| Host Publisher & Lifecycle | `src/app/(workspace)/backtesting/session/page.tsx` | Creates sync token, builds `BacktestSyncSnapshot` for **one `paneId`**, publishes throttled snapshots, listens for incoming controls, and owns the replay clock (`setInterval(() => st.advanceClock(), 1000 / speed)`). |
| Pairing UI | `src/components/backtesting/qr-sync-popover.tsx` | Displays QR SVG, copy-link button, and binary status (`Waiting` / `Connected`). |
| Client Transport | `src/lib/backtesting/sync-transport.ts` | Dual-mode `LanSseSyncTransport` hitting `/api/backtesting/sync`: local dev uses **SSE** (`mode: "sse"`), Vercel uses **HTTP polling over Admin Drive** (`mode: "poll"`). |
| Server Relay | `src/app/api/backtesting/sync/route.ts` | Generates 16-byte token (4h TTL), resolves LAN IPv4 URL when accessed via `localhost`, renders QR SVG, relays snapshots/controls via in-memory `Map` (dev SSE) or Admin Drive `bt-sync-<token>.json` (Vercel poll). |
| Remote Device Renderer | `src/app/backtesting/remote/page.tsx` | Reads `?t=<token>`, fetches initial snapshot, mounts a standalone `lightweight-charts` canvas + `DrawingsPrimitive`, and renders a 4-button bottom replay dock. |

### What State Is Currently Synced
`BacktestSyncSnapshot` (`src/lib/backtesting/sync-transport.ts:15-37`) contains only:
- Single pane metadata: `paneId`, `symbol`, `timeframe`, `chartType`, `tickSize`, `pointValue`
- Replay state: `replayTime`, `playing`, `speed`
- Up to **450 candles** for that single pane's active timeframe (`candles.slice(-450)`)
- Classic v1 chart artifacts: `drawings`, `drawingsHidden`, `indicators`, `positions`, `trades`, `theme`, `appearance`, `scale`, `visibleRange`

### Who Owns the Replay Clock
- Strictly the **host** (`session/page.tsx:467`). The remote device has no clock and sends fire-and-forget control messages (`play`, `pause`, `toggle-play`, `step-fwd`, `step-back`, `set-speed`) via `POST /api/backtesting/sync`.

---

## 2. Reproduced Bugs & Root Causes (Verified in Safari)

Reproduced live in Safari on `http://localhost:3010/backtesting` (`MNQ · MES · 2026-12-01` with Concepts ON + NY 9:30 Checklist open) paired with a second Safari tab at `http://192.168.29.206:3010/backtesting/remote?t=...`.

### Bug 1: QR / Other-Device Connection & Pairing Is Fragile
1. **No client-side heartbeat / silent SSE stalls after sleep or Wi-Fi drop**: `route.ts:285` sends SSE comment `: ping\n\n` every 15s, which browsers do not expose to JS. When a phone sleeps or drops Wi-Fi, Safari's `EventSource` can hang silently without firing `onerror`, leaving a green "Connected" dot on stale data.
2. **Host tears down SSE on theme change**: `session/page.tsx:347` puts `theme` in the `useEffect` dependency array for `subscribeHost`, tearing down and recreating the host stream whenever theme changes.
3. **Aggressive permanent termination in `poll` mode**: `sync-transport.ts` terminates the remote client permanently (`ended`) after just `2` consecutive `not_found` responses — Drive eventual consistency or a brief network blip kills the session with no auto-reconnect or refresh button.
4. **No multi-device support in `poll` mode**: `route.ts:226` stores a single `peerLastSeenAt` timestamp and hardcodes `count: connected ? 1 : 0`. Two devices pairing simultaneously overwrite each other's presence and share one `pendingControls` queue with no device IDs.
5. **Minimal pairing UX**: `QrSyncPopover` only shows `Waiting` / `Connected` — no `Reconnecting` or `Disconnected` state, no expiry countdown, no "Regenerate QR" action, and closing the popover hides the QR without clearly showing active device count or status.
6. **Hidden desktop pane side-effect**: When a remote device connects, `session/page.tsx:369` auto-expands the *other* pane (`st.expandPane(other.id)`), switching the desktop toolbar focus to `MES` while the remote device stays pinned to `MNQ` (reproduced in Safari: desktop switched to `MES`, remote stayed locked on `MNQ · 1m`).

### Bug 2: Concept Engine Layers Do Not Show on the Other Device
- **Reproduced in Safari**: Host showed `5m SMT`, `1m SMT`, Reaction Notes (`"MNQ swept the high, MES did not: 1m SMT. Price reversed."`), `5M Bear OB`, `5M Bull Breaker`, `5M Bull Mit`, `5M BISI`, `Tue RTH ORG`, `09:30 Open` session clock, and the `NY 9:30 Checklist`. The remote tab rendered **completely bare candlesticks**.
- **Root Cause**:
  - `buildSyncSnapshotForPane()` (`session/page.tsx:112-157`) does not include any Concept Engine output (`ConceptSnapshot`, `SmtSuite`, `NyOpenChecklistResult`, `ReactionNote[]`, or `useConceptEngineUI` state).
  - `session/page.tsx` never subscribes to `useConceptEngineUI`, so toggling Concepts, Density, Learn/Practice, or layers never publishes an update.
  - `remote/page.tsx` mounts only `DrawingsPrimitive` — it has no Concept Engine canvas primitive, no Reaction Notes overlay, no Click-to-Learn sheet, no NY 9:30 checklist drawer, and no Trade Coach.

### Bug 3: Controls on the Other Device Are Too Weak
- **Reproduced in Safari**: The remote dock has only 4 buttons (`Step Back`, `Play/Pause`, `Step Forward`, `Speed`).
- **Root Cause**: `BacktestSyncControl` (`sync-transport.ts:59-65`) only supports 6 replay commands (`play`, `pause`, `toggle-play`, `step-fwd`, `step-back`, `set-speed`). There are no commands or UI controls for:
  - Timeframe switching (`1m / 3m / 5m / 15m / 1h / 4h`)
  - Instrument / pane switching (`MNQ ↔ MES`)
  - Jump to time or jump to next/previous concept / SMT event
  - Concept Engine toggles (`Concepts ON/OFF`, `Learn / Practice`, `Density: Minimal/Normal/Full`, layer toggles, `NY 9:30` panel toggle)
  - Paper-trading execution (`Buy`, `Sell`, `Close` via the host's order engine)

### Bug 4: Chart on the Other Device Lags and Drifts Out of Sync
- **Reproduced in Safari**: Stepping forward twice from the remote tab advanced the host from `09:40` to `09:42`, but the remote view lagged behind until the host tab woke up, and zooming/panning never stayed aligned.
- **Root Causes**:
  1. **Viewport sync is broken**:
     - `chart.tsx:553` calls `setPaneVisibleRange(paneId, range)` into a plain module `Map` that **never notifies** `session/page.tsx` to publish a snapshot. Panning or zooming on the host never reaches the remote device.
     - On the remote side, `remote/page.tsx:314` guards `setVisibleLogicalRange` with `if (framedKeyRef.current !== frameKey)` — so it frames the chart **only once** per `symbol|timeframe`. As replay advances, new bars march off the right edge and host pan/zoom changes are ignored.
  2. **Heavy full-payload serialization on every tick**: Every Zustand mutation rebuilds `buildProjectedTimeframeBase(...)` and JSON-serializes up to 450 full candle objects + drawings + indicators + trades (`80ms` debounce in SSE, `650ms` debounce + `950ms` client poll + Drive read-modify-write latency in `poll` mode — observed Drive writes taking 4.5s–8.4s locally).
  3. **Full series teardown on every snapshot**: `remote/page.tsx:297-340` calls `series.setData(...)` on all 450 candles AND removes + recreates every overlay indicator series (`chart.removeSeries(is)`) on every single snapshot!
  4. **Pane focus mismatch**: Because connecting auto-expands `MES` on the host, changing timeframe on the host toolbar updates `MES`, not `MNQ`, causing the remote chart to drift from what the user is actively looking at.

---

## 3. Current Sync Model vs. Recommended Architecture

### Current Sync Model
- **Hybrid broken single-pane mirror + minimal remote control**: The host pushes raw single-pane snapshots of one pinned `paneId`, while the remote device renders a stripped-down standalone chart and sends 6 basic replay commands.

### Recommended Architecture: Single Source of Truth (Host-Authoritative State + Delta Sync)
Keep **ONE source of truth** on the host for:
1. **Replay clock** (`replayTime`, `playing`, `speed`, `sessionId`)
2. **Order & position engine** (all Buy/Sell/Close commands from remote execute on the host's `useBacktest` store so P&L, fills, and persistence stay 100% consistent)
3. **Concept Engine evaluation & settings** (same `evaluateConceptEngineCached` + `evaluateSmtSuiteCached` + `evaluateNyOpenChecklist` pipeline, strictly zero-lookahead at `replayTime`, plus synced per-session SMT feedback profile)

**Key Architectural Upgrades:**
- **Session-level pairing (not single-pane lock)**: Pair the session (supporting `MNQ` and `MES` panes) with a selectable active instrument on the remote device (or "Follow Host" vs "Pin Instrument"), and **stop silently hiding the paired pane on the host** unless the user chooses to expand.
- **Monotonic sequence numbers + incremental updates**:
  - Tag every snapshot with `seq` and `serverTime`.
  - Send full candle array only on initial sync, symbol/timeframe switch, or jump/rewind; during live replay forward ticks, send lightweight **delta updates** (latest 2–3 bars + updated Concept Engine overlay payload + positions/trades) so SSE updates stay under ~50–150ms.
  - On the remote chart, use `series.update(...)` for incremental ticks instead of `series.setData(...)` + full indicator teardown.
- **Viewport Sync + Optional Independent View**:
  - Add a listener hook to `setPaneVisibleRange` (debounced ~120ms) so host pan/zoom publishes to remote.
  - Add a **Sync View / Free Pan** toggle on the remote device: when synced (default), remote follows host's `visibleLogicalRange` and auto-tracks live replay bars; when detached ("Free Pan"), user can pan/zoom independently on their phone with a 1-tap "Re-sync View" pill.
- **Resilient Connection Lifecycle**:
  - Explicit named SSE `heartbeat` events every 5s + client-side staleness watchdog (`>12s` without event → `Reconnecting` with exponential backoff + automatic `visibilitychange` / `online` instant reconnect).
  - Per-device `clientId` tracking on the server so multiple devices (e.g. phone + iPad) can connect cleanly and show accurate peer count.
  - Clear `Connected / Reconnecting / Disconnected` badge on both host and remote, token expiry countdown, and 1-tap "Regenerate QR" button.
- **Shared Concept Engine Rendering on Remote**:
  - Compute Concept Engine + SMT + Reaction Notes + NY 9:30 Checklist + Trade Coach on the host using the **exact same engine code** (zero-lookahead at `replayTime`), include the compact computed overlay payload in the sync state, and render it on the remote device using the **same canvas overlay primitive** + touch-friendly drawers/sheets for Click-to-Learn, Reaction Notes, and NY 9:30 Checklist.
  - Support synced Concepts settings from host **with optional per-device local override** (e.g. phone can use `Minimal` density while desktop uses `Normal` or `Full`).

---

## 4. Proposed Phase 2 & Phase 3 Implementation Plan

### Phase 2 — Sync Fixes, Live Chart, Concept Engine & Controls
1. **Transport & Pairing Reliability (`src/app/api/backtesting/sync/route.ts`, `src/lib/backtesting/sync-transport.ts`, `src/components/backtesting/qr-sync-popover.tsx`)**:
   - Add per-device `clientId` registry, named `heartbeat` events, sequence numbers (`seq`), expiry info, and `Regenerate QR`.
   - Fix host `useEffect` dependency bug (`theme`), add `visibilitychange` / `online` instant reconnect, and surface `Connected (N) / Reconnecting / Disconnected` on both sides.
   - Do not auto-hide the paired pane on host connect.
2. **Low-Latency Live Sync & Viewport Tracking (`src/app/(workspace)/backtesting/session/page.tsx`, `src/app/backtesting/remote/page.tsx`)**:
   - Add `subscribePaneVisibleRange` listener with debounce so host pan/zoom syncs live.
   - Implement incremental candle updates (`series.update`) and indicator memoization on remote so ticks don't tear down series.
   - Add `Sync View / Free Pan` toggle on remote.
3. **Full Concept Engine on Remote (`src/lib/backtesting/sync-transport.ts`, `src/app/backtesting/remote/page.tsx`, shared overlay components)**:
   - Include Concept Engine snapshot (zones, levels, SMT lines, reaction notes, NY 9:30 checklist, trade coach, UI settings) in the synced state (omitted/empty when Concepts are OFF so classic v1 stays untouched).
   - Attach the shared Concept Engine chart primitive + touch-friendly Click-to-Learn popover, Reaction Notes, and collapsible NY 9:30 Checklist drawer on remote.
   - Support optional per-device Density/layer override.
4. **Touch-Friendly Controls on `390px` Viewport (`src/app/backtesting/remote/page.tsx`, `src/app/(workspace)/backtesting/session/page.tsx`)**:
   - Expand `BacktestSyncControl` union and host handler to support: `set-timeframe`, `switch-symbol` / `select-pane`, `jump-to-time`, `jump-concept` (prev/next), `concept-ui` toggles (`enabled`, `mode`, `density`, `layers`, `checklist`), and paper-trading `place-order` / `close-position` (routed through existing `useBacktest` order engine).
   - Clean, thumb-friendly `390px` layout: top status/symbol/TF pill bar, compact bottom replay dock, and slide-up sheets for Concepts, NY 9:30, and Order Ticket.

### Phase 3 — Live Feedback to Encourage SMT (Both Devices)
1. **Per-Session SMT Feedback Profile (`src/lib/concept-engine/smt-feedback.ts`)**:
   - Pure, deterministic module storing per-session feedback entries (`{ id, conceptId, kind, direction, timeframe, pair, vote: "more" | "less", reason?, replayTime, createdAt }`) and computing bounded display emphasis + recency/proximity/TF grading nudges.
   - **Strict Guardrails (unit-tested)**:
     - Never alters divergence detection rules or creates/removes valid divergences.
     - Never introduces lookahead (`replayTime` strictly enforced).
     - Never overrides the HTF-conflict rule (a direction conflicting with winning HTF bias can never be `A++`).
     - Never mutates mentor rules in `config.ts` or docs.
2. **UI on Both Host & Remote**:
   - Add thumbs-up / thumbs-down (`More like this` / `Less like this`) + optional 1-tap reason chips (e.g., timeframe, instrument pair) on SMT lines (Click-to-Learn), SMT reaction notes, and the NY 9:30 checklist grade card.
   - Emphasize encouraged SMTs (thicker stroke, `"Encouraged by you"` badge, ranked higher in panel).
   - Add an active feedback profile strip/sheet (`"You encouraged: 1H SMT, MNQ/MES"`) with a 1-tap `Reset` button.
3. **Sync & Persistence**:
   - Sync the feedback profile bidirectionally between host and remote via the existing sync channel.
   - Store per-session feedback in a dedicated keyed localStorage bucket (`edgebook:smt-feedback:<sessionId>`) so **`storage.ts`, `drive.ts`, and `store.ts` persistence contracts remain 100% unchanged**.

### Verification Plan (After Phase 2 & 3)
- Unit tests (`tests/backtesting/device-sync.test.ts` and `tests/backtesting/smt-feedback.test.ts`): sync state / delta invariants, zero-lookahead on remote payloads, and all SMT feedback guardrails.
- Safari check loop: desktop host window + second Safari window at `390 × 844`, measure action-to-update lag, test 10s Wi-Fi disconnect/reconnect recovery, verify classic v1 with Concepts OFF, log findings in `docs/concept-engine/REVIEW_LOG.md`, and provide LAN URL steps for testing on your real phone.

---

## 5. Production Relay Options on Vercel (Slow Relay Investigation)

### What Is Already Provisioned in This Repo
Checked `package.json`, `next.config.ts`, `.env.example`, and `.env.local` (variable names only):
- **Already configured in `.env.local`**:
  - **Supabase**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_RLS_JWT_PRIVATE_KEY`, `SUPABASE_RLS_JWT_KEY_ID` (project & ES256 JWT signing bridge already provisioned; `@supabase/supabase-js` is not yet in `package.json`).
  - **Google Admin Drive**: `ADMIN_GOOGLE_REFRESH_TOKEN` (currently used by `src/lib/server/admin-drive.ts` for the Vercel poll fallback).
- **Not yet configured**: Upstash Redis, Ably, Pusher, PartyKit.

### Relay Comparison for Vercel Production

| Option | Expected Latency | Cost & Free-Tier Limits | Setup Effort | Security (Token Handling) | Code Changes Required |
| --- | --- | --- | --- | --- | --- |
| **1. Supabase Realtime (Broadcast + Presence)** *(already in `.env.local`)* | **~40–120 ms** (direct WebSocket push, no DB writes) | **\$0** on existing project (Free: 200 concurrent connections, 2M msgs/mo, 100 msgs/sec, 250 KB/msg; Pro: \$25/mo) | **Low** — already provisioned. Add `@supabase/supabase-js` (or ~120-line native WebSocket client) | Server `/api/backtesting/sync` mints the 4h token + signs a scoped ES256 JWT (using existing `SUPABASE_RLS_JWT_PRIVATE_KEY`) restricted to private channel `bt-sync:<token>` with `exp = expiresAt`. Host disconnect revokes & broadcasts `revoked`. | Add `SupabaseRealtimeSyncTransport` behind `BacktestSyncTransport` + JWT minting in `route.ts`. Host responds to remote `request-resync` with full state on join. |
| **2. Upstash Redis (REST KV + Fast Poll)** | **~150–350 ms** (15–40 ms REST RTT + 150–250 ms poll) | Free: **500K cmds/mo** (~10h of heavy replay at 14 cmds/sec can hit the cap); Pay-as-you-go: \$0.20 / 100K cmds | **Low** — create Upstash DB via Vercel Marketplace, add 2 env vars, zero npm deps (plain `fetch`) | Token stays server-side in `/api/backtesting/sync`; keys `bt:sync:<token>` use native Redis `EX 14400` (4h TTL) and instant `DEL` on Disconnect. | Swap `readMetaJson` / `updateMetaJson` in `route.ts` to Redis REST calls. Existing poll transport works unchanged. |
| **3. Ably / Pusher (Managed Realtime)** | **~30–100 ms** (global WebSocket push) | Ably Free: 6M msgs/mo, 200 conns; Pusher Free: 200K msgs/day, 100 conns. Paid: \$29–\$49/mo | **Medium** — new vendor account, new env vars, new SDK dependency (`ably` / `pusher-js`) | Server issues scoped channel auth token via `/api/backtesting/sync` tied to `bt-sync:<token>` and 4h TTL. | New `BacktestSyncTransport` adapter + server token-auth handler. |
| **4. Google Admin Drive (Current Fallback)** | **1,600–5,500+ ms** (Drive writes observed at 4–8s + poll intervals) | **\$0** (already wired), **high risk** of Drive API 403/429 rate limits & quota exhaustion during live replay | **None** (already active) | Server-side only; file `bt-sync-<token>.json` deleted on Disconnect/expiry. | Keep **only** as cold fallback when no realtime relay is configured; never rely on it for live replay. |

### Recommendation
- **Recommended option: Supabase Realtime (Broadcast + Presence)** — it is **already provisioned in `.env.local`** (including your ES256 JWT signing keys for private channels), delivers **~40–120 ms** push latency on Vercel (well under the 300 ms target), costs **\$0** on your existing project, removes all Drive write/quota pressure, and drops cleanly behind `BacktestSyncTransport` without changing any chart or UI code.
- **Caveat to note**: Supabase Free tier pauses projects after 7 days of complete inactivity; keeping it active or adding a lightweight health ping avoids cold-pause surprises.
- **Current status**: Implemented in **M2.5** (see Section 6 below). Drive remains the automatic fallback with a visible `"Slow connection"` badge.

---

## 6. M2.5: Supabase Realtime Cloud Relay, Message Budget, Security & Vercel Setup

### Architecture & Transport Routing
- **Dependency**: Added only `@supabase/supabase-js` (zero other new packages).
- **Transport Adapter (`src/lib/backtesting/sync-supabase.ts` + `HybridSyncTransport` in `src/lib/backtesting/sync-transport.ts`)**:
  - `localhost` dev continues to default to **`mode: "sse"`** (LAN SSE).
  - Vercel production (or local dev with `EDGEBOOK_SYNC_STORE=supabase`) selects **`mode: "supabase"`** when Supabase env vars are present.
  - If Supabase is unreachable (`CHANNEL_ERROR`, `TIMED_OUT`, `7.5s` subscribe timeout), rate-limited, exceeds the per-session message budget, or env vars are missing, both host and remote **automatically fall back to Admin Drive (`mode: "poll"`)** and display a visible amber **`Slow connection`** badge.
- **Presence**: Connected remote devices track `{ role: "client", clientId }` in Supabase Presence; host derives `Connected (N)` / `Reconnecting` / `Disconnected` from `countRemotePeersFromPresence()`, replacing Drive poll-based peer counting in production.

### Token, Channel & Command Security
- **Server-Only ES256 JWT Authority (`src/lib/server/supabase-sync-auth.ts`)**:
  - Uses Node's built-in `node:crypto` (`ES256`, `ieee-p1363`) with `SUPABASE_RLS_JWT_PRIVATE_KEY` and `SUPABASE_RLS_JWT_KEY_ID` to mint a short-lived (**max 4h**, `exp <= expiresAt`) JWT bound strictly to `bt_channel: "bt-sync:<token>"`, `bt_role`, and `bt_token`.
  - Only imported by the Next.js server route handler `src/app/api/backtesting/sync/route.ts`. Verified via `grep` across `src/` and production `.next/static/` that zero secret keys or server auth code ever reach the browser bundle.
- **Revocation & Expiry**:
  - Clicking **Disconnect** on the host broadcasts a `revoked` event over the Supabase channel, tears down the host channel, and marks the token in the server-side `revokedTokens` set + deletes the Drive fallback file.
  - The remote immediately enters `ended` ("Session Disconnected"), tears down its channel, rejects any subsequent `sendControl`, and reloading the remote URL returns `404/410` (cannot re-mint a JWT).
- **Preserved M1/M2 Host Controls**: Every command arriving over Supabase Broadcast still carries `token`, `commandId`, `clientId`, and `sentAt` and passes through `isAllowedBacktestControl`, `PerDeviceRateLimiter` (25 cmds / 5s per device), `CommandDeduplicator`, and session expiry checks on the host before execution.

### Message Budget Math (Supabase Free Tier: 2,000,000 messages / month)
- **Coalescing & Rate Caps**:
  - Publish debounce: **`95 ms`** at normal speeds (`1×–2×`), **`180 ms`** at fast speeds (`5×–20×`, batching 3–4 replay ticks into a single incremental delta).
  - Hard per-session cap: **`8 msg/s`** (`SyncMessageBudget`) with trailing coalescing, plus **`50,000 msg/session`** circuit breaker.
- **Estimated Usage**:
  - **Typical 1-hour backtest session** (`1×–2×` playback, pauses for chart analysis, ~1–2 updates/sec active ~50% of the time + ~150 remote controls/acks + Presence): **~3,500–6,000 messages/hour** (1 remote). That fits **~330–570 hours/month** inside the 2M free tier.
  - **1-hour continuous `20×` replay** (worst-case non-stop playback, coalesced at `180 ms` = ~5.5 updates/sec): **~19,800 messages/hour** (1 remote) — still ~100 hours/month of non-stop `20×` replay within 2M/month.
- **What happens at the limit**:
  - If a session hits the `50,000`-message safety cap or Supabase returns `rate_limited` / `CHANNEL_ERROR`, `SupabaseRealtimeAdapter` automatically triggers `onFallbackMode("poll")`, switches both host and remote cleanly to Admin Drive polling, and shows **`Slow connection`** — the session never breaks.

### Vercel Environment Variables (Production & Preview)
Add these in **Vercel Project Settings → Environment Variables** (Production & Preview):

| Variable | Scope | Visibility | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Server + Client | Public (`NEXT_PUBLIC_`) | Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Server + Client | Public (`NEXT_PUBLIC_`) | Supabase publishable key (`sb_publishable_...`) |
| `SUPABASE_RLS_JWT_PRIVATE_KEY` | **Server-only** | Secret (no `NEXT_PUBLIC_`) | ES256 PEM private key for minting 4h channel-scoped JWTs |
| `SUPABASE_RLS_JWT_KEY_ID` | **Server-only** | Secret (no `NEXT_PUBLIC_`) | Key ID (`kid`) matching the ES256 public key in Supabase |
| `SUPABASE_SYNC_PRIVATE_CHANNEL` | **Server-only** (optional) | Plain (`true` or `false`, default `false`) | Set to `true` **only after** applying the optional `realtime.messages` RLS SQL policy below |
| `ADMIN_GOOGLE_REFRESH_TOKEN` | **Server-only** (already set) | Secret | Keeps Admin Drive automatic fallback working |

### Optional Manual Supabase SQL Setup (For Enforced Private Channels)
We did **not** modify your Supabase project. Out of the box (`SUPABASE_SYNC_PRIVATE_CHANNEL` unset/`false`), channels work immediately with unguessable 128-bit session tokens (`bt-sync:<token>`) + host-side command validation + server revocation.

If you want Supabase Realtime itself to enforce the ES256 JWT `bt_channel` claim at the WebSocket broker level (private channels), run this SQL once in **Supabase Dashboard → SQL Editor**, then set `SUPABASE_SYNC_PRIVATE_CHANNEL=true` in Vercel:

```sql
-- Enforce that a minted 4h JWT can only join/broadcast/presence on its own bt-sync:<token> channel
create policy "bt_sync_channel_read"
on "realtime"."messages"
for select
to authenticated
using (
  extension in ('broadcast', 'presence')
  and realtime.topic() = (auth.jwt() ->> 'bt_channel')
);

create policy "bt_sync_channel_write"
on "realtime"."messages"
for insert
to authenticated
with check (
  extension in ('broadcast', 'presence')
  and realtime.topic() = (auth.jwt() ->> 'bt_channel')
);
```

### How to Test Production Path on Your Phone (Mobile Data) via Vercel Preview
1. Push `feature/device-sync-fixes` to GitHub (when you are ready) so Vercel creates a Preview deployment.
2. Confirm the Vercel Preview environment has the 4 Supabase env vars above set.
3. Open the Vercel Preview URL on your Mac in Safari, start a backtest (`MNQ + MES`), right-click the chart → **Show QR**.
4. Turn **Wi-Fi OFF** on your phone (so it is strictly on **mobile data / 4G/5G**) and scan the QR code.
5. Verify:
   - Status pill shows **Connected** (with **no** `"Slow connection"` badge) and `data-sync-mode="supabase"`.
   - Step forward/back and Play `1×` / `20×` update the phone chart smoothly (~80–200 ms).
   - Host pan/zoom mirrors live on the phone; tapping **Free Pan** / **Re-sync View** works cleanly.
   - Tapping **Disconnect** on desktop immediately disconnects the phone and blocks further commands.


---

## M3: Concept Engine on the Remote — Payload Measurements & Architecture (2026-12-13)

### Option (a) vs Option (b) Measurement (`MNQ + MES`, 660 1m bars, 60 ticks `09:25–10:25 ET`)

| Density Mode | Initial Concept Snapshot | Full Resend / Changed Tick | True Per-ID/Status Delta (Implemented) | Delta Savings |
| --- | --- | --- | --- | --- |
| **Normal** | **24.4 KB** (`24,411 B`, 42 concepts, 13 reactions + checklist) | Avg **28.5 KB** / Max **30.3 KB** | Avg **1.59 KB** (`1,586 B`) / Max **7.27 KB** (`7,269 B`) | **-94.4%** |
| **Full** | **36.4 KB** (`36,420 B`, 60 concepts, 25 reactions + checklist) | Avg **36.5 KB** / Max **37.4 KB** | Avg **1.29 KB** (`1,293 B`) / Max **7.01 KB** (`7,005 B`) | **-96.5%** |
| **Concepts OFF** | **0 B** (`undefined`) | **0 B** (`undefined`) | **0 B** (`undefined`) | Identical v1 payload |

**Decision**: **Option (a)** (host computes once via cached evaluators and streams visible-range, chart-TF-eligible concepts + true per-id/status `conceptDelta` updates). Delta ticks average ~1.3–1.6 KB (under 1% of Supabase's 256 KB Broadcast cap), avoiding duplicate mobile CPU evaluation and guaranteeing 1:1 concept ID/price/grade parity with the host.

### Key M3 Components
- **Protocol (`src/lib/backtesting/sync-protocol.ts`)**: `SyncConceptOverlayDelta`, `buildConceptOverlayDelta`, `applyConceptOverlayDelta`, `clampConceptOverlayToReplayTime` (strict zero-lookahead + Practice-mode redaction), allowlisted `set-practice-reveal` control, and zero concept payload when Concepts are OFF.
- **Packaging & Shared Filter (`src/lib/backtesting/sync-concepts.ts`)**: `filterConceptsForDisplay` (chart-TF eligibility, visible-window overlap, density bucket caps) shared between host packaging and remote local overrides; recency + SMT prioritization before `SYNC_MAX_CONCEPTS = 60`.
- **Remote UI (`src/app/backtesting/remote/page.tsx`, `concept-learn-popover.tsx`)**: Reuses `ConceptOverlayPrimitive` directly (no copy), adds touch-friendly Click-to-Learn bottom sheet (`presentation="sheet"`), compact NY 9:30 Checklist + Live/Closed Trade Coach drawer, Local Density & Layers Override Sheet (never mutates host), Practice Mode `Reveal & Compare` button, and single-instrument SMT hint.

---

## M4: Remote Controls + Safe Order Execution (2026-12-13)

### Implemented Scope
- **Part A — Touch-Friendly Replay & Chart Controls (`remote/page.tsx`, `session/page.tsx`)**:
  - Dedicated 2-row bottom control dock (`>= 44px` tap targets, physically separated from the chart pan canvas, never covering the live right edge):
    - Row 1: `Buy`, `Sell`, `Partial`, `Close` (or `"Orders disabled by host · READ-ONLY"` bar when host switch is OFF).
    - Row 2: Prev Concept, Step Back, Play/Pause, Step Forward, Next Concept, Speed (`1×..20×`), `9:30` Checklist toggle (hidden when Concepts OFF), and `⚙` Controls Drawer (Instrument switcher within paired pair, Timeframe `1m..1D`, Jump to Time ET, Concept Jump filter `All/Reactions/FVGs/SMT/Sessions`, Concepts ON/OFF, Learn/Practice, Density, Layer toggles, NY 9:30 Panel toggle).
  - Dual-pane instrument switch switches `qrSession.paneId` between existing paired panes (`MNQ ↔ MES`) without mutating the host's dual-pane layout or tearing down the sync stream.
- **Part B — Safe Remote Order Execution (`remote-order-sheet.tsx`, `sync-protocol.ts`, `session/page.tsx`, `qr-sync-popover.tsx`)**:
  - **Host-side opt-in**: `"Allow orders from remote"` switch in `QrSyncPopover`, **OFF by default** for every new pairing.
  - **Explicit Confirm Sheet + Deliberate 650ms Hold**: Shows instrument, side, size (`1..50`), market price at current replay time, planned SL/TP, live planned R:R, and NY 9:30 checklist grade (plus opposing-bias warning). Single tap or quick swipe never submits (`"Hold button for 0.65s to confirm order"`).
  - **Host-Authoritative Re-Validation (`validateRemoteOrderCommand`)**: Before calling the existing `OrderEngine` (`placeOrder` / `closePositionForSymbol`), the host verifies: session token active & unrevoked/unexpired, `allowRemoteOrders === true`, `expectedReplayTime` & `expectedCandleIndex` match current host state (rejects stale candles), `symbol` matches active paired pane, open position state allows `close`/`partial_close` (`qty <= openQty`), `qty` within `1..50`, and SL/TP price sanity.
  - **In-Flight Locking, Dedupe & Results**: Order buttons disable with `"Sending…"` while in flight; duplicate `commandId`s are ignored by `CommandDeduplicator`; per-device rate limits remain active; host returns `RemoteOrderResult` (`"Filled ..."` with price & time, or `"Rejected: <plain reason>"`). Live Trade Coach and Post-Trade Review sync automatically after fills and closes.
- **Part C — Safety Limits & Standing Storage Rule**:
  - Command allowlist strictly scopes remote commands to the paired backtesting session (zero access to journal, Drive, or app settings).
  - Revoking (`Disconnect`) or token expiry immediately aborts further commands and rejects in-flight orders.
  - Google Drive remains primary storage (`drive.ts`, `authed-drive.ts`, `admin-drive.ts`, `storage.ts`, `store.ts`, `persistence.ts`, `/api/drive/*`, and Google auth routes untouched).

### Measured Order Round-Trip Lag (LAN SSE)
- **Server-hop RTT**: **`30–33 ms`** (`POST /api/backtesting/sync` command `16–20 ms` + host `OrderEngine` execution & result `POST` `13–14 ms`) across `BUY 2 MNQ`, `Partial Close 1 MNQ`, and `Full Close 1 MNQ`.

### Extra Checks Required Once Supabase Cloud Signing Key Import Is Done
M4 is **verified on LAN SSE only** — do **not** treat remote orders as production-ready until these checks pass over **Supabase Realtime** (phone on mobile data / 4G/5G):
1. **Live Order RTT & Stale-Rejection Behavior**: Measure Buy / Partial Close / Full Close RTT over Supabase Broadcast (`target < 350 ms`) and verify that placing an order during `1×` or `5×` playback either fills cleanly on the exact candle or cleanly returns `"Rejected: Chart moved on..."` without double-filling.
2. **Double-Tap / Retry Dedupe Over Cloud Broadcast**: Simulate duplicate broadcast delivery of the same `commandId` and confirm `CommandDeduplicator` blocks any second fill.
3. **Host `Allow orders from remote` Live Toggle**: Toggle OFF on Host while Remote has the Confirm Sheet open → confirm Hold-to-Confirm returns `"Rejected: Orders are disabled by the host."`.
4. **Mid-Order Revocation (`Disconnect`)**: Click `Disconnect` on Host while an order is in flight or sheet is open → confirm `revoked` broadcast immediately locks Remote (`Session Disconnected`), rejects the order, and prevents re-joining on reload.
5. **Private Channel RLS Enforcement**: Once `realtime.messages` policies are applied and `SUPABASE_SYNC_PRIVATE_CHANNEL=true`, confirm a token minted for Session A cannot subscribe to or broadcast orders onto Session B's channel.
6. **Automatic Drive Fallback Under Order Load**: Confirm that if Supabase drops mid-session and falls back to `mode: "poll"` (`Slow connection`), stale-candle protection still prevents accidental late fills.

## M5: Per-Session SMT Feedback (2026-12-13)

- **Core Engine (`src/lib/concept-engine/smt-feedback.ts`, `smt-feedback-store.ts`)**: Pure, deterministic, per-session display-emphasis & suggestion-ranking profile persisted under `edgebook:smt-feedback:<sessionId>` (`localStorage` only; Google Drive / `storage.ts` / `store.ts` untouched). Every feedback event logs `replayTime` and `conceptId`.
- **Host-Authoritative Sync (`sync-protocol.ts`, `sync-concepts.ts`, `session/page.tsx`, `remote/page.tsx`)**:
  - Remote sends allowlisted `smt-feedback` and `smt-feedback-reset` commands through the same `commandId` / `CommandDeduplicator` / `PerDeviceRateLimiter` pipeline.
  - Host updates the session profile and broadcasts `smtFeedbackProfile` via incremental `conceptDelta` (redacted to `null` in Practice unrevealed; omitted entirely with zero payload when Concepts OFF).
- **UI Surfaces (`smt-feedback-controls.tsx`, `smt-feedback-strip.tsx`, `overlay-primitive.ts`, `concept-learn-popover.tsx`, `ny-open-panel.tsx`, `chart-pane.tsx`, `remote/page.tsx`)**:
  - `"More like this"` / `"Less like this"` with one-tap `timeframe` and `pair` reason chips on SMT lines (Click-to-Learn), SMT reaction notes (`SMT Reaction Emphasis`), and the NY 9:30 checklist grade card (`primarySmtRef`).
  - Encouraged SMTs draw thicker (`lineWidth + 1.1`) with `"Encouraged by you"` label and rank first; discouraged SMTs soften visually without being hidden.
  - Compact active-profile strip with 1-tap `Reset` on both Host (`bottom-9 left-14`) and Remote (`bottom-9 left-2.5`).
- **6 Hard Guardrails (`tests/backtesting/smt-feedback.test.ts`, 38/38 total backtesting tests passing)**:
  1. Detection & validity unchanged.
  2. Strict prefix-equivalence zero lookahead with feedback ON.
  3. HTF-conflicting setup never graded `A++`.
  4. `config.ts` and mentor rules never mutated.
  5. Strictly bounded nudges; `Reset` returns exact baseline output.
  6. Session A's profile can never affect Session B.
