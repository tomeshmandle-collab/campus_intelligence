import React from 'react';

export interface AboutPageProps {
  onNavigate?: (path: string) => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onNavigate }) => {
  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-8">
      {/* Header */}
      <header className="border-b border-slate-200 pb-6 pt-2 space-y-2">
        <div className="inline-flex items-center space-x-2 text-indigo-600 font-semibold text-xs tracking-wider uppercase">
          <span>Centre for Artificial Intelligence</span>
          <span>&bull;</span>
          <span>Kirori Mal College, University of Delhi</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          About CAI Campus Intelligence
        </h1>
        <p className="text-sm sm:text-base text-slate-600 max-w-2xl leading-relaxed">
          An official digital notice intelligence portal built to help students, faculty, and staff
          discover deadlines, verify circular updates, and inspect source-faithful summaries from
          official Kirori Mal College notices.
        </p>
      </header>

      {/* Core Pillars */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6" aria-label="System Architecture and Guarantees">
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-3">
          <div className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
            </svg>
          </div>
          <h2 className="text-base font-bold text-slate-900">
            Source-Faithful Extraction &amp; Provenance
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Every notice is ingested from its official PDF circular. Key dates, target audiences,
            and action steps are extracted with page-level provenance and reviewed by college staff
            before publication.
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-3">
          <div className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
            </svg>
          </div>
          <h2 className="text-base font-bold text-slate-900">
            Controlled Document Access &amp; Lifecycle Tracking
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Amended, superseded, or cancelled circulars are explicitly linked to newer notices so
            you never rely on outdated instructions. Original PDFs are served via short-lived
            signed download links.
          </p>
        </div>
      </section>

      {/* Official Disclaimer */}
      <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 sm:p-6 space-y-2">
        <h2 className="text-sm font-bold text-amber-900 uppercase tracking-wide">
          Official Institutional Disclaimer
        </h2>
        <p className="text-sm text-amber-900/90 leading-relaxed">
          Extracted notice information, summaries, and deadline highlights are derived from official
          college notices. Always verify critical dates, fee amounts, and eligibility criteria with
          the original signed PDF document before taking formal action. If you spot a discrepancy,
          use the <strong>Report an Issue</strong> button on any notice page to notify the editorial team.
        </p>
      </section>

      {/* Quick Navigation */}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <a
          href="/notices"
          onClick={(e) => handleNav(e, '/notices')}
          className="inline-flex items-center px-4 py-2 rounded-lg text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors shadow-sm"
        >
          Browse Official Notices
        </a>
        <a
          href="/search"
          onClick={(e) => handleNav(e, '/search')}
          className="inline-flex items-center px-4 py-2 rounded-lg text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition-colors shadow-sm"
        >
          Search &amp; Ask Questions
        </a>
      </div>
    </div>
  );
};

export default AboutPage;
