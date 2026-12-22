import { Page } from "@/components/library/page.tsx";
import { cx } from "@/components/ui/cx.ts";
import { EmptyState, PageHeader } from "@/components/ui/page-header.tsx";
import { hub, orNotFound } from "@/lib/hub.ts";
import { markdown } from "@/lib/markdown.ts";
import styles from "./spec.module.css";

export const metadata = { title: "Design spec" };

/** First definition of every custom property: the light theme, by convention. */
function parseTokens(css: string) {
  const seen = new Map<string, string>();
  for (const [, name, value] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) if (!seen.has(name!)) seen.set(name!, value!.trim());
  const all = [...seen];
  const known = (n: string) => n.startsWith("--color-") || n.startsWith("--font-");
  return { colors: all.filter(([n]) => n.startsWith("--color-")), fonts: all.filter(([n]) => n.startsWith("--font-")), others: all.filter(([n]) => !known(n)) };
}

export default async function SpecPage({ params }: { params: Promise<{ project: string; set: string }> }) {
  const { spec, tokens } = await orNotFound(hub().spec(await params));
  const { colors, fonts, others } = parseTokens(tokens);
  const hasTokens = colors.length + fonts.length + others.length > 0;
  return (
    <main className="main">
      <Page>
        <PageHeader title="Design spec" />
        <div className={cx(styles.columns, hasTokens && styles.with)}>
          {hasTokens && (
            <aside data-glide className={styles.tokens} aria-label="Design tokens">
              {colors.length > 0 && (
                <section>
                  <h2>Colour</h2>
                  <div className={styles.colors}>
                    {colors.map(([name, value]) => (
                      <div key={name} className={styles.color}>
                        <i style={{ background: value }} />
                        <span>
                          {name.replace("--color-", "")}
                          <small>{value}</small>
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {fonts.length > 0 && (
                <section>
                  <h2>Type</h2>
                  {fonts.map(([name, value]) => (
                    <p key={name} className={styles.font} style={{ fontFamily: value }}>
                      The quick brown fox
                      <small>
                        {name.replace("--font-", "")}: {value}
                      </small>
                    </p>
                  ))}
                </section>
              )}
              {others.length > 0 && (
                <section>
                  <details>
                    <summary>{others.length} other tokens</summary>
                    {others.map(([name, value]) => (
                      <div key={name} className={styles.other}>
                        {name}
                        <small>{value}</small>
                      </div>
                    ))}
                  </details>
                </section>
              )}
            </aside>
          )}
          {spec.trim() ? (
            <article className={styles.prose} data-glide dangerouslySetInnerHTML={{ __html: markdown(spec) }} />
          ) : (
            <EmptyState icon="book" title="Nothing written yet">
              The agent writes the agreed design language here, in <code>SPEC.md</code>.
            </EmptyState>
          )}
        </div>
      </Page>
    </main>
  );
}
