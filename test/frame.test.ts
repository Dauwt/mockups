import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../src/server/frame.js", import.meta.url), "utf8");
const VIEWER = "http://localhost:4700";

/** Runs the script in a stand-in for a framed mockup's window. */
function load() {
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const sent: { message: Record<string, unknown>; origin: string }[] = [];
  const parent = { postMessage: (message: Record<string, unknown>, origin: string) => sent.push({ message, origin }) };
  const window = { parent, addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] ??= []).push(fn) };
  runInNewContext(source, { window });
  const fire = (type: string, event: Record<string, unknown> = {}) => {
    const e = { defaultPrevented: false, preventDefault: () => (e.defaultPrevented = true), ...event };
    for (const fn of listeners[type] ?? []) fn(e);
    return e;
  };
  const hello = (data: object = { type: "mk:hello", frame: "f1" }, from: unknown = parent) => fire("message", { source: from, origin: VIEWER, data });
  const types = () => sent.map((s) => s.message.type);
  return { fire, hello, sent, types };
}
const wheel = { ctrlKey: true, clientX: 10, clientY: 20, deltaX: 0, deltaY: -5, deltaMode: 0 };

describe("framed mockups", () => {
  it("keeps input to itself until the viewer says hello", () => {
    const page = load();
    page.hello({ type: "other", frame: "f1" });
    page.hello({ type: "mk:hello", frame: "f1" }, {});
    page.fire("keydown", { key: "Escape" });
    assert.equal(page.fire("wheel", wheel).defaultPrevented, false, "the browser zooms a page opened directly");
    assert.deepEqual(page.sent, []);
  });

  it("forwards Escape and zooming to the viewer only", () => {
    const page = load();
    page.hello();
    page.hello(); // A second hello doesn't send everything twice.
    page.sent.length = 0;
    page.fire("keydown", { key: "Escape" });
    page.fire("keydown", { key: "a" });
    assert.equal(page.fire("wheel", wheel).defaultPrevented, true);
    assert.equal(page.fire("wheel", { ...wheel, ctrlKey: false }).defaultPrevented, false, "the page still scrolls");
    assert.deepEqual(page.types(), ["mk:escape", "mk:wheel"]);
    assert.ok(page.sent.every((s) => s.origin === VIEWER && s.message.frame === "f1"));
    const { x, y, deltaY } = page.sent[1]!.message;
    assert.deepEqual([x, y, deltaY], [10, 20, -5]);
  });

  it("leaves both to a mockup that handles them", () => {
    const page = load();
    page.hello();
    page.sent.length = 0;
    page.fire("keydown", { key: "Escape", defaultPrevented: true });
    page.fire("wheel", { ...wheel, defaultPrevented: true });
    assert.deepEqual(page.sent, []);
  });
});
