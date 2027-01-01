# EdgeBook Journal

A free, open-source, local-first trading journal for retail and futures traders. **Plan the trade, log it, replay it, and review your real edge.**

**[Live demo](https://edgebook-journal.vercel.app)** · **[Good first issues](https://github.com/kanakesh1234/Edgebook-journal/contribute)** · **[Contributing](./CONTRIBUTING.md)** · **[MIT License](./LICENSE)** · [Privacy policy](https://edgebook-journal.vercel.app/privacy)

> If EdgeBook Journal helps your trading, a ⭐ helps other traders find it. Contributions are welcome.

Instead of splitting your workflow across a spreadsheet, a notes app, a chart replay tool, and a separate prop-firm tracker, EdgeBook Journal brings the full loop into one place — out of the box with **no account, no database, and no API key required**. Your journal stays in your browser's IndexedDB unless you choose to connect Google Drive.

---

## Why Edgebook

Most trading journals stop at "entry, exit, P&L." Edgebook is built around the full habit loop that actually improves performance:

1. **Plan before the click** — write down your bias, setup, and risk before entering, with intervention prompts when a plan breaks your own rules.
2. **Capture cleanly** — log executions, partial exits, stop-trail updates, screenshots, and screen recordings without breaking chart focus.
3. **Measure what is true** — separate luck from expectancy across strategies, prop-firm accounts, sessions, behaviour, and discipline.
4. **Close the gap** — turn mistakes into structured lessons, drill them in Practice, and test changes inside market replay.
5. **Own your data** — local-first by default, with optional sync to your own Google Drive and bring-your-own-key AI.

---

## Features in detail

### Home (`/dashboard`)
Your daily landing page inside the workspace: an equity overview, current risk snapshot, today's activity summary, quick trade capture, and a one-click **balance privacy toggle** so you can share screenshots without exposing dollar balances.

### Trading Journal (`/journal`)
A complete workspace for the lifecycle of every trade:
- **Pre-trade planning:** Daily bias panel, outlook cards, win-odds estimator, and a Plan Trade flow with rule-check interventions before you commit.
- **Execution logging:** Rich-text notes (Tiptap editor with highlights, alignment, images, and YouTube embeds), screenshots, partial exits, stop-trail tracking, NY-time picker, and mistake tagging.
- **Post-trade review:** Side-by-side **plan vs. trade** comparison, trade autopsy, reflection prompts, and execution memory.
- **Organization & context:** Folder/tree sidebar, timeline view, day strip, and built-in economic/macro calendar context.
- **Periodic reviews (`/review`):** Structured weekly and monthly review flows backed by your own charts and trade evidence.
- **Import & export:** Bring in existing history via **CSV import** and back up your journal with **ZIP export**.

### Lessons & Study Feed (`/lessons` & `/feed`)
- **Lessons:** Write structured playbooks and mistake breakdowns linked directly to the real trades that prove or challenge them.
- **Study Feed:** Browse saved setups and lessons in a focused, replay-friendly feed so studying past executions feels effortless.

### Analytics (`/progress`)
Filterable analytics with URL-persisted filters and unit switching across dedicated lenses:
- **Overview** — headline metrics, equity curves, and distribution breakdowns.
- **Behaviour** — patterns around timing, sizing, streaks, and decision drift.
- **Discipline** — rule adherence tracking over time.
- **Prop Stats** — metrics tailored to funded and evaluation accounts.
- **Strategies** — side-by-side performance by setup/playbook.
- **What-If** — simulate how skipping certain mistakes or adjusting rules changes outcomes.
- **Market Context** — performance segmented by session and macro conditions.
- **Execution Memory** — recurring strengths and blind spots surfaced from past reviews.
- **Math Edge** — expectancy, payoff profiles, and probability distributions.

### Trading Lab (`/lab`)
The business and strategy side of trading:
- **Playbook / Setups:** Document entry criteria, screenshots, and rules with live linked trade stats.
- **Accounts & Challenges:** Track prop-firm evaluations, funded accounts, daily/max drawdown limits, and phase progress with quick account switching.
- **Fee Tracker:** Log evaluation fees, resets, and payouts so you always know your true net ROI.
- **Pass Odds:** Estimate challenge pass probability based on your own risk and performance metrics.

### Backtesting & Market Replay (`/backtesting`)
An interactive market replay workspace powered by TradingView Lightweight Charts:
- **Replay studio:** Playback controls, smooth candle animation, multi-chart and multi-timeframe support, drawing tools with a favorites bar, technical indicators, order ticket, draggable risk handles, and a paper-trading panel.
- **Prop simulation:** Run replay sessions under prop-firm challenge rules and track simulated payouts and session results.
- **Session library:** Save, filter, and revisit past replay sessions alongside **Insights**, **ROI**, and **Firm Edge** views.
- **Concept Engine:** Automated chart rule-auditing and auto-marking helpers to speed up study.
- **QR Phone Remote (`/backtesting/remote`):** Optional mobile remote control synced over Realtime when configured.

### Learn & Practice (`/practice`)
Focused skill-building split cleanly into two tabs:
- **Learn:** Interactive visual readers and chart stages that break down concepts step by step.
- **Practice:** An ordered, spaced-repetition queue that pulls up what is due next, tracks progress, and summarizes each round.

### Minato — AI Trading Companion (`/minato` & workspace drawer)
Minato lives inside the workspace as a grounded companion rather than a generic chatbot:
- Queries **your own journal records** using validated tool calls before answering.
- Streams responses token-by-token and **verifies cited figures** against your actual data.
- Keeps a user-controlled memory you can inspect, edit, or clear in Settings.
- Surfaces reminders and macro news context alongside your trade history.

### Friends & Accountability (`/friends`)
An optional, lightweight social layer for comparing journals and leaving comments on trades with traders you trust.

### PWA, Theme & Privacy Controls
- Installable as a standalone Progressive Web App on desktop and mobile from [edgebook-journal.vercel.app](https://edgebook-journal.vercel.app).
- Polished light and dark themes with zero flash on first paint.
- Progressive, master–detail Settings on desktop and push navigation on phones.
- Global balance-privacy mode to mask sensitive account numbers instantly.

---

## Quick start

### Option 1: Use the hosted app (no setup)

Visit [https://edgebook-journal.vercel.app](https://edgebook-journal.vercel.app) and start journaling right away. Everything works locally in your browser.

### Option 2: Run locally

**Prerequisites**

- [Node.js](https://nodejs.org/) **22 or newer** (matches CI and supports the test runner)
- npm (included with Node.js)

**Install and run**

1. Clone this repository:

   ```bash
   git clone https://github.com/kanakesh1234/Edgebook-journal.git
   cd Edgebook-journal
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open `http://localhost:3000` in your browser.

No environment variables or API keys are required to explore the app locally.

To run a production build locally:

```bash
npm run build
npm run start
```

---

## Connecting AI in Minato

On [edgebook-journal.vercel.app](https://edgebook-journal.vercel.app) or your own self-hosted copy, you can connect your preferred AI model directly inside **Settings → MINATO → AI Connection**:

| Option | Default model | Description |
| --- | --- | --- |
| **OpenRouter** | `openrouter/free` | One key for free models as well as Claude, GPT, and Gemini. |
| **OpenAI (ChatGPT API)** | `gpt-4o-mini` | Connect your own OpenAI API key. |
| **Google Gemini API** | `gemini-2.5-flash` | Connect your own Google AI Studio API key. |
| **Local / Agent Connect** | `llama3.1` | Connect Ollama (`http://localhost:11434/v1/chat/completions`), LM Studio, or any OpenAI-compatible HTTPS endpoint or local agent bridge. |

**Key privacy:** Keys you enter in the browser are stored only in your browser's `localStorage` and forwarded per request in memory. They are never saved to the repository, logged, or synced to Google Drive. Custom endpoints are validated to allow only public HTTPS URLs or local loopback addresses.

---

## Quick Plan browser extension (TradingView overlay)

Edgebook includes **Quick Plan 2.0** in [`safari-extension/`](./safari-extension): a floating, customizable **Plan Trade** window that opens right over TradingView and syncs theme and session state with [https://edgebook-journal.vercel.app](https://edgebook-journal.vercel.app).

### Install in Safari (macOS)

1. Run `./safari-extension/install.sh` to build and install the app.
2. In Safari, go to **Settings → Advanced** and enable **Show features for web developers**.
3. Open **Develop → Allow Unsigned Extensions** (note: macOS requires re-enabling this after a Safari restart for local ad-hoc builds).
4. In **Safari → Settings → Extensions**, enable **Edgebook Quick Plan** and allow access on `tradingview.com` and `edgebook-journal.vercel.app`.

### Install in Brave, Chrome, or Edge

1. Open `brave://extensions`, `chrome://extensions`, or `edge://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select `safari-extension/extension/`.
3. Pin **Edgebook Quick Plan** to your toolbar.
4. On Brave, if the overlay cannot reach Edgebook, lower Shields for TradingView or allow `edgebook-journal.vercel.app`.

### Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Show / hide Quick Plan | `⌥ ⇧ P` (Alt+Shift+P) |
| Capture clean chart and attach | `⌥ ⇧ E` (Alt+Shift+E) |
| Record trade screen and tag to trade | `⌥ ⇧ R` (Alt+Shift+R) |
| Paste a screenshot into attachments | `⌘ V` |

See [`safari-extension/README.md`](./safari-extension/README.md) for customization options (opacity, idle fade, corner snapping, instant open, and window controls).

---

## Optional self-hosting configuration

The app works locally with zero configuration. If you self-host and want optional cloud features, copy the template file and fill in only the variables you need:

```bash
cp .env.example .env.local
```

Optional integrations supported via `.env.example`:

- **Google Drive Sync** — lets users sign in and store journal files in their own Google Drive using the limited `drive.file` scope (requires creating a Google Cloud OAuth 2.0 Web Application client with callback path `/api/auth/google/callback`).
- **Server-side AI defaults** — optionally configure a default OpenRouter key and model settings so Minato works before a user adds their own key.
- **Historical market data** — optionally configure a server-side market data API key for backtesting candles (never exposed to the browser).
- **Backtesting QR Remote** — optionally connect a Supabase project for Realtime sync between the desktop replay chart and a mobile device. See [`supabase/README.md`](./supabase/README.md) for local setup details.
- **Contact address** — optionally customize the public contact address displayed in the footer and privacy page.

See [`.env.example`](./.env.example) for the complete list of variable names and comments.

### Deploying to Vercel

1. Import this repository into Vercel (the official deployment is live at [https://edgebook-journal.vercel.app](https://edgebook-journal.vercel.app)).
2. Add any optional environment variables from `.env.example` under **Project Settings → Environment Variables**.
3. If you enable Google OAuth, add `https://<your-domain>/api/auth/google/callback` to your OAuth client's authorized redirect URIs.
4. Deploy.

The project includes a lightweight `/api/health` endpoint (returns health status with no personal data), scheduled refresh jobs in [`vercel.json`](./vercel.json), and a GitHub Actions workflow in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) that runs typechecking, unit tests, and a production build—plus optional post-deploy health checking and rollback when configured in your own repository settings.

---

## Scripts & testing

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server on port `3000` |
| `npm run build` | Create an optimized production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint checks via Next.js |
| `npm run typecheck` | Run TypeScript checks (`tsc --noEmit`) |
| `npm test` | Run the test suite (each test file runs in an isolated Node process) |
| `npm run eval:tagging` | Run the tagging evaluation script |

Before submitting a pull request:

```bash
npm run typecheck && npm test && npm run build
```

---

## Tech stack & project structure

- **Core:** Next.js 15 (App Router), React 19, TypeScript
- **UI & motion:** Tailwind CSS v4, Motion, GSAP, Lenis
- **State & persistence:** Zustand, IndexedDB (`idb-keyval`), optional Google Drive sync, optional Supabase Realtime
- **Charts & editing:** TradingView Lightweight Charts, Recharts, Tiptap

```text
.
├── src/
│   ├── app/
│   │   ├── (workspace)/    # Home, journal, analytics, lab, backtesting, practice, lessons, feed, friends, settings
│   │   ├── api/            # Server routes for auth, sync, Minato, market data, extension download, health
│   │   ├── backtesting/    # Standalone QR remote route
│   │   └── privacy/        # Privacy policy page
│   ├── components/         # Feature UI modules (journal, review, lessons, feed, lab, progress, backtesting, practice, ai, settings)
│   └── lib/                # State stores, analytics calculations, Minato engine, backtesting & storage layers
├── safari-extension/       # Edgebook Quick Plan browser extension (Safari, Brave, Chrome, Edge)
├── supabase/               # Optional local configuration and migrations for remote sync
├── scripts/                # Utility and evaluation scripts
└── tests/                  # Isolated test runner and unit/integration suites
```

---

## Privacy & security

- **Local-first ownership:** Trades, notes, screenshots, and settings live in your browser's IndexedDB or inside your own Google Drive (`drive.file` scope). Edgebook does not sell user data, show ads, or train models on your journal.
- **Browser-side AI keys:** API keys entered in **Settings → MINATO → AI Connection** stay in your browser's `localStorage` and are never written to the repository or synced to Drive.
- **Server-side isolation:** Optional server secrets are read only on the server and never sent to the client bundle.
- **Repository hygiene:** `.env.local`, private keys, local data directories, and personal backups are excluded via `.gitignore`. Never commit credentials or personal exports.

Read the full policy at [https://edgebook-journal.vercel.app/privacy](https://edgebook-journal.vercel.app/privacy).

---

## Feedback & contributions

Bug reports, feature ideas, and pull requests are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup, `.env.example` documentation, and PR guidelines, or pick up a [good first issue](https://github.com/kanakesh1234/Edgebook-journal/contribute).

---

## License

EdgeBook Journal is open-source software licensed under the [MIT License](./LICENSE).
