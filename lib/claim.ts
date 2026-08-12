/**
 * Flow A: hand a finished homepage audit to CorZen so it lands in the
 * visitor's My Files without them clicking anything.
 *
 * This only fires for addresses that already have a CorZen account. Visitors
 * without one get the button instead (Flow B), and anyone who signs up later is
 * caught by the backfill in CorZen's api/profile/update.ts (Flow C).
 *
 * Two things about this file are deliberate and easy to "fix" into breakage:
 *
 * 1. It sends a session id and nothing else. Both apps point at the same
 *    Supabase project, so CorZen reads the email and report straight from the
 *    row. No profile data crosses the wire.
 *
 * 2. It never throws. The caller runs it after the response stream has closed,
 *    where an exception has nowhere to surface. Failures are written to
 *    claim_marker instead, which is what makes them findable afterwards.
 */

import { getSupabaseAdmin } from './supabase-admin';

/** Values written to homepage_audit_sessions.claim_marker. */
export type ClaimMarker = 'dispatched' | 'ok' | `error:${string}`;

function markerFor(err: unknown): ClaimMarker {
  const msg = err instanceof Error ? err.message : String(err);
  // Keep it short; this column is for diagnosis, not for storing stack traces.
  return `error:${msg.slice(0, 180)}`;
}

async function setMarker(sessionId: string, marker: ClaimMarker): Promise<void> {
  try {
    await getSupabaseAdmin()
      .from('homepage_audit_sessions')
      .update({ claim_marker: marker })
      .eq('id', sessionId);
  } catch (err) {
    // The marker is diagnostic. If writing it fails we have nothing better to
    // do than log, and we must not take down the claim attempt with it.
    console.error('[claim] failed to write claim_marker:', marker, err);
  }
}

/**
 * Ask CorZen to file this session's homepage audit.
 *
 * Resolves either way. Check claim_marker on the row to find out what happened.
 */
export async function dispatchClaim(sessionId: string): Promise<void> {
  const endpoint = process.env.CORZEN_CLAIM_ENDPOINT;
  const secret = process.env.CORZEN_CLAIM_SECRET;

  // Feature flag. With either value unset the whole auto-save is inert and the
  // report page falls back to the plain signup button, so a half-configured
  // deploy degrades quietly instead of erroring on every generation.
  if (!endpoint || !secret) return;

  // Written before the outbound call, so a row stuck on 'dispatched' means the
  // runtime killed us mid-flight rather than CorZen refusing the claim.
  await setMarker(sessionId, 'dispatched');

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ sessionId }),
      // Well inside the platform's post-response budget. Without this a hung
      // CorZen would hold the function open until the runtime reaps it, and
      // the marker would never advance past 'dispatched'.
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      await setMarker(sessionId, markerFor(new Error(`${res.status} ${detail}`.trim())));
      console.error('[claim] CorZen rejected the claim:', res.status, detail);
      return;
    }

    // CorZen stamps claimed_at and claimed_user_id itself, inside the same
    // transaction as the file write. We only record that the call succeeded,
    // so the stamp always means "files are actually there".
    await setMarker(sessionId, 'ok');
  } catch (err) {
    await setMarker(sessionId, markerFor(err));
    console.error('[claim] dispatch failed:', err);
  }
}
