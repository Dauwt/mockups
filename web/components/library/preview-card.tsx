"use client";
/** Offers a set, a page or a round by its picture. The one card of the app: `row` is its compact form. */
import { Children, type ReactNode } from "react";
import type { SetRef } from "@core/library.ts";
import { coverTheme, coverUrl } from "@core/urls.ts";
import type { Cover } from "@core/views.ts";
import { useContentOrigin } from "@/lib/client.tsx";
import { useSetting } from "@/lib/settings.tsx";
import { MiniFrame } from "../mini-frame.tsx";
import { NavLink } from "../nav-link.tsx";
import { cx } from "../ui/cx.ts";
import { Icon } from "../ui/icon.tsx";
import { LiveDot } from "../ui/status.tsx";
import styles from "./preview-card.module.css";

interface Props {
  refs: SetRef;
  href: string;
  cover: Cover | null | undefined;
  title: string;
  /** Who has to act next, and what the card says about it. */
  state?: { who: "user" | "agent"; label: string } | null | undefined;
  /** A line between the title and the facts. */
  detail?: string | undefined;
  /** The facts at the bottom, separated by dots. */
  children?: ReactNode;
  row?: boolean;
}

export function PreviewCard({ refs, href, cover, title, state, detail, children, row }: Props) {
  return (
    <NavLink className={cx(styles.card, row && styles.row)} href={href} data-glide>
      <Picture refs={refs} cover={cover} quiet={row} />
      <span className={styles.text}>
        <span className={styles.title}>
          <span title={title}>{title}</span>
        </span>
        {detail && (
          <span className={styles.detail} title={detail}>
            {detail}
          </span>
        )}
        <span className={styles.meta}>
          {state && (
            <span>
              <span className={cx(styles.state, styles[state.who])}>
                <LiveDot who={state.who} />
                {state.label}
              </span>
            </span>
          )}
          {Children.map(children, (fact) => fact && <span>{fact}</span>)}
        </span>
      </span>
      {row && <Icon name="chevronRight" className={styles.go} />}
    </NavLink>
  );
}

function Picture({ refs, cover, quiet }: { refs: SetRef; cover: Cover | null | undefined; quiet?: boolean | undefined }) {
  const origin = useContentOrigin(refs);
  const ui = useSetting("ui");
  if (!cover)
    return (
      <span className={styles.picture} data-glide="size">
        <span className={styles.blank}>
          <Icon name="page" size={quiet ? 18 : 22} />
          {!quiet && "No mockup yet"}
        </span>
      </span>
    );
  // They follow the app's theme, so a page of them never glares in the dark.
  const { width, height } = cover.viewport;
  const frame = <MiniFrame src={coverUrl(origin, refs, cover, ui)} viewport={cover.viewport} picture={cover.pictures?.[coverTheme(cover, ui)]} />;
  return (
    <span className={styles.picture} data-glide="size">
      {width / height > 1.15 ? (
        frame
      ) : (
        <span className={styles.screen} style={{ aspectRatio: `${width} / ${height}` }}>
          {frame}
        </span>
      )}
    </span>
  );
}

export const CardGrid = ({ children }: { children: ReactNode }) => <div className={styles.grid}>{children}</div>;
export const CardRows = ({ children }: { children: ReactNode }) => <div className={styles.rows}>{children}</div>;
