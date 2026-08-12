'use client';

import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// ─── Headline Rewrite parsing ────────────────────────────────────────────────

type HeadlineRewrite = {
  current?: string;
  whyWeak?: string;
  rewritten?: string;
  whyStronger?: string;
  alternate?: string;
  raw: string;
};

function extractBlock(section: string, label: string): string | undefined {
  // Subsections are "#### Label" headings; capture until the next "####" or end.
  const pattern = new RegExp(
    `####\\s*${label}:?\\s*\\n([\\s\\S]*?)(?=\\n####|$)`,
    'i'
  );
  const match = section.match(pattern);
  if (!match) return undefined;
  return match[1].trim();
}

function stripQuoteMarkers(text: string | undefined): string | undefined {
  if (!text) return text;
  return text
    .split('\n')
    .map((line) => line.replace(/^>\s?/, '').trim())
    .filter(Boolean)
    .filter((line) => !/^-{3,}$/.test(line)) // drop trailing markdown hr (---)
    .join(' ')
    .replace(/^["""']+|["""']+$/g, '')
    .trim();
}

function extractHeadlineRewrite(report: string): HeadlineRewrite | null {
  const sectionMatch = report.match(
    /###\s*Headline Rewrite[^\n]*\n([\s\S]*?)(?=\n#{2,3}(?!#)|$)/i
  );
  if (!sectionMatch) return null;
  const section = sectionMatch[1];

  return {
    current: stripQuoteMarkers(extractBlock(section, 'Current')),
    whyWeak: extractBlock(section, "Why it'?s weak") || extractBlock(section, 'Why weak'),
    rewritten: stripQuoteMarkers(extractBlock(section, 'Rewritten')),
    whyStronger:
      extractBlock(section, "Why it'?s stronger") || extractBlock(section, 'Why stronger'),
    alternate: stripQuoteMarkers(extractBlock(section, 'Alternate version') || extractBlock(section, 'Alternate')),
    raw: section,
  };
}

// Strip the Headline Rewrite section out of the markdown so it doesn't render twice.
function stripHeadlineRewriteSection(report: string): string {
  return report.replace(
    /(\n|^)###\s*Headline Rewrite[^\n]*\n[\s\S]*?(?=\n#{2,3}(?!#)|$)/i,
    '\n'
  );
}

// ─── Headline Rewrite card ───────────────────────────────────────────────────

function HeadlineRewriteCard({ data }: { data: HeadlineRewrite }) {
  return (
    <section className="my-10">
      <h3 className="text-lg font-semibold text-corzen-purple mt-6 mb-4">Headline Rewrite</h3>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Current */}
        <div className="rounded-2xl border border-red-200 p-5" style={{ background: '#FEF2F2' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: '#B91C1C' }}>
            Current
          </p>
          {data.current ? (
            <p className="text-lg font-semibold leading-snug mb-3" style={{ color: '#111827' }}>
              "{data.current}"
            </p>
          ) : (
            <p className="text-sm italic mb-3" style={{ color: '#9CA3AF' }}>
              Headline not found in audit output.
            </p>
          )}
          {data.whyWeak && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#B91C1C' }}>
                Why it's weak
              </p>
              <p className="text-sm leading-relaxed" style={{ color: '#374151' }}>
                {data.whyWeak}
              </p>
            </div>
          )}
        </div>

        {/* Rewritten */}
        <div className="rounded-2xl border border-green-200 p-5" style={{ background: '#F0FDF4' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: '#15803D' }}>
            Rewritten
          </p>
          {data.rewritten ? (
            <p className="text-lg font-semibold leading-snug mb-3" style={{ color: '#111827' }}>
              "{data.rewritten}"
            </p>
          ) : (
            <p className="text-sm italic mb-3" style={{ color: '#9CA3AF' }}>
              Rewrite not found in audit output.
            </p>
          )}
          {data.whyStronger && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: '#15803D' }}>
                Why it's stronger
              </p>
              <p className="text-sm leading-relaxed" style={{ color: '#374151' }}>
                {data.whyStronger}
              </p>
            </div>
          )}
        </div>
      </div>

      {data.alternate && (
        <div
          className="mt-4 rounded-2xl border p-5"
          style={{ background: '#EFF6FF', borderColor: '#BFDBFE' }}
        >
          <p className="text-xs font-bold uppercase tracking-widest mb-2" style={{ color: '#1B56D6' }}>
            Alternate version
          </p>
          <p className="text-base font-medium leading-snug" style={{ color: '#111827' }}>
            "{data.alternate}"
          </p>
        </div>
      )}
    </section>
  );
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function ReportClient({
  report,
  createdAt,
  homepageUrl,
  sessionId,
  maskedEmail,
  alreadySaved = false,
  claimEnabled = false,
  corzenAppUrl = 'https://app.corzenhub.com',
}: {
  report: string;
  createdAt: string;
  homepageUrl?: string | null;
  sessionId?: string;
  maskedEmail?: string;
  alreadySaved?: boolean;
  claimEnabled?: boolean;
  corzenAppUrl?: string;
}) {
  const headlineRewrite = extractHeadlineRewrite(report);
  const reportWithoutHeadline = headlineRewrite
    ? stripHeadlineRewriteSection(report)
    : report;

  // Claim link request: idle → sending → sent, or error.
  const [claimState, setClaimState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  // Server-rendered from claimed_at, then corrected by the poll below.
  const [saved, setSaved] = useState(alreadySaved);

  async function handleRequestClaimLink() {
    if (!sessionId) return;
    setClaimState('sending');
    try {
      const res = await fetch('/api/claim/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json().catch(() => ({}));
      // The audit was already filed, so nothing was emailed. Saying "check
      // your inbox" here would promise a message that is never coming.
      if (body?.alreadyClaimed) {
        setSaved(true);
        return;
      }
      setClaimState('sent');
    } catch (err) {
      console.error('[report] claim link request failed:', err);
      setClaimState('error');
    }
  }

  // Flow A files the audit after the generation stream closes, so this page
  // can render before it lands and offer a setup link the visitor does not
  // need. Poll briefly to catch up, then give up rather than polling a page
  // someone has left open.
  useEffect(() => {
    if (saved || !claimEnabled || !sessionId) return;
    // Once they have acted, the panel belongs to that interaction.
    if (claimState !== 'idle') return;

    let cancelled = false;
    let attempts = 0;
    const MAX_ATTEMPTS = 12;
    const INTERVAL_MS = 3000;

    async function check() {
      if (cancelled) return;
      attempts += 1;
      try {
        const res = await fetch(`/api/claim/status?sessionId=${encodeURIComponent(sessionId!)}`);
        if (res.ok) {
          const body = await res.json();
          if (body?.claimed && !cancelled) {
            setSaved(true);
            return;
          }
        }
      } catch {
        // Transient failure. Keep trying; the panel is already showing a
        // reasonable state and a network blip should not change it.
      }
      if (!cancelled && attempts < MAX_ATTEMPTS) {
        timer = setTimeout(check, INTERVAL_MS);
      }
    }

    let timer = setTimeout(check, 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [saved, claimEnabled, sessionId, claimState]);

  function handleDownload() {
    window.print();
  }

  const date = new Date(createdAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const dateTime = new Date(createdAt).toLocaleString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="no-print border-b border-slate-100 px-6 py-4 sticky top-0 bg-white z-10">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img
              src="/corzen_logo_grey.png"
              alt="CorZen"
              className="w-5 h-5 object-contain"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = 'none';
              }}
            />
            <span className="text-base font-bold" style={{ color: '#111827' }}>
              CorZen
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400">{date}</span>
            <button
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
              style={{ background: '#1B56D6' }}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
              Download PDF
            </button>
          </div>
        </div>
      </header>

      {/* Report content — print header/footer live in thead/tfoot so the
          browser repeats them on every printed page with proper spacing */}
      <main className="print-content px-6 py-10">
        <table className="print-shell max-w-3xl mx-auto">
          {/* Per-page PDF header */}
          <thead className="print-shell-head">
            <tr>
              <td style={{ paddingTop: 24, paddingBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 10 }}>
                  <img
                    src="/corzen_logo_grey.png"
                    alt="CorZen"
                    style={{ width: 20, height: 20, objectFit: 'contain' }}
                  />
                  <span style={{ fontWeight: 700, fontSize: 15, color: '#111827' }}>CorZen</span>
                </div>
                <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: 0 }} />
              </td>
            </tr>
          </thead>

          {/* Per-page PDF footer */}
          <tfoot className="print-shell-foot">
            <tr>
              <td style={{ paddingTop: 16, paddingBottom: 24 }}>
                <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: '0 0 8px 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ flex: 1 }} />
                  <span style={{ color: '#6B7280', fontSize: 11 }}>Generated on {dateTime}</span>
                  <span style={{ flex: 1, textAlign: 'right', color: '#6B7280', fontSize: 11 }}>
                    corzenhub.com
                  </span>
                </div>
              </td>
            </tr>
          </tfoot>

          <tbody>
            <tr>
              <td>
                <div className="mb-2">
                  <h1 className="text-3xl font-bold tracking-tight" style={{ color: '#111827' }}>
                    Homepage Audit Report
                  </h1>
                  {homepageUrl && (
                    <p className="text-sm mt-1" style={{ color: '#4B5563' }}>
                      <a
                        href={homepageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                        style={{ color: '#1B56D6' }}
                      >
                        {homepageUrl}
                      </a>
                    </p>
                  )}
                </div>

                <div className="report-prose">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      h2: ({ children }) => (
                        <h2 className="text-2xl font-bold text-slate-900 mt-8 mb-3 border-b border-slate-100 pb-2">
                          {children}
                        </h2>
                      ),
                      h3: ({ children }) => (
                        <h3 className="text-lg font-semibold text-corzen-purple mt-6 mb-2">{children}</h3>
                      ),
                      table: ({ children }) => (
                        <div className="overflow-x-auto mb-6">
                          <table className="w-full border-collapse text-sm">{children}</table>
                        </div>
                      ),
                      th: ({ children }) => (
                        <th className="bg-corzen-purple-light text-corzen-purple font-semibold text-left px-3 py-2 border border-slate-200">
                          {children}
                        </th>
                      ),
                      td: ({ children }) => (
                        <td className="px-3 py-2 border border-slate-200 text-slate-700 align-top">{children}</td>
                      ),
                      blockquote: ({ children }) => (
                        <blockquote className="border-l-4 border-corzen-purple pl-4 italic text-slate-600 my-4">
                          {children}
                        </blockquote>
                      ),
                    }}
                  >
                    {reportWithoutHeadline}
                  </ReactMarkdown>
                </div>

                {headlineRewrite && <HeadlineRewriteCard data={headlineRewrite} />}
              </td>
            </tr>
          </tbody>
        </table>
      </main>

      {/* CTA — save this audit to a CorZen account (Flow A/B/C) */}
      <aside className="no-print border-t border-slate-100 px-6 py-8 mt-8" style={{ background: '#EFF6FF' }}>
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between">
          {saved ? (
            <>
              <div className="flex items-start gap-3.5 flex-1 min-w-[280px]">
                <div
                  className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-base font-bold"
                  style={{ background: '#DCFCE7', color: '#15803D' }}
                  aria-hidden="true"
                >
                  ✓
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.13em] mb-1" style={{ color: '#15803D' }}>
                    Already saved
                  </p>
                  <p className="font-semibold mb-1" style={{ color: '#111827' }}>
                    This is in your CorZen account
                  </p>
                  <p className="text-sm" style={{ color: '#4B5563' }}>
                    You already have an account for{' '}
                    <strong style={{ color: '#111827' }}>{maskedEmail}</strong>, so this homepage audit
                    was filed in My Files when the report finished. Sign in whenever you want it.
                  </p>
                </div>
              </div>
              <a
                href={`${corzenAppUrl.replace(/\/$/, '')}/my-files`}
                className="flex-shrink-0 text-white font-semibold px-5 py-2.5 rounded-lg text-sm transition-colors"
                style={{ background: '#1B56D6' }}
              >
                Open it in My Files →
              </a>
            </>
          ) : (
            <>
              <div className="flex-1 min-w-[280px]">
                <p
                  className="text-[10px] font-bold uppercase tracking-[0.13em] mb-1"
                  style={{ color: claimState === 'error' ? '#B91C1C' : '#1B56D6' }}
                >
                  {claimState === 'sent' ? 'Check your inbox' : 'Keep this audit'}
                </p>
                <p className="font-semibold mb-1" style={{ color: '#111827' }}>
                  {claimState === 'sent'
                    ? 'Your link is on its way'
                    : claimState === 'error'
                      ? 'We could not send your link'
                      : 'Save this audit to a free CorZen account'}
                </p>
                <p className="text-sm" style={{ color: '#4B5563' }}>
                  {claimState === 'sent' ? (
                    <>
                      We sent a link to <strong style={{ color: '#111827' }}>{maskedEmail}</strong>. Open it to
                      create your free account, and this audit will be waiting in My Files. The link works for
                      7 days.
                    </>
                  ) : claimState === 'error' ? (
                    <>
                      Something went wrong on our side. Your audit is safe, so you can try again, or download it
                      and create your account later.
                    </>
                  ) : claimEnabled && maskedEmail ? (
                    <>
                      Your account is free forever. We will email{' '}
                      <strong style={{ color: '#111827' }}>{maskedEmail}</strong>, the address you used for this
                      demo, so you can set it up in a couple of clicks.
                    </>
                  ) : (
                    <>Create a free CorZen account to save, revisit, and re-run your homepage audit over time.</>
                  )}
                </p>
              </div>

              {claimState === 'sent' ? null : claimEnabled && sessionId ? (
                <button
                  type="button"
                  onClick={handleRequestClaimLink}
                  disabled={claimState === 'sending'}
                  className="flex-shrink-0 text-white font-semibold px-5 py-2.5 rounded-lg text-sm transition-colors disabled:cursor-default"
                  style={{
                    background: claimState === 'sending' ? '#E5E7EB' : '#1B56D6',
                    color: claimState === 'sending' ? '#4B5563' : '#fff',
                  }}
                >
                  {claimState === 'sending'
                    ? 'Sending'
                    : claimState === 'error'
                      ? 'Try again'
                      : 'Email me a setup link →'}
                </button>
              ) : (
                <a
                  href={`${corzenAppUrl.replace(/\/$/, '')}/login`}
                  className="flex-shrink-0 text-white font-semibold px-5 py-2.5 rounded-lg text-sm transition-colors"
                  style={{ background: '#1B56D6' }}
                >
                  Create Free Account →
                </a>
              )}
            </>
          )}
        </div>
      </aside>

      <p className="no-print text-center text-xs text-slate-400 py-4">
        Your audit is saved securely. No account needed to download.
      </p>
    </div>
  );
}
