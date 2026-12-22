"use client";
/** Two variations or versions side by side, on the same device and theme. */
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { SetRef } from "@core/library.ts";
import { displayOf } from "@core/display.ts";
import type { Display, Theme } from "@core/schema.ts";
import { mockupUrl } from "@core/urls.ts";
import type { PageOk } from "@core/views.ts";
import type { RoundData } from "@server/hub.ts";
import { useContentOrigin } from "@/lib/client.tsx";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import { useQuery, withQuery } from "@/lib/use-query.ts";
import { Canvas, CanvasFrame, useCanvas, ZoomControls } from "./canvas/canvas.tsx";
import { DeviceFrame } from "./device-frame.tsx";
import { IconButton } from "./ui/button.tsx";
import { MenuItem, MenuLabel } from "./ui/menu.tsx";
import { EmptyState } from "./ui/page-header.tsx";
import { useBackdrop } from "./viewer/backdrop.ts";
import { themeFor } from "./viewer/labels.ts";
import styles from "./viewer/main.module.css";
import { Picker } from "./viewer/picker.tsx";
import { roundSlots, slotFor } from "./viewer/slots.ts";
import { ThemeToggle } from "./viewer/toolbar.tsx";
import bar from "./viewer/toolbar.module.css";
import { TopBar } from "./viewer/top-bar.tsx";
import { ViewOptions } from "./viewer/view-options.tsx";

export interface Side {
  page: string;
  round: string;
  version: number | null;
  variation: string | null;
  data: RoundData;
}
type SideId = "a" | "b";
type ZoomTo = (scale: number) => void;

/** What keeps the two canvases at the same zoom: the side under the pointer leads and the other one follows. */
interface Link {
  leader: SideId | null;
  views: Partial<Record<SideId, { scale: number; zoomTo: ZoomTo }>>;
}

const INSET = { top: 28, right: 28, bottom: 76, left: 28 };

export function Compare({ refs, setName, pages, a, b, defaultTheme }: { refs: SetRef; setName: string; pages: PageOk[]; a: Side; b: Side; defaultTheme: Theme }) {
  const { query, set: setQuery } = useQuery();
  const set = useUpdateSettings();
  const chrome = useSetting("chrome");
  const [linked, setLinked] = useState(true);
  const link = useRef<Link>({ leader: null, views: {} });
  const theme = useSetting("theme") ?? defaultTheme;
  const round = a.data.kind === "ready" ? a.data.round : b.data.kind === "ready" ? b.data.round : null;
  // One mode for both sides, so they stay comparable.
  const display = displayOf(round ?? {}, useSetting("display"));
  const slots = round ? roundSlots(round, display) : [];
  const device = query.get("device") ?? slots[0]?.key ?? "";
  const deviceName = (key: string) => {
    const [id = "", orientation] = key.split(":");
    return `${round?.deviceDefinitions[id]?.name ?? id}, ${orientation}`;
  };
  const shared = { refs, pages, device, theme, chrome, display, link, linked };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "t" || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, dialog")) return;
      set({ theme: theme === "dark" ? "light" : "dark" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [set, theme]);

  return (
    <>
      <TopBar
        refs={refs}
        setName={setName}
        title="Compare"
        actions={
          <>
            <IconButton icon="link" label={linked ? "Zoom each side on its own" : "Zoom both sides together"} aria-pressed={linked} onClick={() => setLinked(!linked)} />
            <ThemeToggle theme={theme} onTheme={(next) => set({ theme: next })} side="bottom" />
            <ViewOptions display={display} />
          </>
        }
      >
        {device && (
          <Picker label="Device" value={deviceName(device)}>
            {slots.map((s) => (
              <MenuItem key={s.key} checked={s.key === device} onSelect={() => setQuery({ device: s.key })}>
                {deviceName(s.key)}
              </MenuItem>
            ))}
          </Picker>
        )}
      </TopBar>
      <div className={styles.sides}>
        <Pane id="a" side={a} {...shared} />
        <Pane id="b" side={b} {...shared} />
      </div>
    </>
  );
}

interface PaneProps {
  id: SideId;
  side: Side;
  refs: SetRef;
  pages: PageOk[];
  /** `<device>:<orientation>` */
  device: string;
  theme: Theme;
  chrome: boolean;
  display: Display;
  link: RefObject<Link>;
  linked: boolean;
}

function Pane({ id, side, refs, pages, device: wanted, theme, chrome, display, link, linked }: PaneProps) {
  const router = useRouter();
  const origin = useContentOrigin(refs);
  const backdrop = useBackdrop();
  const { query, set: setQuery } = useQuery();

  const { data } = side;
  const page = pages.find((p) => p.id === side.page)!;
  const round = page.rounds.find((r) => r.id === side.round);
  const variation = data.kind === "ready" ? (data.round.variations.find((v) => v.id === side.variation) ?? data.round.variations[0]) : undefined;
  const stateKey = `state-${id}`;
  const state = variation?.states.find((s) => s.id === query.get(stateKey)) ?? variation?.states[0];

  /** Shows something else on this side; the server loads it. */
  const show = (next: { round?: string; version?: string; variation?: string }) => {
    const target = next.round ?? `${side.page}/${side.round}`;
    const v = next.round ? "" : `/${next.variation ?? variation?.id ?? ""}`;
    const version = next.round ? "" : `@${next.version ?? side.version ?? "draft"}`;
    router.replace(withQuery({ [id]: `${target}${v === "/" ? "" : v}${version}`, [stateKey]: null }), { scroll: false });
  };

  let content: ReactNode = (
    <div className={styles.message}>
      {data.kind === "error" ? (
        <EmptyState icon="warning" title="This round can't be shown">
          {data.message}
        </EmptyState>
      ) : (
        <EmptyState icon="layers" title="No mockups yet">
          The agent is still preparing this round.
        </EmptyState>
      )}
    </div>
  );
  if (data.kind === "ready" && variation && state) {
    // A side without the chosen device shows its own first one.
    const slot = slotFor(data.round, state, wanted, display);
    if (slot) {
      const { device, orientation } = slot;
      const frameTheme = themeFor(state, theme);
      const src = mockupUrl({ origin, ref: refs, round: data.round, version: side.version, file: variation.file, query: state.query, device, orientation, display, theme: frameTheme });
      content = (
        <Canvas
          {...backdrop}
          label={variation.label}
          fitKey={`${device.id} ${orientation} ${chrome} ${display}`}
          inset={INSET}
          overlay={
            <div className={bar.dock}>
              <div className={bar.bar} data-glide>
                <ZoomControls side="top" />
              </div>
              <LinkedZoom id={id} link={link} linked={linked} />
            </div>
          }
        >
          <CanvasFrame id={`compare-${id}`} label={variation.label}>
            <DeviceFrame key={src} device={device} orientation={orientation} src={src} theme={frameTheme} chrome={chrome} display={display} frameId={`compare-${id}`} />
          </CanvasFrame>
        </Canvas>
      );
    } else
      content = (
        <div className={styles.message}>
          <EmptyState icon="device" title="Not available on this device" />
        </div>
      );
  }

  const lead = () => {
    link.current.leader = id;
  };
  return (
    <section className={styles.side} data-glide={id === "b" ? "" : undefined} aria-label={id === "a" ? "Left" : "Right"} onPointerEnter={lead} onFocusCapture={lead}>
      <div className={styles.pickers}>
        <Picker className={styles.round} label="Round" value={round ? `${page.title} / ${round.title}` : page.title}>
          {pages.map((p) => (
            <Fragment key={p.id}>
              <MenuLabel>{p.title}</MenuLabel>
              {p.rounds.map((r) => (
                <MenuItem key={r.id} checked={p.id === side.page && r.id === side.round} onSelect={() => show({ round: `${p.id}/${r.id}` })}>
                  {r.title}
                </MenuItem>
              ))}
            </Fragment>
          ))}
        </Picker>
        <Picker short label="Version" value={side.version === null ? "Draft" : `v${side.version}`}>
          {(round?.versions ?? []).toReversed().map((v) => (
            <MenuItem key={v.version} checked={v.version === side.version} onSelect={() => show({ version: String(v.version) })}>
              v{v.version}
            </MenuItem>
          ))}
          <MenuItem checked={side.version === null} hint="Live files" onSelect={() => show({ version: "draft" })}>
            Draft
          </MenuItem>
        </Picker>
        {data.kind === "ready" && variation && (
          <Picker label="Variation" value={variation.label}>
            {data.round.variations.map((v) => (
              <MenuItem key={v.id} checked={v.id === variation.id} onSelect={() => show({ variation: v.id })}>
                {v.label}
              </MenuItem>
            ))}
          </Picker>
        )}
        {variation && state && variation.states.length > 1 && (
          <Picker label="State" value={state.label}>
            {variation.states.map((s) => (
              <MenuItem key={s.id} checked={s.id === state.id} onSelect={() => setQuery({ [stateKey]: s.id })}>
                {s.label}
              </MenuItem>
            ))}
          </Picker>
        )}
      </div>
      {content}
    </section>
  );
}

/** Passes this canvas's zoom on to the other one while the pointer is here. */
function LinkedZoom({ id, link, linked }: { id: SideId; link: RefObject<Link>; linked: boolean }) {
  const { scale, zoomTo } = useCanvas();
  useEffect(() => {
    const { views, leader } = link.current;
    views[id] = { scale, zoomTo };
    const other = views[id === "a" ? "b" : "a"];
    // The scale arrives in whole percents, so nearly the same is the same.
    if (linked && scale && leader === id && other?.scale && Math.abs(other.scale / scale - 1) > 0.005) other.zoomTo(scale);
  }, [link, linked, id, scale, zoomTo]);
  useEffect(() => {
    const { views } = link.current;
    return () => void delete views[id];
  }, [link, id]);
  return null;
}
