import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen } from 'lucide-react';
import { docsSections } from '../../content/docs.js';
import { renderMarkdown } from '../../utils/markdown.js';
import { Badge, Card, SectionHeader } from '../../components/ui.jsx';

export function Docs() {
  return (
    <div className="relative mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft opacity-70" />
      <SectionHeader
        eyebrow="Documentation"
        title="Everything you need to get productive"
        description="Setup, invitation codes, security and frequently asked questions. Available in English and Burmese where it matters."
      />

      <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="h-fit rounded-2xl border border-line bg-surface p-4 shadow-soft lg:sticky lg:top-24">
          <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted">On this page</p>
          <nav className="space-y-1">
            {docsSections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="block rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:bg-elevated hover:text-ink"
              >
                {section.title}
              </a>
            ))}
          </nav>
        </aside>

        <div className="space-y-5">
          {docsSections.map((section) => (
            <Card key={section.id} id={section.id} className="scroll-mt-24">
              <div
                className="prose-mx max-w-none"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(section.body) }}
              />
            </Card>
          ))}
          <Card className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold text-ink">Still stuck?</h2>
              <p className="text-sm text-muted">Send us a message and we will help you out.</p>
            </div>
            <Link to="/feedback" className="btn-primary">
              Contact support <ArrowRight className="h-4 w-4" />
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
}
