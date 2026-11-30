import { Card, PageHeader } from '../../components/ui.jsx';
import { termsSections } from '../../content/terms.js';
import { renderMarkdown } from '../../utils/markdown.js';

export function Terms() {
  return (
    <div className="relative mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft opacity-60" />
      <PageHeader
        eyebrow="Legal"
        title="Terms of Service"
        description="Last updated: July 2026. Please read these terms before using MultiX 07."
      />
      <Card variant="elevated">
        <div className="prose-mx max-w-none">
          <p>
            Welcome to <strong>MultiX 07</strong>. By accessing our website, redeeming invitation
            codes or using our desktop client, you agree to be bound by these terms.
          </p>
          {termsSections.map((section) => (
            <section key={section.title}>
              <h2>{section.title}</h2>
              <div dangerouslySetInnerHTML={{ __html: renderMarkdown(section.body) }} />
            </section>
          ))}
        </div>
      </Card>
    </div>
  );
}
