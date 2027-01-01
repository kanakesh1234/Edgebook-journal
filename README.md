# Edgebook

Edgebook is a local-first trading journal, prop-firm risk lab, practice arena, backtesting replay workspace, and AI trading companion (**Minato**).

## Quick Start (Zero API Keys Required)

Edgebook runs locally out of the box using IndexedDB in your browser—no database, Google Drive, or AI key is required to explore it.

```bash
git clone https://github.com/kanakesh1234/Edgebook-journal.git
cd Edgebook-journal
npm install
npm run dev
```

Open `localhost:3000` in your browser.

## Connecting AI in Minato (BYOK & Local Agent Connect)

You can connect Minato to your own AI model directly inside **Settings → MINATO → AI Connection** (or click **Connect AI** inside Minato):

- **OpenRouter:** One API key gives access to free models (`openrouter/free`) as well as Claude, GPT, and Gemini.
- **OpenAI (ChatGPT API):** Connect your own OpenAI API key (`gpt-4o-mini`, `gpt-4.1`, etc.).
- **Google Gemini API:** Connect your own Google AI Studio API key (`gemini-2.5-flash`, etc.).
- **Local / Agent Connect:** Point Minato to any local OpenAI-compatible model or agent bridge (such as Ollama or LM Studio).

Your browser-entered API key is stored only in your browser's `localStorage` and proxied per request—never committed to Git or synced to Google Drive.

Alternatively, for self-hosted deployments, set `OPENROUTER_API_KEY` in `.env.local` (see `.env.example`).

## Optional: Google Drive Sync & Self-Hosting

Copy `.env.example` to `.env.local` and fill in only what you need:

```bash
cp .env.example .env.local
```

1. **Google Drive Sync (Optional):** Create an OAuth 2.0 Web Application credential in Google Cloud Console with the `drive.file` scope, set your callback URI to `/api/auth/google/callback`, and add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and a random `GOOGLE_TOKEN_SECRET` to `.env.local`.
2. **Backtesting Remote Sync (Optional):** Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` if you want QR remote chart control.
3. **Contact Email (Optional):** Set `NEXT_PUBLIC_CONTACT_EMAIL` to customize the footer and privacy contact email.

## Scripts

- `npm run dev` — Start the local development server
- `npm run typecheck` — Run TypeScript checks
- `npm test` — Run the test suite
- `npm run build` — Build for production

## Security

Never commit `.env.local`, private keys, or personal backups. All local secrets and agent folders are excluded via `.gitignore`.
