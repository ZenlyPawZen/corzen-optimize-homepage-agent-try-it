import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

/**
 * Reports whether a session's homepage audit has been filed into a CorZen
 * account yet.
 *
 * Exists because the report page is server-rendered once, while Flow A runs
 * after the generation stream closes. In practice that leaves a window of
 * roughly ten seconds where the page has already rendered from a null
 * claimed_at but the audit is about to be filed — long enough for the
 * visitor to land on the page and be offered a setup link they do not need.
 *
 * The client polls this briefly after mount and flips the panel when it turns
 * true, so most people never see the wrong state at all.
 *
 * Returns a single boolean and nothing else. Whoever holds the report URL can
 * already infer this from the panel, so it discloses nothing new — and
 * deliberately not the email, which the panel only ever shows masked.
 */
export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('sessionId');
  if (!sessionId) {
    return NextResponse.json({ error: 'Missing sessionId' }, { status: 400 });
  }

  try {
    const { data, error } = await getSupabaseAdmin()
      .from('homepage_audit_sessions')
      .select('claimed_at')
      .eq('id', sessionId)
      .maybeSingle();

    if (error) {
      console.error('[claim/status] lookup failed:', error);
      return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    return NextResponse.json({ claimed: Boolean(data.claimed_at) });
  } catch (err) {
    console.error('[claim/status] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
