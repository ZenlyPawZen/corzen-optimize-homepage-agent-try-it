-- Run this in your Supabase SQL editor after 002_add_session_status.sql
--
-- Adds the columns behind the "save this homepage audit to a CorZen account"
-- flows. All three flows (A auto-file for existing accounts, B emailed claim
-- link for new signups, C backfill on later signup) read or write these, so
-- nothing in that feature works until this migration is applied.
--
--   claimed_at             -- when the report was filed into My Files
--   claimed_user_id        -- the auth.users id it was filed under
--   claim_marker           -- diagnostic only; see below
--   claim_token_hash       -- SHA-256 of the claim-link token; the token itself
--                             only ever exists in the email and the URL
--   claim_token_expires_at -- 7 days from issue
--
-- All additive and nullable. Existing rows are unaffected: a NULL claimed_at
-- simply means "not claimed", the correct state for every pre-feature session.
--
-- Rollback:
--   ALTER TABLE homepage_audit_sessions
--     DROP COLUMN IF EXISTS claimed_at,
--     DROP COLUMN IF EXISTS claimed_user_id,
--     DROP COLUMN IF EXISTS claim_marker,
--     DROP COLUMN IF EXISTS claim_token_hash,
--     DROP COLUMN IF EXISTS claim_token_expires_at;

ALTER TABLE homepage_audit_sessions
  ADD COLUMN IF NOT EXISTS claimed_at             TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS claimed_user_id        UUID,
  ADD COLUMN IF NOT EXISTS claim_marker           TEXT,
  ADD COLUMN IF NOT EXISTS claim_token_hash       TEXT,
  ADD COLUMN IF NOT EXISTS claim_token_expires_at TIMESTAMPTZ;

-- ─── Why claim_marker exists ────────────────────────────────────────────────
-- Flow A fires from inside waitUntil() in app/api/generate/route.ts, after the
-- response stream has already closed. Whether the serverless runtime keeps the
-- function alive that long is not something the code can assert about itself,
-- and if it does not, the auto-save never runs and nothing anywhere reports a
-- failure — the panel just quietly never says "saved".
--
-- claim_marker records how far that post-stream work actually got:
--   'dispatched'  -- waitUntil ran and the outbound call was made
--   'ok'          -- CorZen accepted the claim
--   'error:<msg>' -- CorZen rejected it, or the call threw
--   'flowC:<...>' -- written by CorZen's backfill when it refuses a claim
--
-- Diagnostic only; no product behaviour reads it.

-- Serves the Flow C backfill, which scans for unclaimed rows by email.
CREATE INDEX IF NOT EXISTS homepage_audit_sessions_unclaimed_idx
  ON homepage_audit_sessions (email)
  WHERE claimed_at IS NULL;

-- ─── Why a token exists at all ──────────────────────────────────────────────
-- Report URLs are shareable, and the panel on that page offers to save the
-- audit into a CorZen account. Without a second factor, anyone holding a
-- forwarded link could create an account on the address that ran the demo and
-- inherit that person's report.
--
-- Rather than turning on project-wide Supabase email confirmation (which would
-- null the session signUp returns and break referral/invitation acceptance in
-- CorZen's CreateAccount.tsx), the check is scoped to exactly the case that
-- needs it: the token is mailed to the address the demo already verified via
-- its own magic link, and only a valid token authorises attaching to an account
-- that did not exist when the report was generated. Accounts that predate the
-- session need no token — they are existing customers, and only the real owner
-- can sign in to one.
CREATE INDEX IF NOT EXISTS homepage_audit_sessions_claim_token_idx
  ON homepage_audit_sessions (claim_token_hash)
  WHERE claim_token_hash IS NOT NULL;
