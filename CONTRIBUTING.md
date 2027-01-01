# Contributing to EdgeBook Journal

Thanks for your interest in contributing to **EdgeBook Journal**! Whether you are a trader who spotted a workflow improvement or a developer looking for a `good first issue`, pull requests and bug reports are always welcome.

---

## Quick local setup

**Prerequisites:** [Node.js 22+](https://nodejs.org/) and `npm`.

```bash
git clone https://github.com/kanakesh1234/Edgebook-journal.git
cd Edgebook-journal
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app runs local-first in your browser's IndexedDB — **no environment variables, database, or API keys are required** to develop or test locally.

---

## Environment variables (`.env.example`)

Every variable in `.env.example` is **optional**. Copy it to `.env.local` (`cp .env.example .env.local`) only if you are working on an integration that needs it:

| Variable | Feature | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Footer / Privacy page | Public contact address shown in the UI (defaults to `support@edgebook.app`). |
| `GOOGLE_CLIENT_ID` | Google Drive Sync | Google Cloud OAuth 2.0 Web Client ID for optional Drive backup (`drive.file` scope). |
| `GOOGLE_CLIENT_SECRET` | Google Drive Sync | OAuth client secret (server-side only, never exposed to the browser). |
| `GOOGLE_REDIRECT_URI` | Google Drive Sync | Optional explicit callback URL (`<origin>/api/auth/google/callback`); derived automatically when unset. |
| `GOOGLE_TOKEN_SECRET` | Google Drive Sync | Random secret for signing session cookies and encrypting stored refresh tokens (falls back to `GOOGLE_CLIENT_SECRET`). |
| `ADMIN_GOOGLE_REFRESH_TOKEN` | Friends registry | Optional server-side Drive refresh token for the shared friend/handle lookup registry. |
| `OPENROUTER_API_KEY` | Minato AI | Optional server-side default OpenRouter key so Minato works before a user adds their own key in Settings. |
| `MINATO_MODEL` | Minato AI | Primary OpenRouter model ID for Minato (defaults to `nvidia/nemotron-3-ultra-550b-a55b:free`). |
| `MINATO_FALLBACK_MODEL` | Minato AI | Fallback OpenRouter model ID if the primary model fails (`openrouter/free`). |
| `MINATO_MODELS` | Minato AI | Comma-separated model list offered by the server-side Minato route. |
| `MINATO_VISION_MODEL` | Minato AI | Optional vision-capable model ID for chart screenshot analysis. |
| `LSE_API_KEY` | Backtesting | Optional server-side market data API key for fetching historical replay candles. |
| `NEXT_PUBLIC_SUPABASE_URL` | Backtesting QR Remote | Optional Supabase project URL for Realtime desktop-to-phone remote sync. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Backtesting QR Remote | Optional Supabase anon/publishable key for the Realtime client. |
| `SUPABASE_RLS_JWT_PRIVATE_KEY` | Backtesting QR Remote | Optional server-side JWT signing key for scoped Realtime room tokens. |
| `SUPABASE_RLS_JWT_KEY_ID` | Backtesting QR Remote | Optional key ID matching `SUPABASE_RLS_JWT_PRIVATE_KEY`. |

Never commit `.env.local`, API keys, or personal trade exports.

---

## Finding something to work on

1. Browse [good first issues](https://github.com/kanakesh1234/Edgebook-journal/contribute) for small, self-contained tasks.
2. Comment on an issue before starting so nobody duplicates your work.
3. For larger features or UI redesigns, open an issue first to align on scope.

---

## Before opening a pull request

Run the same checks that CI runs:

```bash
npm run typecheck && npm test && npm run build
```

### PR checklist

- Keep PRs focused on one fix or feature.
- Add or update unit tests in `tests/` when changing logic.
- Include a short screenshot or screen recording for UI changes (desktop and mobile if relevant).
- Follow the existing TypeScript, Tailwind CSS v4, and Next.js App Router conventions in `src/`.
