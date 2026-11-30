import { Card, PageHeader } from '../../components/ui.jsx';
import { privacySections } from '../../content/privacy.js';
import { renderMarkdown } from '../../utils/markdown.js';

export function Privacy() {
  return (
    <div className="relative mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft opacity-60" />
      <PageHeader
        eyebrow="Legal"
        title="Privacy Policy"
        description="Last updated: July 2026. How MultiX 07 collects, uses and protects your information."
      />
      <Card variant="elevated">
        <div className="prose-mx max-w-none">
          <p>
            At <strong>MultiX 07</strong>, one of our main priorities is the privacy of our visitors
            and users. This policy explains what we collect and how we use it.
          </p>
          {privacySections.map((section) => (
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
