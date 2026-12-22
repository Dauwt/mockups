/**
 * What a rendered page shows, as a flat list of units that doesn't depend on its markup (CONTRACT.md §9):
 * runs of text, boxes that paint something, and pictures. Runs inside the page, so it can't use anything outside itself.
 */
import type { PageUnits } from "../core/compare.ts";

export function pageUnits(ignore: string[]): PageUnits {
  type Rgba = [number, number, number, number];
  type Raw = PageUnits["units"][number];
  const units: Raw[] = [];
  const notCompared: Record<string, number> = {};
  const skipped = (what: string) => (notCompared[what] = (notCompared[what] ?? 0) + 1);
  const width = document.documentElement.clientWidth;
  const height = Math.max(document.documentElement.scrollHeight, innerHeight);

  // Colours come in many notations; a canvas turns them all into the bytes on screen.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const colours = new Map<string, Rgba>();
  const rgba = (css: string): Rgba => {
    let c = colours.get(css);
    if (!c) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      colours.set(css, (c = [r!, g!, b!, a! / 255]));
    }
    return c;
  };
  const over = (top: Rgba, alpha: number, below: Rgba): Rgba => {
    const a = top[3] * alpha;
    const mix = (i: 0 | 1 | 2) => Math.round(top[i] * a + below[i] * (1 - a));
    return [mix(0), mix(1), mix(2), 1];
  };
  const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((n) => n.toString(16).padStart(2, "0")).join("")}`;

  // The family that is really used: the first one in the list that this page can draw.
  const families = new Map<string, string>();
  const drawn = (list: string): string => {
    const known = families.get(list);
    if (known) return known;
    const width = (font: string) => {
      ctx.font = font;
      return ctx.measureText("mmmwwwiiilll0123QRg").width;
    };
    const generic = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-.+|-apple-system|BlinkMacSystemFont|math|emoji)$/i;
    let found = "";
    for (const part of list.split(",")) {
      const name = part.trim().replace(/^["']|["']$/g, "");
      const loaded = [...document.fonts].some((f) => f.status === "loaded" && f.family.replace(/^["']|["']$/g, "") === name);
      if (loaded || generic.test(name) || ["monospace", "serif"].every((base) => width(`40px "${name}", ${base}`) !== width(`40px ${base}`))) {
        found = name;
        break;
      }
    }
    families.set(list, found || "the browser's default");
    return found || "the browser's default";
  };

  const hash = (text: string) => {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return h.toString(36);
  };
  /** Page text ends up in a terminal: no control characters. */
  const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/\p{C}/gu, "").trim();
  const ignored = new Set<Element>();
  for (const selector of ignore) for (const el of document.querySelectorAll(selector)) ignored.add(el);

  const ROLES: Record<string, string> = { BUTTON: "button", A: "link", SELECT: "select", TEXTAREA: "field", H1: "heading", H2: "heading", H3: "heading", H4: "heading", H5: "heading", H6: "heading", TH: "column header", LABEL: "label", SUMMARY: "button" };
  const roleOf = (el: Element): string | null => {
    const role = el.getAttribute("role");
    if (role && role !== "presentation" && role !== "none") return role === "textbox" || role === "searchbox" ? "field" : role;
    if (el.tagName === "INPUT") {
      const type = (el as HTMLInputElement).type;
      return /^(button|submit|reset)$/.test(type) ? "button" : /^(checkbox|radio|range)$/.test(type) ? type : "field";
    }
    if (el.tagName === "A" && !el.hasAttribute("href")) return null;
    return ROLES[el.tagName] ?? null;
  };
  const selectorOf = (el: Element): string => {
    const one = (e: Element) => e.tagName.toLowerCase() + (e.id ? `#${CSS.escape(e.id)}` : [...e.classList].slice(0, 2).map((c) => `.${CSS.escape(c)}`).join(""));
    const parts = [one(el)];
    for (let up = el.parentElement; up && up !== document.body && parts.length < 3 && !parts[0]!.includes("#"); up = up.parentElement) parts.unshift(one(up));
    return parts.join(" > ");
  };

  interface Around {
    /** What is painted behind, or null when it is a picture or gradient. */
    behind: Rgba | null;
    alpha: number;
    parent: number;
    path: string;
    role: string | null;
    /** Lines through text are drawn by an ancestor, and its descendants don't know. */
    lines: string;
    /** Page area this element can be seen in without scrolling inside the page, and the area it can be scrolled into. */
    seen: [number, number, number, number];
    reach: [number, number, number, number];
  }
  const cut = (a: Around["seen"], b: Around["seen"]): Around["seen"] => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  const has = (r: Around["seen"], x: number, y: number, w: number, h: number) => x < r[2] - 0.5 && y < r[3] - 0.5 && x + w > r[0] + 0.5 && y + h > r[1] + 0.5;

  /** Hidden under something opaque, such as a dialog: what can be hit at five points belongs to other elements. */
  const covered = (el: Element, style: CSSStyleDeclaration, x: number, y: number, w: number, h: number): boolean => {
    if (style.pointerEvents === "none") return false;
    const root = el.getRootNode() as Document | ShadowRoot;
    let tested = 0;
    for (const [fx, fy] of [[0.5, 0.5], [0.1, 0.2], [0.9, 0.2], [0.1, 0.8], [0.9, 0.8]] as const) {
      const px = x + w * fx - scrollX;
      const py = y + h * fy - scrollY;
      if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) continue;
      tested++;
      // From the top down: a dialog may be opaque under a backdrop that isn't.
      let opaque = false;
      for (const hit of root.elementsFromPoint(px, py)) {
        if (hit === el || el.contains(hit) || hit.contains(el)) break;
        const s = getComputedStyle(hit);
        if (rgba(s.backgroundColor)[3] * Number(s.opacity) > 0.95) {
          opaque = true;
          break;
        }
      }
      if (!opaque) return false;
    }
    return tested > 0;
  };

  const visit = (el: Element, around: Around, index: number): void => {
    if (ignored.has(el) || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD|LINK|META|TITLE|BR|WBR)$/.test(el.tagName)) return;
    const style = getComputedStyle(el);
    if (style.display === "none") return;
    const alpha = around.alpha * Number(style.opacity);
    if (alpha < 0.02) return;
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + scrollX, r.top + scrollY];
    const visible = style.visibility === "visible";
    const role = roleOf(el) ?? around.role;
    const path = `${around.path}/${el.tagName.toLowerCase()}${el.classList.length ? `.${el.classList[0]}` : ""}:${index}`;
    let { seen, reach } = around;
    if (style.position === "fixed") seen = reach = [0, 0, width, height];
    const place = (px: number, py: number, w: number, h: number) =>
      w >= 0.5 && h >= 0.5 && px + w > 0 && py + h > 0 && px < width && has(reach, px, py, w, h) ? { x: px, y: py, w, h, inView: has(seen, px, py, w, h) } : null;
    const lines = /inline-|absolute|fixed/.test(style.display + style.position) || style.float !== "none" ? style.textDecorationLine : `${around.lines} ${style.textDecorationLine}`;
    const base = { role, path, selector: "", parent: around.parent };
    const add = (unit: Omit<Raw, "selector">): number => units.push({ ...unit, selector: selectorOf(el) }) - 1;

    let behind = around.behind;
    let parent = around.parent;
    const tag = el.tagName.toLowerCase();
    // A page drawn in small, such as a thumbnail: nobody reads its text.
    const small = el instanceof HTMLElement && el.offsetWidth > 100 && r.width / el.offsetWidth < 0.35;
    const picture = small || /^(img|svg|canvas|video|iframe|object|embed)$/.test(tag);
    const at = visible ? place(x, y, r.width, r.height) : null;
    const label = tidy(el.getAttribute("aria-label") ?? el.getAttribute("alt") ?? el.getAttribute("title") ?? "");

    // A box: something of its own is painted here.
    const fill = rgba(style.backgroundColor);
    const image = style.backgroundImage !== "none";
    const filled = fill[3] * alpha > 0.01 ? (behind ? over(fill, alpha, behind) : fill[3] > 0.99 && alpha > 0.99 ? fill : null) : behind;
    const borders = (["Top", "Right", "Bottom", "Left"] as const).map((side) => {
      const size = parseFloat(style[`border${side}Width`]);
      const c = rgba(style[`border${side}Color`]);
      return size > 0 && style[`border${side}Style`] !== "none" && c[3] * alpha > 0.03 ? `${Math.round(size * 10) / 10}px ${hex(filled ? over(c, alpha, filled) : c)}` : "";
    });
    const shadow = style.boxShadow !== "none" && !/^rgba\(0, 0, 0, 0\)[^,]*$/.test(style.boxShadow) ? style.boxShadow : "";
    const paints = Boolean(image || shadow || borders.some(Boolean) || (fill[3] * alpha > 0.01 && (!filled || !behind || hex(filled) !== hex(behind))));
    const isRoot = el === document.body || el === document.documentElement;
    if (at && !picture && paints && !isRoot && !covered(el, style, x, y, r.width, r.height)) {
      parent = add({
        ...base,
        ...at,
        kind: "box",
        role: roleOf(el),
        text: label || tidy((el as HTMLElement).innerText ?? "").slice(0, 120),
        fill: image ? `picture ${hash(style.backgroundImage)}` : filled ? hex(filled) : "unknown",
        border: borders.every((b) => b === borders[0]) ? borders[0]! : borders.map((b, i) => (b ? `${["top", "right", "bottom", "left"][i]} ${b}` : "")).filter(Boolean).join(", "),
        radius: Math.min(parseFloat(style.borderTopLeftRadius) * (style.borderTopLeftRadius.includes("%") ? r.width / 100 : 1) || 0, r.width / 2, r.height / 2),
        shadow: shadow ? hash(shadow) : "",
      });
      if (image) skipped("background picture or gradient");
    }
    behind = image ? null : filled;
    if (isRoot && !behind) behind = [255, 255, 255, 1];

    if (picture) {
      if (at && !covered(el, style, x, y, r.width, r.height)) {
        const src = small ? el.innerText : tag === "img" ? ((el as HTMLImageElement).currentSrc || "") : tag === "svg" ? [...el.querySelectorAll("path,circle,rect,line,polyline,polygon,use,text")].map((n) => ["d", "points", "href", "cx", "cy", "r", "x", "y", "width", "height"].map((k) => n.getAttribute(k) ?? "").join()).join() : "";
        const c = rgba(style.color);
        add({ ...base, ...at, kind: "picture", role: role === "img" ? around.role : role, text: label, picture: small ? "thumbnail" : tag, source: src ? hash(src.replace(/^https?:\/\/[^/]+/, "")) : "", ...(tag === "svg" ? { colour: hex(behind ? over(c, alpha, behind) : c) } : {}) });
        if (small) skipped("thumbnail");
        else if (tag !== "img" && tag !== "svg") skipped(tag);
      }
      return;
    }

    // Text written directly in this element, however many text nodes it is split into.
    const field = (tag === "input" && !/^(checkbox|radio|range|hidden|color|file)$/.test((el as HTMLInputElement).type)) || tag === "textarea" || tag === "select";
    const nodes = field ? [] : [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim());
    let text = tidy(nodes.map((n) => n.textContent).join(" "));
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    const tops: number[] = [];
    if (field) {
      const input = el as HTMLInputElement;
      text = tidy(tag === "select" ? ((el as HTMLSelectElement).selectedOptions[0]?.text ?? "") : input.value || input.placeholder);
      const pad = (side: "Left" | "Top" | "Right" | "Bottom") => parseFloat(style[`padding${side}`]) + parseFloat(style[`border${side}Width`]);
      [left, top, right, bottom] = [r.left + pad("Left"), r.top + pad("Top"), r.right - pad("Right"), r.bottom - pad("Bottom")];
      tops.push(top);
    }
    for (const node of nodes) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const q of range.getClientRects()) {
        if (q.width < 0.5) continue;
        [left, top, right, bottom] = [Math.min(left, q.left), Math.min(top, q.top), Math.max(right, q.right), Math.max(bottom, q.bottom)];
        if (!tops.some((t) => Math.abs(t - q.top) < q.height / 2)) tops.push(q.top);
      }
    }
    if (text && visible && right > left) {
      // Cut off by its own box, as with an ellipsis.
      if (/hidden|clip/.test(style.overflowX)) right = Math.min(right, r.right);
      const spot = place(left + scrollX, top + scrollY, right - left, bottom - top);
      // Text for screen readers only is kept in a box of 1px.
      if (spot && spot.w >= 4 && spot.h >= 4 && !covered(el, style, spot.x, spot.y, spot.w, spot.h)) {
        const placeholder = field && tag !== "select" && !(el as HTMLInputElement).value;
        const c = rgba(placeholder ? getComputedStyle(el, "::placeholder").color : style.color);
        const line = parseFloat(style.lineHeight);
        const transform = style.textTransform;
        add({
          ...base,
          ...spot,
          parent,
          kind: "text",
          text: transform === "uppercase" ? text.toLocaleUpperCase() : transform === "lowercase" ? text.toLocaleLowerCase() : transform === "capitalize" ? text.replace(/(^|\s)\S/g, (m) => m.toLocaleUpperCase()) : text,
          colour: hex(behind ? over(c, alpha, behind) : c),
          family: drawn(style.fontFamily),
          size: parseFloat(style.fontSize),
          weight: Number(style.fontWeight),
          italic: style.fontStyle !== "normal",
          underline: lines.includes("underline"),
          struck: lines.includes("line-through"),
          spacing: parseFloat(style.letterSpacing) || 0,
          line: Number.isFinite(line) ? line : 0,
          lines: tops.length,
          cut: el.scrollWidth > el.clientWidth + 1 && style.textOverflow === "ellipsis" && /hidden|clip/.test(style.overflowX),
        });
      }
    }

    // Children can be seen only inside a box that clips, and reached only when it scrolls.
    if (!isRoot && /hidden|clip|auto|scroll/.test(style.overflowX + style.overflowY)) {
      const box: Around["seen"] = [x + el.clientLeft, y + el.clientTop, x + el.clientLeft + el.clientWidth, y + el.clientTop + el.clientHeight];
      seen = cut(seen, box);
      const scrolls = (o: string) => o === "auto" || o === "scroll";
      reach = cut(reach, [scrolls(style.overflowX) ? -1e6 : box[0], scrolls(style.overflowY) ? -1e6 : box[1], scrolls(style.overflowX) ? 1e6 : box[2], scrolls(style.overflowY) ? 1e6 : box[3]]);
    }
    const next: Around = { behind, alpha, parent, path, role, lines, seen, reach };
    let i = 0;
    const slotted = el instanceof HTMLSlotElement ? el.assignedElements() : [];
    for (const child of slotted.length ? slotted : el.shadowRoot ? el.shadowRoot.children : el.children) visit(child, next, i++);
  };

  visit(document.documentElement, { behind: [255, 255, 255, 1], alpha: 1, parent: -1, path: "", role: null, lines: "", seen: [0, 0, width, height], reach: [0, 0, 1e6, 1e6] }, 0);
  return {
    units,
    width,
    height,
    background: hex(((): Rgba => {
      let c: Rgba = [255, 255, 255, 1];
      for (const el of [document.documentElement, document.body]) c = over(rgba(getComputedStyle(el).backgroundColor), 1, c);
      return c;
    })()),
    overflow: Math.max(0, document.documentElement.scrollWidth - width),
    ignored: ignored.size,
    notCompared,
  };
}
