"use client";
/**
 * Lies over one mockup: its pins, and while commenting the outline under the pointer. The pointer never reaches the
 * mockup here. Sizes are the mockup's pixels; dividing by --canvas-scale gives a constant size on screen.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as Pointer } from "react";
import { commentName, elementName, fileAt, spotOf, tracked, type Box, type Glimpse, type Places, type Point, type Spot } from "@core/comment.ts";
import type { Comment, Display, Theme } from "@core/schema.ts";
import type { FrameLink } from "@/lib/frame-link.ts";
import { useCanvas } from "../canvas/canvas.tsx";
import type { ShownDevice } from "../devices/shown.ts";
import { useToast } from "../toast.tsx";
import { cx } from "../ui/cx.ts";
import { CommentCard } from "./comment-card.tsx";
import styles from "./comment-layer.module.css";
import { useComments, type Comments } from "./comments.tsx";
import { Pin } from "./pin.tsx";

interface Props {
  /** The device's `CanvasFrame`. */
  id: string;
  link: FrameLink;
  slot: ShownDevice;
  /** The bezel and the bars beside the page are drawn. */
  chrome: boolean;
  display: Display;
  theme: Theme;
  variation: string;
  state: string;
  /** The variation's own page. */
  file: string;
  /** Hears where the mockup went. */
  onPlaces: (places: Places) => void;
}

/** Movement on screen before a press marks an area. */
const SLOP = 5;
const at = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.width, height: b.height });

export function CommentLayer(props: Props) {
  const comments = useComments();
  return comments && <Layer {...props} comments={comments} />;
}

function Layer({ id, link, slot, chrome, display, theme, variation, state, file, onPlaces, comments }: Props & { comments: Comments }) {
  const { list, marking, hidden, open, frame, target, lit } = comments;
  const { device, orientation, area: { page } } = slot;
  const { focus, scale } = useCanvas();
  const here = useMemo(() => list.filter((c) => c.variation === variation && c.state === state), [list, variation, state]);
  const isHome = (c: Comment) => c.device === device.id && c.orientation === orientation;

  // Following their elements ---------------------------------------------------------

  const items = useMemo(() => here.map(tracked), [here]);
  const asked = JSON.stringify(items); // What the user writes doesn't change what is followed.
  const [places, setPlaces] = useState<Map<string, Places["places"][number]>>(new Map());
  const now = useRef({ here, onPlaces });
  now.current = { here, onPlaces };
  useEffect(() => {
    const ids = now.current.here.map((c) => c.id);
    link.track(JSON.parse(asked) as typeof items, (p) => {
      setPlaces(new Map(ids.map((c, i) => [c, p.places[i] ?? null])));
      now.current.onPlaces(p);
    });
  }, [link, asked]);
  useEffect(() => () => link.track([], () => {}), [link]);

  // Going to one: this device in the middle of the canvas, scrolled to the element.
  const went = useRef<unknown>(null);
  useEffect(() => {
    if (!target || went.current === target) return;
    const index = here.findIndex((c) => c.number === target.number);
    if (index < 0 || !isHome(here[index]!)) return;
    went.current = target;
    link.reveal(index);
    // After the canvas has fitted what the link changed.
    const timer = setTimeout(() => {
      focus(id);
      // On a phone the canvas is above the sheet, maybe out of view.
      layer.current?.closest("main")?.scrollIntoView({ block: "nearest" });
    }, 60);
    return () => clearTimeout(timer);
  });

  // Marking ------------------------------------------------------------------------------

  const { toast } = useToast();
  const layer = useRef<HTMLDivElement>(null);
  const [under, setUnder] = useState<Glimpse | null>(null);
  const [drawn, setDrawn] = useState<Box | null>(null);
  const press = useRef<{ from: Point; x: number; y: number } | null>(null);
  /** The click after drawing an area isn't one. */
  const drew = useRef(false);
  const pointer = useRef<{ at: Point | null; asking: boolean }>({ at: null, asking: false });
  const busy = useRef(false);

  const toPage = (e: { clientX: number; clientY: number }): Point => {
    const r = layer.current!.getBoundingClientRect();
    const inside = (n: number, size: number) => Math.min(size - 0.5, Math.max(0, n));
    return { x: inside(((e.clientX - r.left) / r.width) * page.width, page.width), y: inside(((e.clientY - r.top) / r.height) * page.height, page.height) };
  };
  /** Asks for the newest point only, one question at a time. */
  const look = async () => {
    const p = pointer.current;
    if (p.asking) return;
    p.asking = true;
    while (p.at) {
      const point = p.at;
      const found = await link.glimpse(point);
      if (p.at === point) {
        setUnder(found);
        break;
      }
    }
    p.asking = false;
  };
  const leave = () => {
    pointer.current.at = null;
    setUnder(null);
  };
  useEffect(() => {
    if (!marking) {
      leave();
      setDrawn(null);
    }
  }, [marking]);

  const place = async (point: Point, area?: Box) => {
    if (busy.current) return;
    busy.current = true;
    const found = await link.inspect(area ?? point);
    busy.current = false;
    if (!found) return void toast({ id: "no-element", title: "This mockup didn't answer", body: "Reload it from its menu and try again.", tone: "bad" });
    const { scroll, element, query, hash, path } = found;
    const onPage = <T extends Point>(b: T): T => ({ ...b, x: round(b.x + scroll.x), y: round(b.y + scroll.y) });
    comments.add(
      {
        variation,
        state,
        query,
        ...(hash ? { hash } : {}),
        file: fileAt(path) ?? file,
        device: device.id,
        orientation,
        display,
        theme,
        viewport: { width: page.width, height: page.height },
        scroll,
        point: onPage(area ? { x: area.x, y: area.y } : point),
        box: onPage(found.box),
        ...(area ? { area: onPage({ ...area, width: round(area.width), height: round(area.height) }) } : {}),
        element,
      },
      id,
    );
    leave();
  };

  const canvasHasIt = () => layer.current!.closest("[data-hand], [data-dragging]") !== null;
  const marks = marking && {
    onPointerDown: (e: Pointer) => {
      drew.current = false;
      if (e.button !== 0 || canvasHasIt() || !e.isPrimary) return;
      press.current = { from: toPage(e), x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: Pointer) => {
      if (canvasHasIt()) return;
      const to = toPage(e);
      const p = press.current;
      if (p && (drew.current || Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP)) {
        drew.current = true;
        leave();
        setDrawn({ x: Math.min(p.from.x, to.x), y: Math.min(p.from.y, to.y), width: Math.abs(to.x - p.from.x), height: Math.abs(to.y - p.from.y) });
      } else if (!p && e.pointerType !== "touch") {
        pointer.current.at = to;
        void look();
      }
    },
    onPointerUp: () => {
      press.current = null;
      if (drew.current && drawn && drawn.width >= 1 && drawn.height >= 1) void place(drawn, drawn);
      setDrawn(null);
    },
    // A second finger makes it a pinch, and then the canvas has the pointer.
    onLostPointerCapture: () => {
      press.current = null;
      setDrawn(null);
    },
    onPointerLeave: leave,
    onClick: (e: React.MouseEvent) => {
      if (drew.current) drew.current = false;
      else void place(toPage(e));
    },
  };

  // Showing ------------------------------------------------------------------------------

  const shown = here.flatMap((c) => {
    const known = places.get(c.id);
    // Until the mockup has answered, nothing is said about it. Elsewhere, a comment shows only where its element is.
    if (known === undefined || (!known && !isHome(c)) || (known?.covered && !isHome(c))) return [];
    return [{ c, spot: spotOf(c, known), beside: 0 }];
  });
  // Pins on the same spot stand side by side. An arrow makes them wider.
  for (const [i, s] of shown.entries()) {
    const near = shown.slice(0, i).filter((o) => Math.abs(o.spot.tip.x - s.spot.tip.x) * scale < widthOf(s.spot) && Math.abs(o.spot.tip.y - s.spot.tip.y) * scale < 20);
    if (near.length) s.beside = Math.max(...near.map((o) => o.beside)) + 1;
  }
  const opened = shown.find((s) => s.c.number === open);
  // The card is on the device that was clicked, or else where the comment was made.
  const isHost = opened && (frame ? frame === id : isHome(opened.c));
  const outline = useRef<HTMLDivElement>(null);
  const bezel = chrome ? device.bezel.width : 0;
  const position: CSSProperties = { left: bezel + (chrome ? page.x : 0), top: bezel + (chrome ? page.y : 0), width: page.width, height: page.height };
  const clipped = (b: Box): Box => {
    const [x, y] = [Math.max(0, b.x), Math.max(0, b.y)];
    return { x, y, width: Math.max(0, Math.min(page.width, b.x + b.width) - x), height: Math.max(0, Math.min(page.height, b.y + b.height) - y) };
  };
  return (
    <>
      <div ref={layer} className={cx(styles.layer, marking && styles.marking)} style={position} data-comment-layer={id} {...(marks ? { "data-canvas-own": "", ...marks } : {})}>
        {under && !drawn && (
          <div className={styles.under} style={at(clipped(under.box))}>
            <span className={cx(styles.name, under.box.y < 26 && styles.below)}>{elementName(under.element)}</span>
          </div>
        )}
        {drawn && <div className={cx(styles.under, styles.area)} style={at(drawn)} />}
        {!hidden &&
          shown.map(({ c, spot, beside }) => {
            const on = c.number === open || c.number === lit;
            return (
              <div key={c.id} data-comment={c.number}>
                {on && !spot.away && <div ref={c.number === open ? outline : undefined} className={cx(styles.box, spot.area && styles.area, spot.lost && styles.lost)} style={at(clipped(spot.area ?? spot.box))} />}
                <PlacedPin c={c} spot={spot} beside={beside} on={on} layer={layer} width={page.width} comments={comments} frame={id} />
              </div>
            );
          })}
      </div>
      {opened && isHost && !hidden && (
        <CommentCard
          key={opened.c.id}
          comment={opened.c}
          spot={opened.spot}
          comments={comments}
          anchor={() => {
            const box = outline.current;
            // Beside a small element, not over it. A large one has room for it.
            return box?.isConnected && box.getBoundingClientRect().width < 460 ? box : (layer.current?.querySelector(`[data-comment="${opened.c.number}"] button`) ?? layer.current);
          }}
        />
      )}
    </>
  );
}

const widthOf = (spot: Spot) => (spot.away ? 44 : 27);
const round = (n: number) => Math.round(n * 10) / 10;

function PlacedPin({ c, spot, beside, on, layer, width, comments, frame }: { c: Comment; spot: Spot; /** How many pins it stands next to. */ beside: number; on: boolean; layer: React.RefObject<HTMLDivElement | null>; /** Of the page. */ width: number; comments: Comments; frame: string }) {
  const { aside, moveAside, show, open, close } = comments;
  const by = aside[c.id] ?? { x: 0, y: 0 };
  const press = useRef<{ x: number; y: number; by: Point; zoom: number } | null>(null);
  const dragged = useRef(false);
  const away = Math.hypot(by.x, by.y);
  const name = commentName(c);
  const where = spot.away ? `, scrolled out of view` : spot.lost ? ", not on screen now" : "";
  return (
    <div className={styles.spot} style={{ left: spot.tip.x, top: spot.tip.y }}>
      {away > 0 && <i className={styles.leash} style={{ width: away, rotate: `${Math.atan2(by.y, by.x)}rad` }} />}
      <Pin
        number={c.number}
        on={on}
        away={spot.away}
        lost={spot.lost}
        className={styles.pin}
        style={{ translate: `calc(${by.x}px + ${away ? 0 : beside * widthOf(spot)}px / var(--canvas-scale, 1)) ${by.y}px` }}
        data-canvas-own=""
        aria-label={`Comment ${c.number}: ${name}${where}`}
        aria-expanded={open === c.number}
        title={`${name}${where}`}
        onPointerDown={(e) => {
          e.stopPropagation();
          dragged.current = false;
          if (e.button !== 0 || e.currentTarget.closest("[data-hand], [data-dragging]")) return;
          press.current = { x: e.clientX, y: e.clientY, by, zoom: layer.current!.getBoundingClientRect().width / width };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          const p = press.current;
          if (!p) return;
          const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
          if (!dragged.current && Math.hypot(dx, dy) <= SLOP) return;
          dragged.current = true;
          moveAside(c.id, { x: p.by.x + dx / p.zoom, y: p.by.y + dy / p.zoom });
        }}
        onLostPointerCapture={() => (press.current = null)}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (dragged.current) dragged.current = false;
          else if (open === c.number) close();
          else show(c.number, frame);
        }}
      />
    </div>
  );
}
