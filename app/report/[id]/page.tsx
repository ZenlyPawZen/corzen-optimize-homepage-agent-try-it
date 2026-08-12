import { notFound } from 'next/navigation';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import ReportClient from './ReportClient';

export const dynamic = 'force-dynamic';

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = getSupabaseAdmin();

  const { data: session } = await supabase
    .from('homepage_audit_sessions')
    .select('id, email, report_content, created_at, homepage_url, claimed_at')
    .eq('id', id)
    .single();

  if (!session || !session.report_content) notFound();

  // The panel shows which address the account will use, but the report URL is
  // shareable, so the full value stays on the server. A mask is enough for the
  // owner to recognise their own address and useless to anyone else.
  const maskedEmail = maskEmail(session.email);

  // Rendered from the stamp alone, never from "does an account exist". A row
  // with no claimed_at means the files are not there, whatever else is true,
  // so the panel cannot claim a save that did not happen.
  const alreadySaved = Boolean(session.claimed_at);

  // With the claim endpoint unconfigured the whole feature is off and the panel
  // falls back to the plain signup link.
  const claimEnabled = Boolean(process.env.CORZEN_CLAIM_ENDPOINT && process.env.CORZEN_CLAIM_SECRET);

  return (
    <ReportClient
      report={session.report_content}
      createdAt={session.created_at}
      homepageUrl={session.homepage_url ?? null}
      sessionId={session.id}
      maskedEmail={maskedEmail}
      alreadySaved={alreadySaved}
      claimEnabled={claimEnabled}
      corzenAppUrl={process.env.NEXT_PUBLIC_CORZEN_APP_URL ?? 'https://app.corzenhub.com'}
    />
  );
}

/** dana@meridianstudio.co -> d***@meridianstudio.co */
function maskEmail(email: string | null): string {
  if (!email) return '';
  const at = email.indexOf('@');
  if (at < 1) return '';
  return `${email[0]}***${email.slice(at)}`;
}
