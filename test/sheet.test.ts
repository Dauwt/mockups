import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fits, imageTokens, layoutSheets, parseSize, readableScale, SIZES, wrap, type Sheet, type SheetItem } from "../src/core/sheet.ts";

const o = { budget: SIZES.standard, labels: true };
const item = (is: Record<string, string>, width = 1180, height = 738, more: Partial<SheetItem> = {}): SheetItem => ({ is: { page: "home/r1", ...is }, width, height, ...more });
const ipad = { device: "ipad landscape" };
const phone = { device: "phone portrait" };

/** Everything a sheet must hold, whatever its arrangement. */
function sound(sheet: Sheet, budget = SIZES.standard) {
  assert.ok(fits(sheet.width, sheet.height, budget), `${sheet.width}×${sheet.height} is inside the limit`);
  const boxes = sheet.placements.map((p) => ({ x: p.x, y: p.y - p.caption.length * 17, w: p.width, h: p.height + p.caption.length * 17 }));
  boxes.forEach((a, i) => {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= sheet.width && a.y + a.h <= sheet.height, "inside the sheet");
    for (const b of boxes.slice(i + 1)) assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, "no render or caption covers another");
  });
}

describe("sheets", () => {
  it("stay inside the limits of every current vision model", () => {
    const { standard, large } = SIZES;
    assert.ok(fits(1600, 1600, standard) && !fits(2000, 2000, standard) && !fits(2001, 100, standard));
    // The most a standard sheet can cost is inside Claude's high-resolution limit too.
    assert.ok(imageTokens(1600, 1600) <= large.patches && imageTokens(2000, 1248) <= large.patches);
    assert.deepEqual(parseSize("1200x800"), { width: 1200, height: 800, patch: 32, patches: Infinity });
    assert.throws(() => parseSize("huge"), /--size/);
  });

  it("say once what is shared, and on each render only what differs", () => {
    const { sheets } = layoutSheets([item({ ...ipad, theme: "light" }), item({ ...ipad, theme: "dark" })], o);
    assert.equal(sheets.length, 1);
    sound(sheets[0]!);
    assert.match(sheets[0]!.title.join(" "), /home\/r1 · ipad landscape · page 1180×738 · shown at \d+%/);
    assert.deepEqual(sheets[0]!.placements.map((p) => p.caption.map((c) => c.text)), [["light"], ["dark"]]);
  });

  it("never put two areas of one page in the same place", () => {
    const areas = [0, 300, 600].map((y) => item({ ...ipad, theme: "light" }, 420, 260, { area: `area 420×260 at 0,${y}` }));
    const others = ["light", "dark"].map((theme) => item({ ...phone, theme }, 390, 260, { area: "area 390×260 at 0,0" }));
    for (const s of layoutSheets([...areas, ...others, item({ ...ipad, theme: "dark" })], o).sheets) sound(s);
  });

  it("show the size with each render when it differs", () => {
    const { sheets } = layoutSheets([item(ipad), item(phone, 390, 699)], o);
    sound(sheets[0]!);
    assert.match(sheets[0]!.placements[1]!.caption.map((c) => c.text).join(" "), /phone portrait.*390×699/);
    assert.doesNotMatch(sheets[0]!.title.join(" "), /page/);
  });

  it("put one dimension in columns and the other in rows", () => {
    const items = ["one", "two"].flatMap((state) => ["light", "dark"].map((theme) => item({ state, theme })));
    const at = layoutSheets(items, o).sheets[0]!.placements;
    assert.equal(at[0]!.x, at[2]!.x);
    assert.equal(at[0]!.y, at[1]!.y);
    assert.equal(at[1]!.x, at[3]!.x);
  });

  it("never enlarge a page, and never waste an image on margins", () => {
    const { sheets } = layoutSheets([item(phone, 390, 699)], o);
    assert.equal(sheets[0]!.scale, 1);
    assert.ok(sheets[0]!.width < 420);
  });

  it("split instead of making text too small, where a dimension changes", () => {
    const items = ["ipad landscape", "desktop"].flatMap((device) => Array.from({ length: 6 }, (_, i) => item({ device, state: `s${i}` }, 1440, 813, { bodyText: 14 })));
    const { sheets, minScale, tooSmall } = layoutSheets(items, o);
    assert.equal(tooSmall, false);
    assert.ok(sheets.length > 1);
    for (const s of sheets) {
      sound(s);
      assert.ok(s.scale >= minScale, `${s.scale} is readable`);
    }
    assert.deepEqual(sheets.flatMap((s) => s.placements.map((p) => p.item)).sort((a, b) => a - b), items.map((_, i) => i), "everything is shown once");
  });

  it("know how small text can be", () => {
    assert.ok(readableScale(15) * 15 >= 7.4);
    assert.ok(readableScale(12) > readableScale(16));
  });

  it("cut a long page into columns that cover all of it", () => {
    const { sheets } = layoutSheets([item(phone, 390, 4200, { long: true })], o);
    sound(sheets[0]!);
    const parts = sheets[0]!.placements.map((p) => p.part);
    assert.ok(parts.length > 1);
    assert.equal(parts[0]!.y, 0);
    parts.slice(1).forEach((p, i) => assert.equal(p.y, parts[i]!.y + parts[i]!.height));
    assert.equal(parts.at(-1)!.y + parts.at(-1)!.height, 4200);
  });

  it("obey an exact scale, columns and no labels", () => {
    const four = Array.from({ length: 4 }, (_, i) => item({ state: `s${i}` }, 390, 699));
    const { sheets } = layoutSheets(four, { ...o, labels: false, scale: 0.5, columns: 2 });
    assert.equal(sheets[0]!.scale, 0.5);
    assert.equal(sheets[0]!.title.length, 0);
    assert.equal(new Set(sheets[0]!.placements.map((p) => p.x)).size, 2);
    assert.ok(sheets[0]!.placements.every((p) => !p.caption.length));
  });

  it("keep before and after next to each other", () => {
    const pairs = [0, 1, 2].flatMap((i) => ["before", "after"].map((side) => item({ state: `s${i}`, side }, 1440, 813)));
    for (const s of layoutSheets(pairs, { ...o, pairs: true }).sheets) {
      sound(s);
      for (let i = 0; i < s.placements.length; i += 2) assert.equal(s.placements[i]!.y, s.placements[i + 1]!.y);
    }
  });

  it("say so when even one render can't be readable", () => {
    const { sheets, tooSmall } = layoutSheets([item(ipad, 2560, 1440)], { ...o, budget: parseSize("400x300") });
    assert.equal(tooSmall, true);
    assert.equal(sheets.length, 1);
  });

  it("wrap captions at separators, and cut words that are too long", () => {
    assert.deepEqual(wrap("home · one two", 80, 10), ["home", "one two"]);
    assert.ok(wrap("a-very-long-name-without-spaces", 100, 10).every((l) => l.length <= 10));
  });
});
