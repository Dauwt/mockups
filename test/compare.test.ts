import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { colourDistance, compare, coveringViews, mergeFindings, similarity, type Finding, type PageUnits, type Unit } from "../src/core/compare.ts";

const text = (words: string, x: number, y: number, more: Partial<Unit> = {}): Unit => ({
  kind: "text", role: null, text: words, x, y, w: words.length * 8, h: 18, inView: true, parent: -1, path: `/p:${words}`, selector: "p",
  colour: "#111111", family: "Inter", size: 15, weight: 400, italic: false, underline: false, struck: false, spacing: 0, line: 20, lines: 1, cut: false, ...more,
});
const box = (words: string, x: number, y: number, w: number, h: number, more: Partial<Unit> = {}): Unit => ({
  kind: "box", role: null, text: words, x, y, w, h, inView: true, parent: -1, path: `/div:${words}`, selector: "div", fill: "#ffffff", border: "", radius: 8, shadow: "", ...more,
});
const page = (units: Unit[], more: Partial<PageUnits> = {}): PageUnits => ({ units, width: 1180, height: 738, background: "#eeeeee", overflow: 0, ignored: 0, notCompared: {}, ...more });
const diff = (a: Unit[], b: Unit[]) => compare(page(a), page(b), { sameMarkup: true, tolerance: 1 }).findings;
const check = (a: Unit[], b: Unit[]) => compare(page(a), page(b), { sameMarkup: false, tolerance: 4 }).findings;
const say = (f: Finding[]) => f.map((x) => `${x.kind}: ${x.what}: ${x.change}`);

const button = (words: string, y: number, more: Partial<Unit> = {}, label: Partial<Unit> = {}, at = 0) => [box(words, 20, y, 120, 40, { role: "button", ...more }), text(words, 36, y + 11, { role: "button", parent: at, ...label })];

describe("comparing pages", () => {
  it("finds nothing between equal pages", () => {
    const units = [text("Title", 20, 20, { size: 28 }), text("Body", 20, 60)];
    assert.deepEqual(diff(units, structuredClone(units)), []);
  });

  it("tells everything about one element together", () => {
    const [f, ...rest] = diff(button("Save", 100), button("Save changes", 100, {}, { size: 16 }));
    assert.equal(rest.length, 0);
    assert.equal(f!.what, 'button "Save"');
    assert.match(f!.change, /text "Save" → "Save changes"; 15px → 16px/);
  });

  it("tells the same change on many elements once", () => {
    const rows = (colour: string) => ["Ana", "Rui", "Eva", "Ivo"].map((n, i) => text(n, 20, 40 * i, { colour }));
    const found = diff(rows("#111111"), rows("#aa3311"));
    assert.equal(found.length, 1);
    assert.equal(found[0]!.count, 4);
  });

  it("reports the cause of a move, and what only follows apart from it", () => {
    const list = (h: number, shift: number) => [box("Header", 0, 0, 1180, h), ...["One", "Two", "Three"].map((n, i) => text(n, 20, 100 + shift + 40 * i))];
    const found = diff(list(60, 0), list(76, 16));
    assert.deepEqual(found.map((f) => f.kind), ["size", "follows"]);
    assert.match(found[1]!.change, /16px down, because box "Header" is 16px taller/);
  });

  it("reports spacing where it changed, not on everything below", () => {
    const at = (gap: number) => [text("Title", 20, 20), ...["One", "Two", "Three"].map((n, i) => text(n, 20, 38 + gap + 40 * i))];
    const found = diff(at(10), at(26));
    assert.equal(found.length, 1);
    assert.match(found[0]!.change, /space below "Title" 10px → 26px, and 2 more elements moved with it/);
  });

  it("reports a missing card once, with how much was in it", () => {
    const card = [box("Card", 20, 100, 300, 200), text("Alpha", 30, 110, { parent: 1 }), text("Beta", 30, 140, { parent: 1 })];
    const found = check([text("Title", 20, 20), ...card], [text("Title", 20, 20)]);
    assert.deepEqual(say(found), ['missing: box "Card": missing with the 2 elements in it']);
  });

  it("matches by what is seen, whatever the markup", () => {
    const mockup = [text("Title", 20, 20, { path: "/h1", role: "heading" }), ...button("Save", 100, {}, {}, 1)];
    const build = [text("Title", 21, 22, { path: "/div/span", family: "__Inter_a1b2c3" }), ...button("Save", 102, { path: "/a" }, {}, 1)];
    assert.deepEqual(say(check(mockup, build)), []);
  });

  it("reads a line as one text, however many elements it is in", () => {
    const parts = [text("Three", 20, 20, { w: 40 }), text("crates", 64, 20, { w: 48 })];
    assert.deepEqual(check([text("Three crates", 20, 20, { w: 92 })], parts), []);
    assert.equal(check([text("Three crates", 20, 20, { w: 92 })], [parts[0]!, text("crates", 64, 20, { w: 48, weight: 700 })]).length > 0, true);
  });

  it("recognises other data in a list", () => {
    const list = (names: string[]) => [box(names.join(" "), 0, 80, 600, names.length * 50), ...names.map((n, i) => text(n, 20, 95 + i * 50, { parent: 0 }))];
    const found = check(list(["Marta Reis", "João Pinto", "Lena Sousa"]), list(["Tiago Alves", "Rita Costa", "Nuno Melo", "Eva Vaz", "Ivo Lima"]));
    assert.deepEqual([...new Set(found.map((f) => f.kind))], ["content"], say(found).join("\n"));
  });

  it("doesn't call the label of a button data", () => {
    assert.deepEqual(check(button("Save", 100), button("Keep", 100)).map((f) => f.kind), ["text"]);
  });

  it("lets small differences pass in a build, but not between versions", () => {
    const [a, b] = [[box("Card", 20, 20, 300, 100)], [box("Card", 22, 20, 303, 100, { fill: "#fefefe", radius: 9 })]];
    assert.deepEqual(check(a, b), []);
    assert.notEqual(diff(a, b).length, 0);
  });

  it("puts the most important first", () => {
    const a = [text("Title", 20, 20, { weight: 700 }), box("Card", 20, 60, 300, 100, { radius: 4 }), text("Gone for good", 20, 400)];
    const b = [text("Title", 20, 20), box("Card", 20, 60, 300, 100, { radius: 16 })];
    assert.deepEqual(check(a, b).map((f) => f.kind), ["missing", "weight", "radius"]);
  });

  it("says when a build scrolls sideways or is another page altogether", () => {
    const wide = compare(page([text("A", 0, 0)]), page([text("A", 0, 0)], { overflow: 120 }), { sameMarkup: false, tolerance: 4 });
    assert.match(wide.findings[0]!.change, /120px wider than the screen/);
    const many = Array.from({ length: 20 }, (_, i) => text(`Word ${String.fromCharCode(65 + i)}lpha`, 20, 30 * i));
    const other = compare(page(many), page([text("Sign in", 600, 900, { size: 30 })]), { sameMarkup: false, tolerance: 4 });
    assert.equal(other.findings.length, 1);
    assert.match(other.findings[0]!.change, /looks like another page: only 0 of the 20/);
    assert.equal(other.findings[0]!.whole, true);
  });

  it("measures words and colours", () => {
    assert.equal(similarity("Save", "Save"), 1);
    assert.equal(similarity("12 crates", "96 crates"), 0.8);
    assert.equal(similarity("Save", "Harvest"), 0);
    assert.ok(colourDistance("#ffffff", "#fefefe") < 0.01 && colourDistance("#b9542f", "#2f6db9") > 0.2);
  });
});

describe("findings on several views", () => {
  const f = (what: string, change: string, more: Partial<Finding> = {}): Finding => ({ kind: "size", what, change, count: 1, a: [{ x: 0, y: 0, w: 10, h: 10 }], b: [], selectors: { a: [], b: [] }, inView: true, ...more });

  it("merges the same difference and keeps where it was seen", () => {
    const merged = mergeFindings([[f('box "Card"', "width 300px → 320px")], [f('box "Card"', "width 200px → 210px")], []]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]!.varies, true);
    assert.deepEqual(merged[0]!.views.map((v) => v.view), [0, 1]);
  });

  it("keeps two things on one page apart", () => {
    assert.equal(mergeFindings([[f("box at 1,1", "height 10px → 20px"), f("box at 9,9", "height 30px → 40px")]]).length, 2);
  });

  it("merges a change that touches other elements elsewhere", () => {
    const merged = mergeFindings([[f('button "A"', "14px → 15px", { names: ['button "A"'] })], [f('button "A", button "B"', "14px → 15px", { names: ['button "A"', 'button "B"'] })]]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]!.what, 'button "A", button "B"');
  });

  it("chooses the fewest views that show everything", () => {
    const merged = mergeFindings([[f("x", "one")], [f("x", "one"), f("y", "two")], [f("y", "two")]]);
    assert.deepEqual(coveringViews(merged), [1]);
  });
});
