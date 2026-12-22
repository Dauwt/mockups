/**
 * What `mockups a11y` reads from a rendered page (CONTRACT.md §9). It runs inside the page, so it can't use anything
 * outside itself; it only collects, and the rules in core/a11y.ts and cli/a11y.ts judge.
 */
import type { Rect } from "../core/compare.ts";

export interface Where {
  selector: string;
  /** The first words of it, or its label. */
  name: string;
  /** Kind of element: tag and first classes. Elements that share it were most likely styled together. */
  shape: string;
  rect: Rect;
}
export interface TextFact extends Where {
  id: number;
  /** A box for each line, as far as it can be seen. */
  lines: Rect[];
  size: number;
  weight: number;
  /** As written in the styles, on its own. */
  colour: [number, number, number, number];
  opacity: number;
  /** What makes it see-through, when that is an element around or itself. */
  dimmed: string;
  /** The words of a field, which can't be painted as a block. */
  field: boolean;
  /** Why its colour can't be told. */
  unclear?: string;
}
export interface PartFact extends Where {
  what: "icon" | "outline";
  /** What is painted: the shapes of an icon, or the lines and fill around a field. */
  colours: [number, number, number, number][];
  opacity: number;
}
export interface TargetFact extends Where {
  related: number[];
  exempt: boolean;
}
export interface LayoutFact extends Where {
  id: number;
  /** How much of its lines can be seen or scrolled to, 0 to 1, and the smallest part of a line that is cut across. */
  seen: number;
  cut: "" | "side" | "across" | "ellipsis";
  lines: number;
  lost: number;
  /** The box that cuts it, or nothing when it is the window. */
  by: string;
  /** What it is written on is cut with it: a card that runs off a panel, or a map that can be moved. */
  bleeds: boolean;
}
export interface StopFact extends Where {
  id: number;
  /** Something about it changed when it got the focus. */
  changed: boolean;
  /** It has a place on the page that can be seen. */
  visible: boolean;
  /** The caret shows where the focus is. */
  field: boolean;
  /** Inside a dialog that keeps the focus, as it should. */
  modal: boolean;
}

type Rgba = [number, number, number, number];

export interface PageA11y {
  texts(): { texts: TextFact[]; skipped: Record<string, number> };
  parts(): PartFact[];
  targets(): TargetFact[];
  canvases(): Where[];
  layout(): { texts: LayoutFact[]; overlaps: { a: number; b: number; where: Where; other: string; rect: Rect; part: number }[] };
  tokens(): Record<string, string[]>;
  /** Hides text and icons, and then paints the text as blocks of its own colour. */
  paint(how: "bare" | "ink" | "normal"): void;
  /** `hint` names a field where a browser doesn't agree with Chromium; `drawing` is an inline SVG that doesn't claim to be an image. */
  describe(el: Element): Where & { visible: boolean; inControl: boolean; hint: boolean; drawing: boolean; hiddenText: string };
  focusStart(): { expected: number };
  focusAt(): StopFact | null;
  focusEnd(reached: number[]): { unreached: (Where & { why: string })[]; positive: Where[] };
  focusOn(id: number, on: boolean): Rect | null;
  backwards(order: number[]): { from: Where; to: Where }[];
  colourOnly(): { links: (Where & { colour: Rgba; around: Rgba })[]; dots: { where: Where; colours: { colour: Rgba; rect: Rect; name: string }[] }[]; chosen: (Where & { colours: [Rgba, Rgba] })[] };
}

export function pageA11y(): void {
  const root = document.documentElement;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const colours = new Map<string, Rgba>();
  const rgba = (css: string): Rgba => {
    let c = colours.get(css);
    if (!c) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      colours.set(css, (c = [r!, g!, b!, a! / 255]));
    }
    return c;
  };
  const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/\p{C}/gu, "").trim();
  const short = (text: string, most = 48) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);
  const up = (el: Element): Element | null => el.assignedSlot ?? el.parentElement ?? ((el.getRootNode() as ShadowRoot).host || null);
  const holds = (outer: Element, el: Element | null): boolean => {
    for (; el; el = up(el)) if (el === outer) return true;
    return false;
  };
  const chain = (el: Element): Element[] => {
    const out: Element[] = [];
    for (let e: Element | null = el; e; e = up(e)) out.push(e);
    return out;
  };

  // Every element, through shadow DOM, once per question.
  const everything = (): Element[] => {
    const out: Element[] = [];
    const visit = (el: Element) => {
      if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD|LINK|META|TITLE)$/.test(el.tagName)) return;
      out.push(el);
      for (const child of [...(el.shadowRoot?.children ?? []), ...el.children]) visit(child);
    };
    visit(document.body);
    return out;
  };
  const ids = new Map<Element, number>();
  const elements: Element[] = [];
  const idOf = (el: Element): number => {
    let id = ids.get(el);
    if (id === undefined) {
      ids.set(el, (id = elements.length));
      elements.push(el);
    }
    return id;
  };

  const MOMENT = /^(?:(?:is|has|js)-.*|on|off|open|active|selected|current|hover|focus|visible|hidden|checked|disabled|sel|expanded|collapsed)$/;
  const classesOf = (el: Element) => [...el.classList].filter((c) => !MOMENT.test(c)).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join("");
  const selectorOf = (el: Element): string => {
    const step = (e: Element) => e.tagName.toLowerCase() + (e.id ? `#${CSS.escape(e.id)}` : classesOf(e));
    const parts = [step(el)];
    for (let e = el.parentElement; e && e !== document.body && parts.length < 3 && !/[#.]/.test(parts[0]!); e = e.parentElement) parts.unshift(step(e));
    // One more, so that a bare class says where it is.
    if (parts.length === 1 && !parts[0]!.includes("#") && el.parentElement && el.parentElement !== document.body && /[#.]/.test(step(el.parentElement))) parts.unshift(step(el.parentElement));
    return parts.join(" > ");
  };
  const nameOf = (el: Element): string => {
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? ((el as HTMLInputElement).labels?.[0]?.textContent?.trim() || (el as HTMLInputElement).placeholder || "") : "";
    return short(tidy(el.getAttribute("aria-label") || field || ((el as HTMLElement).innerText ?? el.textContent) || el.getAttribute("title") || el.getAttribute("alt") || ""));
  };
  const pageRect = (r: { left: number; top: number; width: number; height: number }): Rect => ({ x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
  const where = (el: Element): Where => ({ selector: selectorOf(el), name: nameOf(el), shape: `${el.tagName.toLowerCase()}${classesOf(el)}`, rect: pageRect(el.getBoundingClientRect()) });

  const CONTROL = "a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=''],[contenteditable=true],[tabindex],[onclick],[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option],[role=combobox],[role=textbox],[role=slider],[role=spinbutton],[role=treeitem]";
  const isDisabled = (el: Element): boolean =>
    chain(el).some((e) => {
      if (e.matches(":disabled,[aria-disabled=true],[inert]")) return true;
      // Faded, and it doesn't react: that is what disabled looks like without the attribute.
      const s = getComputedStyle(e);
      return s.pointerEvents === "none" && Number(s.opacity) < 0.9;
    });
  const isField = (el: Element): boolean => (el.tagName === "INPUT" && !/^(checkbox|radio|range|hidden|color|file|button|submit|reset|image)$/.test((el as HTMLInputElement).type)) || el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable;
  const opacityOf = (el: Element): number => chain(el).reduce((o, e) => o * Number(getComputedStyle(e).opacity), 1);
  const isShown = (el: Element): boolean => {
    if (!el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: false } as CheckVisibilityOptions)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2 && r.right + scrollX > 0 && r.bottom + scrollY > 0 && r.left < root.scrollWidth && opacityOf(el) >= 0.1;
  };

  /** Pictures of a page or a device drawn with HTML, and logos: nobody has to read what is in them. */
  const pictured = new Map<Element, string>();
  const pictureAround = (el: Element): string => {
    const path: Element[] = [];
    let found = "";
    for (let e: Element | null = el; e && !found; e = up(e)) {
      const known = pictured.get(e);
      if (known !== undefined) {
        found = known;
        break;
      }
      path.push(e);
      const h = e as HTMLElement;
      const scale = h.offsetWidth > 60 ? h.getBoundingClientRect().width / h.offsetWidth : 1;
      if (scale < 0.75) found = "small copy of a page";
      else if (e.getAttribute("role") === "img" || (e.tagName === "svg" && e.getAttribute("aria-hidden") === "true")) found = "picture";
      else if (/(^|[-_ ])(phone|device|mockup|screenshot|illustration|artwork)([-_ ]|$)/i.test(typeof e.className === "string" ? e.className : "") && !e.querySelector("input:not([disabled]),textarea,select")) found = "small copy of a page";
      else if (e !== el && e.getAttribute("aria-hidden") === "true" && e.children.length > 1) found = "picture";
      else if (/(^|[-_ ])(logo|logotype|wordmark|brand|brandmark)([-_ ]|$)/i.test(`${e.id} ${typeof e.className === "string" ? e.className : ""}`) && e.getBoundingClientRect().height < 120) found = "logo";
    }
    for (const e of path) pictured.set(e, found);
    return found;
  };

  /** Something opaque of another branch is over the point, or the veil behind a dialog. Points outside the window can't be tested. */
  const coveredAt = (el: Element, x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
    for (const hit of (el.getRootNode() as Document | ShadowRoot).elementsFromPoint(x, y)) {
      if (hit === el || el.contains(hit) || hit.contains(el)) return false;
      const s = getComputedStyle(hit);
      if ((rgba(s.backgroundColor)[3] > 0.9 && opacityOf(hit) > 0.9) || /^(IMG|VIDEO|CANVAS|IFRAME)$/.test(hit.tagName)) return true;
      if (/^(fixed|absolute)$/.test(s.position) && rgba(s.backgroundColor)[3] * opacityOf(hit) > 0.1 && hit.clientWidth * hit.clientHeight > innerWidth * innerHeight * 0.4) return true;
    }
    return false;
  };
  const isCovered = (el: Element, r: DOMRect): boolean => {
    if (getComputedStyle(el).pointerEvents === "none") return false;
    const points = [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5]].map(([fx, fy]) => [r.left + r.width * fx!, r.top + r.height * fy!] as const).filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
    return points.length > 0 && points.every(([x, y]) => coveredAt(el, x, y));
  };

  // Lines of text, and what the boxes around them leave of each ---------------------------

  interface Line {
    rect: DOMRect;
    /** What can be seen now. */
    seen: DOMRect | null;
    /** What can be seen now or by scrolling. */
    reach: DOMRect | null;
    sideways: "" | "side" | "ellipsis";
    by: string;
    of: Element | null;
  }
  const cut = (r: DOMRect, x1: number, y1: number, x2: number, y2: number): DOMRect | null => {
    const [a, b, c, d] = [Math.max(r.left, x1), Math.max(r.top, y1), Math.min(r.right, x2), Math.min(r.bottom, y2)];
    return c - a > 0.5 && d - b > 0.5 ? new DOMRect(a, b, c - a, d - b) : null;
  };
  const ownText = (el: Element) => [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim());
  const linesOf = (el: Element): Line[] => {
    const rects: DOMRect[] = [];
    for (const node of ownText(el)) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width >= 1 && r.height >= 1) rects.push(r);
    }
    const boxes: { box: DOMRect; x: string; y: string; ellipsis: boolean; of: Element | null }[] = [];
    let position = getComputedStyle(el).position;
    for (let e: Element | null = el; e && e !== root; e = up(e)) {
      const s = getComputedStyle(e);
      if (e !== el) {
        if (position === "fixed") break;
        if (position === "absolute" && s.position === "static" && s.transform === "none") continue;
        position = s.position;
      }
      const isRoot = e === document.body;
      if (s.display === "inline" || (s.overflowX === "visible" && s.overflowY === "visible") || isRoot) continue;
      const b = e.getBoundingClientRect();
      const ellipsis = s.textOverflow === "ellipsis" || Number(s.webkitLineClamp) > 0 || s.maskImage !== "none" || s.webkitMaskImage !== "none";
      boxes.push({ box: new DOMRect(b.left + e.clientLeft, b.top + e.clientTop, e.clientWidth, e.clientHeight), x: s.overflowX, y: s.overflowY, ellipsis, of: e });
    }
    // The window cuts what its page doesn't let anyone scroll to.
    const still = [root, document.body].map((e) => getComputedStyle(e));
    const hides = (o: string) => /hidden|clip/.test(o);
    const stuckX = still.some((s) => hides(s.overflowX));
    const stuckY = still.some((s) => hides(s.overflowY));
    boxes.push({ box: new DOMRect(0, 0, innerWidth, innerHeight), x: stuckX ? "hidden" : "page", y: stuckY ? "hidden" : "page", ellipsis: false, of: null });
    return rects.map((rect): Line => {
      let seen: DOMRect | null = rect;
      let reach: DOMRect | null = rect;
      let sideways: Line["sideways"] = "";
      let by: string | null = null;
      let cutter: Element | null = null;
      for (const { box, x, y, ellipsis, of } of boxes) {
        const inf = 1e6;
        if (seen) seen = cut(seen, x === "visible" || x === "page" ? -inf : box.left, y === "visible" || y === "page" ? -inf : box.top, x === "visible" || x === "page" ? inf : box.right, y === "visible" || y === "page" ? inf : box.bottom);
        if (!reach) continue;
        const scrolls = (o: string) => o === "auto" || o === "scroll";
        const before: DOMRect = reach;
        const next = cut(reach, hides(x) ? box.left : -inf, hides(y) ? box.top : -inf, hides(x) ? box.right : inf, hides(y) ? box.bottom : inf);
        if ((!next || next.width < before.width - 1) && hides(x) && !sideways && before.width > 1) sideways = ellipsis ? "ellipsis" : "side";
        else if ((!next || next.height < before.height - 1) && ellipsis) sideways = "ellipsis";
        if (by === null && (!next || next.width < before.width - 1 || next.height < before.height - 1)) [by, cutter] = [of ? selectorOf(of) : "", of];
        reach = next;
        // What a panel scrolls to counts as being where the panel is.
        if (reach && scrolls(x)) reach = new DOMRect(box.left, reach.top, Math.min(reach.width, box.width), reach.height);
        if (reach && scrolls(y)) reach = new DOMRect(reach.left, box.top, reach.width, Math.min(reach.height, box.height));
      }
      return { rect, seen, reach, sideways, by: by ?? "", of: cutter };
    });
  };

  /** Something painted between a text and the box that cuts it is cut as well. */
  const runsOff = (el: Element, cutter: Element): boolean => {
    const b = cutter.getBoundingClientRect();
    for (let e: Element | null = el; e && e !== cutter; e = up(e)) {
      const [s, r] = [getComputedStyle(e), e.getBoundingClientRect()];
      const paints = rgba(s.backgroundColor)[3] > 0.02 || s.backgroundImage !== "none" || s.boxShadow !== "none" || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && rgba(s.borderTopColor)[3] > 0.02);
      if (paints && (r.left < b.left - 2 || r.top < b.top - 2 || r.right > b.right + 2 || r.bottom > b.bottom + 2)) return true;
    }
    return false;
  };

  const readable = (el: Element): boolean => /[\p{L}\p{N}]/u.test(ownText(el).map((n) => n.textContent).join(""));

  const controls = (): Element[] => {
    const all = everything();
    const list = all.filter((el) => el.matches(CONTROL) && !(el.getAttribute("tabindex") === "-1" && !el.matches(CONTROL.replace("[tabindex],", ""))));
    return list;
  };
  const labelOf = (el: Element): Element | null => (/^(checkbox|radio|file)$/.test((el as HTMLInputElement).type ?? "") ? ((el as HTMLInputElement).labels?.[0] ?? null) : null);

  let undo: (() => void)[] = [];

  const api: PageA11y = {
    texts() {
      const skipped: Record<string, number> = {};
      const skip = (why: string) => void (skipped[why] = (skipped[why] ?? 0) + 1);
      const texts: TextFact[] = [];
      for (const el of everything()) {
        const field = isField(el) && el.tagName !== "DIV" && !(el as HTMLElement).isContentEditable;
        const select = el.tagName === "SELECT";
        if (!field && !select && !readable(el)) continue;
        if (el.tagName === "OPTION" || !isShown(el)) continue;
        const style = getComputedStyle(el);
        if (isDisabled(el) || (el.closest("label") && (el.closest("label") as HTMLLabelElement).control?.matches(":disabled"))) {
          skip("disabled");
          continue;
        }
        const picture = pictureAround(el);
        if (picture) {
          skip(picture);
          continue;
        }
        const size = parseFloat(style.fontSize);
        // Tiny words nobody is told about are drawing, not text.
        if (size < 8 && chain(el).some((e) => e.getAttribute("aria-hidden") === "true")) {
          skip("picture");
          continue;
        }
        let lines: DOMRect[];
        let colour = rgba(style.webkitTextFillColor);
        if (field || select) {
          const input = el as HTMLInputElement;
          if (!select && !input.value && !input.placeholder) continue;
          if (!select && !input.value) colour = rgba(getComputedStyle(el, "::placeholder").color);
          const r = el.getBoundingClientRect();
          const pad = (side: "Left" | "Top" | "Right" | "Bottom") => parseFloat(style[`padding${side}`]) + parseFloat(style[`border${side}Width`]);
          const [w, h] = [r.width - pad("Left") - pad("Right"), Math.min(size * 1.2, r.height - pad("Top") - pad("Bottom"))];
          if (w < 4 || h < 4) continue;
          lines = [new DOMRect(r.left + pad("Left"), el.tagName === "TEXTAREA" ? r.top + pad("Top") : r.top + pad("Top") + (r.height - pad("Top") - pad("Bottom") - h) / 2, Math.min(w, size * 6), h)];
        } else {
          lines = linesOf(el).flatMap((l) => (l.seen && l.seen.width >= 3 && l.seen.height >= 5 ? [l.seen] : []));
          if (el instanceof SVGElement) colour = rgba(style.fill);
        }
        lines = lines.filter((l) => !isCovered(el, l));
        if (!lines.length) continue;
        const path = chain(el);
        const unclear = style.webkitBackgroundClip === "text" || (colour[3] < 0.02 && style.backgroundImage !== "none") ? "text filled with a gradient" : path.some((e) => getComputedStyle(e).mixBlendMode !== "normal") ? "blended text" : style.textShadow !== "none" && !/rgba\(0, 0, 0, 0\)/.test(style.textShadow) ? "text with a shadow" : parseFloat(style.webkitTextStrokeWidth) > 0 ? "outlined text" : "";
        if (colour[3] < 0.02 && !unclear) continue;
        texts.push({ ...where(el), id: idOf(el), lines: lines.slice(0, 12).map(pageRect), size, weight: Number(style.fontWeight), colour, opacity: opacityOf(el), dimmed: ((e) => (e ? selectorOf(e) : ""))(path.find((e) => Number(getComputedStyle(e).opacity) < 0.98)), field: field || select, ...(unclear ? { unclear } : {}) });
      }
      return { texts, skipped };
    },

    parts() {
      const out: PartFact[] = [];
      const seenBox = new Set<Element>();
      for (const el of controls()) {
        if (!isShown(el) || isDisabled(el) || pictureAround(el) || isCovered(el, el.getBoundingClientRect())) continue;
        const words = tidy((el as HTMLElement).innerText ?? "");
        const native = el.tagName === "INPUT" && !isField(el) && getComputedStyle(el).appearance !== "none";
        if (!isField(el) && el.tagName !== "SELECT" && !/[\p{L}\p{N}]/u.test(words)) {
          // Only a picture says what it does.
          const icons = [...el.querySelectorAll("svg")].filter(isShown);
          for (const svg of icons.slice(0, 1)) {
            const paints: Rgba[] = [];
            for (const shape of svg.querySelectorAll("path,circle,rect,line,polyline,polygon,ellipse,use,text")) {
              if (shape.closest("defs,mask,clipPath,symbol")) continue;
              const s = getComputedStyle(shape);
              const own = Number(s.opacity);
              for (const [paint, alpha] of [[s.fill, s.fillOpacity], [s.stroke, parseFloat(s.strokeWidth) ? s.strokeOpacity : "0"]] as const) {
                if (paint === "none") continue;
                if (/^url/.test(paint)) paints.push([0, 0, 0, -1]);
                else {
                  const c = rgba(paint);
                  if (c[3] * Number(alpha) * own > 0.02) paints.push([c[0], c[1], c[2], c[3] * Number(alpha) * own]);
                }
              }
            }
            if (paints.length && !paints.some((p) => p[3] < 0)) out.push({ ...where(svg), selector: `${selectorOf(el)} svg`, name: nameOf(el), shape: where(el).shape, what: "icon", colours: paints, opacity: opacityOf(svg) });
          }
        }
        if (native || !(el.tagName === "SELECT" || (isField(el) && !(el as HTMLElement).isContentEditable) || el.matches("input,[role=checkbox],[role=radio],[role=switch]"))) continue;
        // Words, a knob or a mark inside say what it is, whatever its edge.
        if (!isField(el) && el.tagName !== "SELECT" && (words || el.children.length || ["::before", "::after"].some((p) => !/^(none|normal)$/.test(getComputedStyle(el, p).content)))) continue;
        // The box that is drawn around a field can belong to something around it.
        const r = el.getBoundingClientRect();
        for (let e: Element | null = el, i = 0; e && i < 4; e = up(e), i++) {
          const q = e.getBoundingClientRect();
          if (q.height > r.height + 32 || (i > 0 && e.querySelectorAll("input,select,textarea").length > 1)) break;
          const s = getComputedStyle(e);
          const lines = (["Top", "Right", "Bottom", "Left"] as const).flatMap((side) => (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== "none" ? [rgba(s[`border${side}Color`])] : [])).filter((c) => c[3] > 0.02);
          // A ring drawn as a shadow without blur.
          for (const [, c] of s.boxShadow.matchAll(/(rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)) 0px 0px 0px [1-9][\d.]*px/g)) lines.push(rgba(c!));
          const fill = rgba(s.backgroundColor);
          if (!lines.length && fill[3] < 0.02) continue;
          if (seenBox.has(e)) break;
          seenBox.add(e);
          if (s.backgroundImage === "none") out.push({ ...where(e), name: nameOf(el), what: "outline", colours: fill[3] > 0.02 ? [...lines, fill] : lines, opacity: opacityOf(e) });
          break;
        }
      }
      return out;
    },

    targets() {
      const list = controls().filter((el) => isShown(el) && !isDisabled(el) && !(el.matches("[tabindex]") && !el.matches(CONTROL.replace("[tabindex],", ""))) && !pictureAround(el) && getComputedStyle(el).pointerEvents !== "none" && !isCovered(el, el.getBoundingClientRect()));
      const spots = list.map((el) => {
        const label = labelOf(el);
        const r = el.getBoundingClientRect();
        const l = label && isShown(label) ? label.getBoundingClientRect() : null;
        const box = l ? new DOMRect(Math.min(r.left, l.left), Math.min(r.top, l.top), Math.max(r.right, l.right) - Math.min(r.left, l.left), Math.max(r.bottom, l.bottom) - Math.min(r.top, l.top)) : r;
        return { el, label, box };
      });
      return spots.map(({ el, label, box }, i) => {
        const small = box.width < 23.5 || box.height < 23.5;
        let exempt = false;
        if (small) {
          const s = getComputedStyle(el);
          // Part of a sentence.
          const sentence = s.display.startsWith("inline") && [...(el.parentElement?.childNodes ?? [])].some((n) => n !== el && /[\p{L}\p{N}]/u.test(n.nodeType === 3 ? n.textContent! : n.nodeType === 1 && !(n as Element).matches(CONTROL) && getComputedStyle(n as Element).display === "inline" ? n.textContent! : ""));
          const native = /^(checkbox|radio)$/.test((el as HTMLInputElement).type ?? "") && s.appearance !== "none" && el.clientWidth <= 13;
          const href = el.getAttribute("href");
          const elsewhere = Boolean(href && href.length > 1 && spots.some((o) => o.el !== el && o.el.getAttribute("href") === href && o.box.width >= 23.5 && o.box.height >= 23.5));
          // It may react further out than it is drawn.
          const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
          const mine = (x: number, y: number) => {
            const hit = (el.getRootNode() as Document | ShadowRoot).elementFromPoint(x, y);
            return Boolean(hit && (holds(el, hit) || (label && holds(label, hit))));
          };
          const reaches = cx > 12 && cy > 12 && cx < innerWidth - 12 && cy < innerHeight - 12 && [[-11.5, 0], [11.5, 0], [0, -11.5], [0, 11.5], [-11, -11], [11, 11], [11, -11], [-11, 11]].every(([dx, dy]) => mine(cx + dx!, cy + dy!));
          exempt = sentence || native || elsewhere || reaches;
        }
        const related = spots.flatMap((o, j) => (j !== i && (holds(o.el, el) || holds(el, o.el) || (label && (o.el === label || holds(label, o.el)))) ? [j] : []));
        return { ...where(el), rect: pageRect(box), related, exempt };
      });
    },

    canvases() {
      return everything()
        .filter((el) => el.tagName === "CANVAS" && isShown(el) && el.getBoundingClientRect().width >= 48 && el.getBoundingClientRect().height >= 48)
        .filter((el) => !tidy(el.textContent ?? "") && !["aria-label", "aria-labelledby", "title"].some((a) => el.getAttribute(a)) && !chain(el).some((e) => e.matches("[aria-hidden=true],[role=presentation],[role=none],figure:has(figcaption),[role=img],button,a")))
        .map(where);
    },

    layout() {
      const out: LayoutFact[] = [];
      const drawn: { el: Element; id: number; lines: { seen: DOMRect; high: number }[] }[] = [];
      for (const el of everything()) {
        if (!readable(el) || !isShown(el) || el instanceof SVGElement || /^(OPTION|TEXTAREA)$/.test(el.tagName) || pictureAround(el)) continue;
        const lines = linesOf(el);
        if (!lines.length) continue;
        const visible = lines.flatMap((l) => (l.seen ? [l.seen] : []));
        if (visible.length && visible.every((l) => isCovered(el, l))) continue;
        const area = (r: DOMRect | null) => (r ? r.width * r.height : 0);
        const total = lines.reduce((sum, l) => sum + area(l.rect), 0);
        const seen = lines.reduce((sum, l) => sum + area(l.reach), 0) / total;
        // The box of a line is higher than its letters, so only a large part of it counts as cut.
        const across = lines.some((l) => l.reach && l.reach.height < l.rect.height * 0.62);
        const side = lines.some((l) => l.sideways === "side" && l.reach && l.rect.width - l.reach.width > Math.max(4, l.rect.height * 0.25));
        const kind = side ? "side" : across ? "across" : lines.some((l) => l.sideways === "ellipsis") ? "ellipsis" : "";
        out.push({ ...where(el), id: idOf(el), seen, cut: kind, lines: lines.length, lost: lines.filter((l) => !l.reach).length, by: lines.find((l) => l.by)?.by ?? "", bleeds: lines.some((l) => l.of && runsOff(el, l.of)) });
        const shown = lines.flatMap((l) => (l.seen && l.seen.width >= 3 ? [{ seen: l.seen, high: l.rect.height }] : []));
        if (shown.length && opacityOf(el) > 0.5) drawn.push({ el, id: idOf(el), lines: shown });
      }
      const overlaps: ReturnType<PageA11y["layout"]>["overlaps"] = [];
      const flat = drawn.flatMap((d) => d.lines.map((l) => ({ ...d, r: l.seen, high: l.high }))).sort((p, q) => p.r.top - q.r.top);
      flat.forEach((p, i) => {
        for (let j = i + 1; j < flat.length && flat[j]!.r.top < p.r.bottom; j++) {
          const q = flat[j]!;
          if (p.el === q.el || overlaps.length > 60) continue;
          const both = cut(p.r, q.r.left, q.r.top, q.r.right, q.r.bottom);
          const part = both ? both.height / Math.min(p.high, q.high) : 0;
          if (!both || both.width < Math.max(8, Math.min(p.r.width, q.r.width) * 0.1) || part < 0.4) continue;
          const [x, y] = [both.left + both.width / 2, both.top + both.height / 2];
          if (coveredAt(p.el, x, y) || coveredAt(q.el, x, y)) continue;
          if (overlaps.some((o) => (o.a === p.id && o.b === q.id) || (o.a === q.id && o.b === p.id))) continue;
          overlaps.push({ a: p.id, b: q.id, where: where(p.el), other: nameOf(q.el), rect: pageRect(both), part });
        }
      });
      return { texts: out, overlaps };
    },

    tokens() {
      const names = new Set<string>();
      const read = (rules: CSSRuleList) => {
        for (const rule of rules) {
          const { style, cssRules } = rule as CSSStyleRule;
          if (style) for (const name of style) if (name.startsWith("--")) names.add(name);
          if (cssRules) read(cssRules);
        }
      };
      for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
        try {
          read(sheet.cssRules);
        } catch {
          // A stylesheet of another origin can't be read.
        }
      }
      const out: Record<string, string[]> = {};
      const style = getComputedStyle(document.body);
      for (const name of names) {
        const value = style.getPropertyValue(name).trim();
        if (!value || !CSS.supports("color", value) || /^(inherit|initial|unset|revert.*|currentcolor|transparent)$/i.test(value)) continue;
        const key = rgba(value).join();
        (out[key] ??= []).push(name);
      }
      return out;
    },

    paint(how) {
      for (const back of undo) back();
      undo = [];
      CSS.highlights.clear();
      if (how === "normal") return;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`*,*::before,*::after{-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important;-webkit-text-stroke-color:transparent!important}::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important}${how === "ink" ? "::highlight(mk-ink){background-color:currentColor}" : ""}`);
      const roots: (Document | ShadowRoot)[] = [document, ...everything().flatMap((el) => (el.shadowRoot ? [el.shadowRoot] : []))];
      for (const r of roots) {
        const before = [...r.adoptedStyleSheets];
        r.adoptedStyleSheets = [...before, sheet];
        undo.push(() => void (r.adoptedStyleSheets = before));
      }
      const set = (el: Element, name: string, value: string) => {
        const { style } = el as HTMLElement;
        const [was, important] = [style.getPropertyValue(name), style.getPropertyPriority(name)];
        style.setProperty(name, value, "important");
        undo.push(() => (was ? style.setProperty(name, was, important) : style.removeProperty(name)));
      };
      const ink = new Highlight();
      const inks: [Element, string][] = [];
      const hidden: Element[] = [];
      for (const el of everything()) {
        if (el instanceof SVGElement && el.closest("a,button,[role]") && el.tagName === "svg") hidden.push(el);
        if (!ownText(el).length) continue;
        const style = getComputedStyle(el);
        // The block takes the colour property, which isn't always what the letters have.
        if (el instanceof SVGElement) inks.push([el, style.fill]);
        for (const node of ownText(el)) {
          const range = document.createRange();
          range.selectNodeContents(node);
          ink.add(range);
        }
      }
      for (const [el, fill] of inks) {
        set(el, "color", fill);
        set(el, "fill", "transparent");
      }
      for (const el of hidden) set(el, "visibility", "hidden");
      if (how === "ink") CSS.highlights.set("mk-ink", ink);
    },

    describe(el) {
      const parent = up(el);
      // A field that is drawn by something else is shown by that.
      let shown: Element | null = el;
      while (shown && !isShown(shown)) shown = up(shown);
      return { ...where(el), rect: pageRect((shown ?? el).getBoundingClientRect()), visible: Boolean(shown && shown !== document.body && !isCovered(shown, shown.getBoundingClientRect())), hint: Boolean(tidy(el.getAttribute("placeholder") || el.getAttribute("title") || "")), drawing: el instanceof SVGElement && el.getAttribute("role") !== "img", hiddenText: short(tidy(el.textContent ?? ""), 32), inControl: Boolean(parent && chain(parent).some((e) => e.matches("a[href],button,[role=button],[role=link],[role=img]"))) };
    },

    focusStart() {
      (document.activeElement as HTMLElement | null)?.blur();
      stops = new Map();
      for (const el of controls()) if (isShown(el) || el.tagName === "INPUT") stops.set(el, looks(el));
      return { expected: stops.size };
    },

    focusAt() {
      let el: Element | null = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body || el === root) return null;
      const r = el.getBoundingClientRect();
      const now = looks(el);
      const before = stops.get(el);
      const label = labelOf(el);
      const visible = (isShown(el) && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight) || Boolean(label && isShown(label));
      return { ...where(el), id: idOf(el), changed: before === undefined || before !== now, visible, field: isField(el) || el.tagName === "IFRAME", modal: chain(el).some((e) => e.matches("dialog:modal,[aria-modal=true]")) };
    },

    focusEnd(reached) {
      const got = new Set(reached.map((id) => elements[id]!));
      const near = (el: Element) => [...got].some((g) => holds(g, el) || holds(el, g));
      const all = everything();
      const unreached: (Where & { why: string })[] = [];
      const clicks = all.filter((el) => {
        if (el.matches(CONTROL) || el.tagName === "LABEL" || el instanceof SVGElement) return false;
        const parent = up(el);
        // The veil behind a dialog closes it, and so does the dialog itself.
        if (el.clientWidth * el.clientHeight > innerWidth * innerHeight * 0.3 && !tidy((el as HTMLElement).innerText ?? "")) return false;
        return getComputedStyle(el).cursor === "pointer" && (!parent || getComputedStyle(parent).cursor !== "pointer") && !chain(el).some((e) => e.matches("label,summary") || e.matches(CONTROL)) && !el.querySelector(CONTROL);
      });
      const COMPOSITE = "[role=tablist],[role=radiogroup],[role=menu],[role=menubar],[role=listbox],[role=tree],[role=grid],[role=treegrid],[role=toolbar]";
      for (const el of [...controls().filter((e) => !e.matches("[tabindex='-1']:not(a,button,input,select,textarea,summary,[role],[onclick])")), ...clicks]) {
        if (got.has(el) || !isShown(el) || isDisabled(el) || pictureAround(el) || getComputedStyle(el).pointerEvents === "none") continue;
        const r = el.getBoundingClientRect();
        // Under a dialog or menu: out of reach for everyone.
        const behind = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]].map(([fx, fy]) => [r.left + r.width * fx!, r.top + r.height * fy!] as const).filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
        if (behind.length && behind.every(([x, y]) => {
          const hit = (el.getRootNode() as Document | ShadowRoot).elementFromPoint(x, y);
          return hit && !holds(el, hit) && !holds(hit, el);
        })) continue;
        if (near(el)) continue;
        // Arrow keys move inside these, so one stop is enough.
        const group = el.closest(COMPOSITE);
        if (group && ([...got].some((g) => holds(group, g)) || group.hasAttribute("aria-activedescendant"))) continue;
        if ((el as HTMLInputElement).type === "radio" && [...got].some((g) => (g as HTMLInputElement).type === "radio" && (g as HTMLInputElement).name === (el as HTMLInputElement).name)) continue;
        if (el.getAttribute("tabindex") === "-1" && (/^(tab|radio|option|menuitem.*|treeitem|gridcell)$/.test(el.getAttribute("role") ?? "") ? el.parentElement?.querySelector("[tabindex='0']") : el.closest("[aria-hidden=true]") || [...(el.parentElement?.children ?? [])].some((s) => got.has(s)))) continue;
        const why = el.getAttribute("tabindex") === "-1" ? "has tabindex=-1" : el.tagName === "A" || el.matches("button,input,select,textarea,summary") ? "is skipped" : `is a <${el.tagName.toLowerCase()}> without tabindex`;
        unreached.push({ ...where(el), why });
      }
      return { unreached, positive: [...got].filter((el) => (el as HTMLElement).tabIndex > 0).map(where) };
    },

    focusOn(id, on) {
      const el = elements[id] as HTMLElement | undefined;
      if (!el?.isConnected) return null;
      if (on) el.focus({ preventScroll: false, focusVisible: true } as FocusOptions);
      else el.blur();
      const r = el.getBoundingClientRect();
      const hit = (el.getRootNode() as Document | ShadowRoot).elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit && (holds(el, hit) || holds(hit, el)) ? pageRect(r) : null;
    },

    backwards(order) {
      const out: { from: Where; to: Where }[] = [];
      for (let i = 1; i < order.length; i++) {
        const [a, b] = [elements[order[i - 1]!]!, elements[order[i]!]!];
        const [pa, pb] = [chain(a), chain(b)];
        const common = pa.find((e) => pb.includes(e));
        if (!common || common === a || common === b) continue;
        const [ca, cb] = [pa[pa.indexOf(common) - 1]!, pb[pb.indexOf(common) - 1]!];
        // Only things laid out one after the other have an order to be compared with.
        const laid = (e: Element) => /^(static|relative)$/.test(getComputedStyle(e).position) && getComputedStyle(e).float === "none";
        if (!laid(ca) || !laid(cb) || !/flex|grid|block/.test(getComputedStyle(common).display)) continue;
        out.push({ from: { ...where(a), rect: pageRect(ca.getBoundingClientRect()) }, to: { ...where(b), rect: pageRect(cb.getBoundingClientRect()) } });
      }
      return out;
    },

    colourOnly() {
      const all = everything().filter((el) => isShown(el) && !pictureAround(el) && !isDisabled(el));
      const links = all.flatMap((el) => {
        if (el.tagName !== "A" || !el.hasAttribute("href") || getComputedStyle(el).display !== "inline" || !readable(el) || !el.parentElement) return [];
        const around = [...el.parentElement.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join("");
        const [s, p] = [getComputedStyle(el), getComputedStyle(el.parentElement)];
        if (around.replace(/[^\p{L}]/gu, "").length < 8 || s.textDecorationLine.includes("underline") || s.fontWeight !== p.fontWeight || s.fontStyle !== p.fontStyle || parseFloat(s.borderBottomWidth) > 0 || s.backgroundImage !== "none" || rgba(s.backgroundColor)[3] > 0.05) return [];
        return [{ ...where(el), colour: rgba(s.color), around: rgba(p.color) }];
      });
      // Dots and bars that say something only with their colour.
      const dots = new Map<string, { el: Element; colour: Rgba }[]>();
      for (const el of all) {
        const r = el.getBoundingClientRect();
        if (r.width > 20 || r.height > 20 || r.width < 4 || r.height < 4 || el.children.length || tidy(el.textContent ?? "") || el instanceof SVGElement || el.matches(CONTROL)) continue;
        const c = rgba(getComputedStyle(el).backgroundColor);
        if (c[3] < 0.5) continue;
        if (["aria-label", "title"].some((a) => el.getAttribute(a) || el.parentElement?.getAttribute(a))) continue;
        const key = `${el.tagName}|${el.classList[0] ?? ""}|${Math.round(r.width)}×${Math.round(r.height)}`;
        dots.set(key, [...(dots.get(key) ?? []), { el, colour: c }]);
      }
      const said = (el: Element) => tidy((el.parentElement as HTMLElement | null)?.innerText ?? "").toLowerCase().replace(/[\d.,:%]+/g, "0");
      const groups = [...dots.values()].flatMap((list) => {
        const kinds = new Map<string, { colour: Rgba; rect: Rect; name: string }>();
        for (const d of list) if (!kinds.has(d.colour.join())) kinds.set(d.colour.join(), { colour: d.colour, rect: pageRect(d.el.getBoundingClientRect()), name: short(said(d.el), 24) });
        // With other words next to each colour, the words say it.
        const words = new Set(list.map((d) => said(d.el)).filter(Boolean));
        if (kinds.size < 2 || kinds.size > 6 || list.every((d) => said(d.el)) && words.size >= kinds.size) return [];
        return [{ where: where(list[0]!.el), colours: [...kinds.values()] }];
      });
      const chosen = all.flatMap((el) => {
        if (!el.matches("[aria-selected=true],[aria-pressed=true],[aria-checked=true],[aria-current]:not([aria-current=false])")) return [];
        const other = [...(el.parentElement?.children ?? [])].find((s) => s !== el && s.tagName === el.tagName && isShown(s) && !s.matches("[aria-selected=true],[aria-pressed=true],[aria-checked=true],[aria-current]:not([aria-current=false])"));
        if (!other) return [];
        const form = (e: Element) => {
          const s = getComputedStyle(e);
          const extra = ["::before", "::after"].map((p) => getComputedStyle(e, p)).map((q) => (q.content === "none" ? "" : `${q.width}${q.height}`)).join();
          return [s.fontWeight, s.textDecorationLine, s.borderTopWidth, s.borderBottomWidth, s.borderLeftWidth, s.boxShadow === "none", extra, e.querySelectorAll("svg,img,i").length].join("|");
        };
        if (form(el) !== form(other)) return [];
        const [p, q] = [getComputedStyle(el), getComputedStyle(other)];
        const filled = rgba(p.backgroundColor)[3] > 0.05 !== rgba(q.backgroundColor)[3] > 0.05;
        // A fill where the others have none is a shape as well as a colour.
        return filled ? [] : [{ ...where(el), colours: (p.backgroundColor !== q.backgroundColor ? [rgba(p.backgroundColor), rgba(q.backgroundColor)] : [rgba(p.color), rgba(q.color)]) as [Rgba, Rgba] }];
      });
      return { links, dots: groups, chosen };
    },
  };

  let stops = new Map<Element, string>();
  /** Everything that can show the focus, on the element and right around it. */
  function looks(el: Element): string {
    const one = (e: Element, pseudo?: string) => {
      const s = getComputedStyle(e, pseudo);
      if (pseudo && s.content === "none") return "";
      return [s.outlineStyle === "none" || !parseFloat(s.outlineWidth) ? "" : `${s.outlineStyle}${s.outlineWidth}${s.outlineColor}`, s.boxShadow, s.borderTopColor, s.borderTopWidth, s.borderBottomColor, s.borderBottomWidth, s.borderLeftColor, s.backgroundColor, s.backgroundImage, s.color, s.textDecorationLine, s.opacity, s.transform, s.visibility, s.display, s.filter].join(";");
    };
    const around = [el, el.previousElementSibling, el.nextElementSibling, labelOf(el), ...chain(el).slice(1, 4)].filter((e): e is Element => Boolean(e));
    return around.map((e) => [one(e), one(e, "::before"), one(e, "::after")].join("|")).join("\n");
  }

  (window as unknown as { __mkA11y: PageA11y }).__mkA11y = api;
}
