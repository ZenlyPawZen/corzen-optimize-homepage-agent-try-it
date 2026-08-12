import { NextRequest, NextResponse } from 'next/server';
import { createHash, randomBytes } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { sendClaimLink } from '@/lib/email';

/**
 * Issues a claim link so a visitor can attach their homepage audit to a NEW
 * CorZen account.
 *
 * The security of the whole feature sits in one line below: the email address
 * comes from the session row, never from the request. A report URL is
 * shareable, so anyone can call this — but the link only ever lands in the
 * inbox that ran the demo, which is the inbox the demo already verified with
 * its own magic link.
 *
 * Existing CorZen accounts do not come through here at all. Their audit is
 * filed automatically the moment the report finishes (see lib/claim.ts), on
 * the reasoning that an account predating the session can only be signed into
 * by its real owner.
 */

const TOKEN_TTL_DAYS = 7;

/** Store only the hash. The token itself exists in the email and nowhere else. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function POST(req: NextRequest) {
  try {
    const { sessionId } = (await req.json()) as { sessionId?: string };
    if (!sessionId) {
      return NextResponse.json({ error: 'Missing sessionId' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();

    const { data: session, error } = await supabase
      .from('homepage_audit_sessions')
      .select('id, email, status, report_content, claimed_at')
      .eq('id', sessionId)
      .maybeSingle();

    if (error) {
      console.error('[claim/request] lookup failed:', error);
      return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
    }
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    // 'active' means they clicked the demo's own magic link. Without that we
    // have no evidence they control this address, and mailing a claim link to
    // it would be doing an unverified address a favour it did not ask for.
    if (session.status !== 'active') {
      return NextResponse.json({ error: 'Session is not active' }, { status: 409 });
    }
    if (!session.report_content) {
      return NextResponse.json({ error: 'No report to claim yet' }, { status: 409 });
    }

    // Already filed. Say so rather than sending a link that would no-op.
    if (session.claimed_at) {
      return NextResponse.json({ alreadyClaimed: true });
    }

    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const { error: updateError } = await supabase
      .from('homepage_audit_sessions')
      .update({ claim_token_hash: hashToken(token), claim_token_expires_at: expiresAt })
      .eq('id', session.id);

    if (updateError) {
      console.error('[claim/request] token store failed:', updateError);
      return NextResponse.json({ error: 'Could not issue a link' }, { status: 500 });
    }

    // Issuing a fresh token invalidates any previous one, since only the last
    // hash is kept. Pressing the button twice is safe; the newest email wins.
    const corzenAppUrl = process.env.NEXT_PUBLIC_CORZEN_APP_URL ?? 'https://app.corzenhub.com';

    // Sent after the response so a slow mail provider cannot stall the button.
    // The row already carries the token, so a send failure is recoverable by
    // pressing the button again.
    waitUntil(
      sendClaimLink(session.email, session.id, token, corzenAppUrl).catch((err) =>
        console.error('[claim/request] send failed:', err),
      ),
    );

    // Deliberately does not echo the address back. The panel already shows a
    // masked version, and returning the full value here would hand it to
    // whoever opened a forwarded report link.
    return NextResponse.json({ sent: true });
  } catch (err) {
    console.error('[claim/request] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
