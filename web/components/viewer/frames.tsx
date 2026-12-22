"use client";
/** One state of a variation on each of its devices, at real size. Belongs in a `Canvas`. */
import { useEffect, useRef, useState } from "react";
import { fileAt, plainQuery } from "@core/comment.ts";
import type { SetRef } from "@core/library.ts";
import type { Comment, Display, ResolvedRound, ResolvedState, ResolvedVariation, Theme } from "@core/schema.ts";
import { mockupUrl, openUrl } from "@core/urls.ts";
import { useConfig, useContentOrigin } from "@/lib/client.tsx";
import { FrameLink } from "@/lib/frame-link.ts";
import { CanvasFrame } from "../canvas/canvas.tsx";
import { CommentLayer } from "../comments/comment-layer.tsx";
import { useComments } from "../comments/comments.tsx";
import { DeviceFrame } from "../device-frame.tsx";
import type { ShownDevice } from "../devices/shown.ts";
import type { DevicesView } from "../devices/use-devices.ts";
import { Qr } from "../qr.tsx";
import { IconButton } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import type { Placed } from "./arrange.ts";
import { DeviceMenu } from "./device-menu.tsx";
import styles from "./frames.module.css";
import { themeFor } from "./labels.ts";

/** What every view of a round needs to show its mockups. */
export interface Shown {
  refs: SetRef;
  round: ResolvedRound;
  /** `null` for the live files. */
  version: number | null;
  theme: Theme;
  chrome: boolean;
  /** In a browser tab or on the full screen. */
  display: Display;
}

interface FramesProps extends Shown {
  variation: ResolvedVariation;
  state: ResolvedState;
  devices: DevicesView;
  /** Where each device goes. */
  placed: Placed;
  reloadKey: number;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
}

export function Frames({ placed, ...props }: FramesProps) {
  return (
    <div className={styles.frames} style={{ width: placed.width, height: placed.height }}>
      {props.devices.slots.map((slot, i) => (
        <figure key={slot.key} className={styles.figure} style={placed.at[i]}>
          <Device {...props} slot={slot} />
        </figure>
      ))}
    </div>
  );
}

/** Where a mockup is told to be, when that isn't simply its state. */
interface Page {
  file: string;
  query: string;
  hash: string;
}

function Device({ refs, round, version, theme, chrome, display, variation, state, devices, reloadKey, expanded, onExpand, slot }: Omit<FramesProps, "placed"> & { slot: ShownDevice }) {
  const origin = useContentOrigin(refs);
  const { lan, contentPort } = useConfig();
  const comments = useComments();
  const [link] = useState(() => new FrameLink());
  // Where the mockup was navigated to, so its links open the same thing.
  const [live, setLive] = useState<string>();
  /** How often the user reloaded it. */
  const [reloads, setReloads] = useState(0);
  const { device, orientation } = slot;
  const folder = `pages/${round.page}/${round.id}/`;
  const frameTheme = themeFor(state, theme);
  const frameId = `${variation.id}-${device.id}-${orientation}`;

  // A comment may have been made on a page the user had gone to from this state. Going to it opens that page.
  const target = comments?.target;
  const wanted = target && comments.list.find((c) => c.number === target.number && c.variation === variation.id && c.state === state.id && c.device === device.id && c.orientation === orientation);
  const [jump, setJump] = useState<Page | null>(() => (wanted ? pageOf(wanted) : null));
  const start: Page = jump ?? { file: variation.file, query: plainQuery(state.query), hash: "" };
  /** Where the mockup says it is. */
  const now = useRef<Page>(start);
  const went = useRef(target);
  useEffect(() => {
    if (!wanted || went.current === target) return;
    went.current = target;
    const page = pageOf(wanted);
    if (JSON.stringify(page) === JSON.stringify(now.current)) return;
    now.current = page;
    setJump(page);
    setReloads((n) => n + 1);
  }, [target, wanted]);
  function pageOf(c: { file: string; query: string; hash?: string | undefined }): Page {
    return { file: c.file.startsWith(folder) ? c.file.slice(folder.length) : variation.file, query: c.query, hash: c.hash ?? "" };
  }

  const at = { ref: refs, round, version, file: start.file, query: jump ? jump.query : state.query, device, orientation, display, theme: frameTheme };
  const src = mockupUrl({ origin, ...at, frameId }) + start.hash;
  const href = openUrl(src, live);
  return (
    <>
      <CanvasFrame id={frameId} label={slot.label} locked={comments?.marking ?? false}>
        <DeviceFrame
          device={device}
          orientation={orientation}
          src={src}
          theme={frameTheme}
          chrome={chrome}
          display={display}
          frameId={frameId}
          reloadKey={`${reloadKey}.${reloads}`}
          link={link}
          onMessage={(m) => {
            if (m.type === "mk:navigate" && typeof m.query === "string") setLive(m.query);
            else if (m.type === "mk:comment") comments?.setMarking(true);
          }}
        />
        <CommentLayer
          id={frameId}
          link={link}
          slot={slot}
          chrome={chrome}
          display={slot.area.display}
          theme={frameTheme}
          variation={variation.id}
          state={state.id}
          file={folder + variation.file}
          onPlaces={(p) => (now.current = pageOf({ ...p, file: fileAt(p.path) ?? "" }))}
        />
      </CanvasFrame>
      <DeviceMenu id={frameId} slot={slot} devices={devices} href={href} expanded={expanded} onExpand={onExpand} onReload={() => setReloads((n) => n + 1)} />
      <Caption slot={slot} href={href} lanUrl={lan && openUrl(mockupUrl({ origin: `http://${new URL(lan).hostname}:${contentPort}`, ...at }), live)} />
    </>
  );
}

function Caption({ slot, href, lanUrl }: { slot: ShownDevice; href: string; lanUrl: string | null }) {
  // What the page gets, which in a browser is less than the screen.
  const { width, height } = slot.area.page;
  const name = slot.label;
  const size = `${width} × ${height}`;
  return (
    <figcaption className={styles.caption}>
      <span className={styles.name} title={`${name}, ${size}`}>
        {name}
      </span>
      {/* Desktops are named after their size. */}
      {!(name.includes(String(width)) && name.includes(String(height))) && <span className={styles.size}>{size}</span>}
      <Tooltip label="Open in a new tab" side="top">
        <a className={styles.action} href={href} target="_blank" rel="noreferrer" aria-label={`Open ${name} in a new tab`}>
          <Icon name="external" size={13} />
        </a>
      </Tooltip>
      {lanUrl && <Qr label={`${name} on a phone or tablet`} url={lanUrl} trigger={(props) => <IconButton {...props} icon="qr" label="Open on a phone or tablet" side="top" className={styles.action} />} />}
    </figcaption>
  );
}
