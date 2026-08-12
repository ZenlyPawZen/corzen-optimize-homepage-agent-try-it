# CLAUDE.md

Guidance for working in this repo.

## Non-negotiable rules

- **Never co-author code by Claude. Claude is never an author on code.** Do not add `Co-Authored-By: Claude …` trailers, and do not attribute commits, code, or authorship to Claude in any form.
- Repos carry only `main` and `dev` branches — no long-lived feature branches. Demo-repo changes ship via a short-lived feature branch → PR into `main`, then the branch is deleted.

## Project

Standalone Next.js (App Router) demo that runs a conversion audit of a visitor's homepage/landing page. Flow: email magic-link gate → chat intake → streamed AI audit report → optional save into a CorZen account. One of several sibling "agent try-it" demos that share one Supabase project and the CorZen backend.

## Commands

- `npm run dev` — local dev server
- `npm run build` — production build (runs `tsc` as part of it)
- `npm start` — serve the build
- `npx tsc --noEmit` — typecheck only

## Stack

Next.js App Router · React · TypeScript · Tailwind · Supabase (Postgres + Storage, accessed with the service-role key in API routes) · Anthropic SDK (streamed report generation) · Resend (magic-link + claim-link email) · Beehiiv sync (Supabase Edge Function).

## Architecture

- `app/` — App Router pages + API routes
  - Pages: `page.tsx` (intake landing), `chat/` (intake chat), `activate/` (magic-link activation), `report/[id]/` (server page + `ReportClient.tsx`)
  - API: `api/session/*` (create/save), `api/chat`, `api/generate` (streams and stores the audit), `api/claim/{request,status}` (save-to-account), `api/notion/*` (optional brand-voice import)
- `lib/` — `supabase-admin.ts`, `skill.ts` (prompt building), `email.ts`, `claim.ts` (Flow A dispatch), `notion-utils.ts`
- `migrations/` — SQL applied **manually** in the Supabase SQL editor (`001` table, `002` status, `003` claim columns)
- `supabase/functions/beehiiv-homepage-demo-sync/` — edge function

## Data model

Table `homepage_audit_sessions` (`email` is UNIQUE — one audit per email). Key columns: `status` (`pending` → `active` after the magic link is clicked), `report_content`, and the claim columns (`claimed_at`, `claimed_user_id`, `claim_marker`, `claim_token_hash`, `claim_token_expires_at`).

## Save-to-account claim flow (A/B/C)

The report page files the audit into a CorZen account via three flows: **A** existing account → auto-file (`dispatchClaim` after generation); **B** no account → emailed `?claim=<sessionId>.<token>` setup link; **C** later signup → CorZen `api/profile/update.ts` backfill. Feature-flagged by `CORZEN_CLAIM_ENDPOINT` + `CORZEN_CLAIM_SECRET`; if either is unset the panel falls back to a plain signup link. Diagnose failures via `homepage_audit_sessions.claim_marker` (`dispatched` / `ok` / `error:…` / `flowC:…` / `null` = flag off). CorZen-side endpoint: `api/voice/claim-homepage-audit-profile.ts`, filing under agent folder `audit-homepage` ("Audit Homepage").

## Environment

See `.env.example`. Requires Supabase keys, `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `NEXT_PUBLIC_APP_URL`, and for the claim flow: `CORZEN_CLAIM_ENDPOINT`, `CORZEN_CLAIM_SECRET` (must equal CorZen's `DEMO_CLAIM_SECRET`), `NEXT_PUBLIC_CORZEN_APP_URL`. Note: Vercel **Sensitive** env vars are write-only — they read back empty from `vercel env pull`, so absence in a pull does not mean absence in the runtime.

## Deploy topology

- **This demo repo** → Vercel; production serves `main`.
- **CorZen backend** is authored/tested in the `corzen-build` checkout but ships to the **`corzen` repo's `dev` branch** (`corzen-temp` remote → `ZenlyPawZen/corzen`); promote dev → prod in Vercel. `corzen-build` (`origin`) is a sandbox — mirror the same backend change there too (e.g. cherry-pick) to keep the repos in sync.

## Conventions

- Commit messages: `Area: summary` (e.g. `Report: …`, `Generate: …`).
- No em dashes in generated report copy or in prompts — enforced by post-generation stripping in `api/generate`. Also avoid the "it's not X, it's Y" construction.
