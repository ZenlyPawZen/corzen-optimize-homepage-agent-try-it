# Save homepage audit to a CorZen account — claim flow

**Shipped:** 2026-08-12
**Repos touched:** `corzen-optimize-homepage-agent-try-it` (this demo) and `corzen`
(the CorZen app; authored/tested in the `corzen-build` sandbox).

## Problem

On the finished report page the button at the very bottom (`Create Free
Account →`) linked straight to `app.corzenhub.com/login` and did **nothing** with
the audit. A visitor who clicked it landed on a generic login screen; the
homepage audit they just generated was left behind. This ports the mechanism the
Brand Voice / LinkedIn / SEO demos already use.

## The three flows

| Flow | When | What happens |
|------|------|--------------|
| **A** | Report finishes, email **already** has a CorZen account | The demo pings CorZen after the generation stream closes (`lib/claim.ts` → `dispatchClaim`); CorZen files the audit into My Files. The panel flips to "Already saved" via a short status poll. Visitor clicks nothing. |
| **B** | Report finishes, email has **no** account | Panel shows "Email me a setup link". CorZen mails a `?claim=<sessionId>.<token>` link; signing up through it files the audit. |
| **C** | Visitor signs up **later** (any route) | CorZen `api/profile/update.ts` backfills any unclaimed demo session for that address on profile completion. Also the retry path for a failed A or B. |

### Security model

- The delivery email **always comes from the session row**, never the request
  body. A forwarded report URL can trigger the button, but the link only ever
  lands in the inbox that ran the demo (already verified via the demo's magic link).
- **Accounts older than the session** need no token — only their real owner can
  sign in. **Accounts newer than the session** require the emailed token.
- The token is stored only as a **SHA-256 hash**, consumed (hash cleared) on
  first successful claim, making the link single-use.
- All claim endpoints are **idempotent on `claimed_at`** — retries are no-ops.

## Changes — demo (`corzen-optimize-homepage-agent-try-it`)

1. `migrations/003_add_claim_columns.sql` — `claimed_at`, `claimed_user_id`,
   `claim_marker`, `claim_token_hash`, `claim_token_expires_at` + partial indexes.
   **Run manually in the Supabase SQL editor.**
2. `lib/claim.ts` — `dispatchClaim(sessionId)` (Flow A). Never throws; records
   progress in `claim_marker`.
3. `lib/email.ts` — `sendClaimLink()` (Flow B email → CorZen
   `/create-account?claim=<sessionId>.<token>`).
4. `app/api/claim/request/route.ts` — issues the token and mails the link; email
   read from the row; returns `{ alreadyClaimed: true }` when already filed.
5. `app/api/claim/status/route.ts` — returns `{ claimed: boolean }` so the report
   page can catch up to a Flow A save that lands after render.
6. `app/api/generate/route.ts` — after saving `report_content`, fires
   `waitUntil(dispatchClaim(sessionId))`.
7. `app/report/[id]/page.tsx` + `ReportClient.tsx` — three-state save panel
   (idle / sent / error, plus an "already saved" state) replacing the static CTA.

**Feature flag / off switch:** with `CORZEN_CLAIM_ENDPOINT` or
`CORZEN_CLAIM_SECRET` unset, auto-save is inert and the panel falls back to the
plain `Create Free Account →` link.

## Changes — CorZen (`corzen` repo `dev`)

8. `api/voice/claim-homepage-audit-profile.ts` — near-copy of the SEO sibling.
   Reads `homepage_audit_sessions`, files one PDF. Uses:
   ```ts
   const AGENT_ID   = 'audit-homepage';   // matches the in-app agent
   const AGENT_NAME = 'Audit Homepage';   // registry name → folder name
   ```
   `getOrCreateAgentSubfolder` keys off `agent_id`, so a claimed demo report lands
   in the same "Audit Homepage" folder under "Agent output" as a native run.
9. `api/profile/update.ts` — one new `DEMO_CLAIMS` entry:
   ```ts
   { table: 'homepage_audit_sessions', endpoint: '/api/voice/claim-homepage-audit-profile', label: 'homepage audit' },
   ```

## Deploy topology

- **Demo** → Vercel; production serves `main`.
- **CorZen backend** ships to the **`corzen` repo `dev`** (`corzen-temp` remote →
  `ZenlyPawZen/corzen`); promote dev → prod in Vercel. The `corzen-build`
  checkout is a sandbox (`origin`) — mirror the same change there (cherry-pick) to
  keep the repos in sync. Ship the backend **before** the demo so the endpoint
  exists when the demo's flag flips on.

## Config checklist

- [ ] Run `migrations/003_add_claim_columns.sql` on the shared Supabase project.
- [ ] Demo Vercel project (Production scope): `CORZEN_CLAIM_ENDPOINT`
      (`https://app.corzenhub.com/api/voice/claim-homepage-audit-profile`),
      `CORZEN_CLAIM_SECRET`, `NEXT_PUBLIC_CORZEN_APP_URL`, `RESEND_API_KEY`.
- [ ] `CORZEN_CLAIM_SECRET` **must equal** CorZen's `DEMO_CLAIM_SECRET`.
- [ ] After setting env vars, trigger a **fresh build** (not a promote of an older
      build) so the values are baked into the serving deployment.

## Diagnostics & gotchas

- Diagnose failures via `homepage_audit_sessions.claim_marker`: `dispatched` =
  runtime killed Flow A mid-flight; `error:…` = CorZen refused; `flowC:…` =
  backfill refusal; `null` = the feature flag was off (env vars not seen by the
  runtime at generation time).
- **`dispatchClaim` fires once, at generation time.** A session generated while
  the env vars were missing keeps `claim_marker = null` forever; re-run a fresh
  audit rather than expecting an old session to self-heal.
- **Vercel Sensitive env vars are write-only.** They read back empty from
  `vercel env pull` / the dashboard, so an empty pull does **not** mean the value
  is unset. Verify by runtime behaviour (does the report page render the panel
  button instead of the plain link?), not by reading the value back.
