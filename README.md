# Dukaan Assistant on Next.js (AWT Assignment 4)

The Assignment 3 WhatsApp voice bookkeeping assistant (FA23-BCS-023, `class-assignment`), moved to a
Next.js 16 app and then hardened for Assignment 4 ("Security concerns of a Next.js frontend
application and their mitigation").

* `main` history: commit 1 is the straight port (the **before** state), commit 2 adds the
  security mitigations (the **after** state). `git diff HEAD~1 -- src next.config.ts` shows every change.
* Evidence: `docs/evidence/before/` and `docs/evidence/after/` (curl output, grep of the build, screenshots).

## Run locally

```powershell
npm install
copy .env.example .env.local   # then fill SESSION_SECRET, and set ALLOW_INSECURE_COOKIE=1 for http://localhost
npm run build
npm start                      # http://localhost:3000, log in with 923001234567 / 4821
```

## Deploy to Vercel

1. Push this folder to GitHub and import it in Vercel (framework: Next.js).
2. Add the variables from `.env.example` in Project Settings → Environment Variables
   (at least `OWNER_ACCOUNTS` and `SESSION_SECRET`; do **not** add `ALLOW_INSECURE_COOKIE`).
3. Deploy. The SQLite file lives in `/tmp` on Vercel, so demo data resets when the function restarts.

## Reproduce the evidence

```bash
bash scripts/evidence.sh http://localhost:3000 docs/evidence/after   # with OWNER_PIN=4821 ATTACKER_PIN=7310
bash scripts/secret-scan.sh docs/evidence/after http://localhost:3000
```

## What changed for security

| Mitigation | Where |
|---|---|
| Security headers, no `X-Powered-By` | `next.config.ts` |
| Nonce-based Content-Security-Policy, optimistic auth redirect | `src/proxy.ts` |
| XSS: `dangerouslySetInnerHTML` replaced by React elements | `src/lib/wa-format.tsx`, `src/components/chat-simulator.tsx` |
| OpenAI key out of the browser (`NEXT_PUBLIC_` removed, `/api/tts` handler) | `src/app/api/tts/route.ts` |
| Only three booleans passed Server → Client (was the whole config) | `src/app/page.tsx` |
| Signed httpOnly session cookie, login with rate limit | `src/lib/session.ts`, `src/app/api/auth/*` |
| Authorization inside every Route Handler, owner from session not body | `src/lib/api.ts`, `src/app/api/**` |
| zod validation with `.strict()`, consistent 400s, no stack traces | `src/lib/schemas.ts`, `src/lib/api.ts` |
| Origin check (CSRF) on state-changing handlers | `src/lib/api.ts` |
| Rate limiting (429 + Retry-After) | `src/lib/rate-limit.ts` |
| WhatsApp webhook fails closed without the app secret in production | `src/lib/assistant/whatsapp/cloudApi.ts` |
