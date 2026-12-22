import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clampScale, coast, contain, fitView, focusView, glide, nextStop, range, resist, unresist, velocity, zoomAt, type Range, type View } from "../web/components/canvas/view.ts";
import { isStep, readWheel, zoomFactor } from "../web/components/canvas/wheel.ts";

const close = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const inset = { top: 10, right: 20, bottom: 30, left: 40 };

describe("canvas view", () => {
  it("fits and centres in the space the inset leaves", () => {
    const view = fitView({ width: 2000, height: 1000 }, { width: 1060, height: 640 }, inset);
    assert.deepEqual(view, { scale: 0.5, x: 40, y: 60 });
    assert.equal(fitView({ width: 100, height: 100 }, { width: 1060, height: 640 }, inset).scale, 1, "never above real size");
  });

  it("keeps the point under the pointer while zooming", () => {
    const from: View = { x: 30, y: -20, scale: 0.4 };
    const at = { x: 300, y: 200 };
    const to = zoomAt(from, at, 1.7);
    close((at.x - from.x) / from.scale, (at.x - to.x) / to.scale);
    close((at.y - from.y) / from.scale, (at.y - to.y) / to.scale);
  });

  it("keeps that point during a smooth zoom too, and arrives", () => {
    const from: View = { x: 30, y: -20, scale: 0.4 };
    const at = { x: 300, y: 200 };
    const target = zoomAt(from, at, 1.7);
    let view = from;
    for (let i = 0; view !== target; i++) {
      view = glide(view, target, 16);
      close((at.x - view.x) / view.scale, (at.x - from.x) / from.scale, 0.01);
      assert.ok(i < 60, "arrives within a second");
    }
  });

  it("focuses one part: centred in the free space, and never larger than real size", () => {
    const area = { width: 1000, height: 800 };
    const inset = { top: 100, right: 50, bottom: 100, left: 150 };
    const part = { x: 2000, y: 500, width: 400, height: 1200 };
    const view = focusView(part, area, inset);
    assert.equal(view.scale, 0.5);
    close(view.x + (part.x + part.width / 2) * view.scale, 550);
    close(view.y + (part.y + part.height / 2) * view.scale, 400);
    assert.equal(focusView({ ...part, height: 300 }, area, inset).scale, 1);
  });

  it("limits zoom, but always lets everything be shown", () => {
    assert.equal(clampScale(9), 4);
    assert.equal(clampScale(0.01), 0.05);
    assert.equal(clampScale(0.01, 0.02), 0.02);
    assert.equal(nextStop(0.8, 1), 1);
    assert.equal(nextStop(1, -1), 0.75);
    assert.equal(nextStop(4, 1), 4);
  });

  it("keeps part of the content in view", () => {
    const area = { width: 800, height: 600 };
    const size = { width: 2000, height: 100 };
    assert.deepEqual(range(2000, 800), [-1800, 600]);
    assert.deepEqual(range(100, 600), [0, 500], "small content stays whole");
    assert.deepEqual(contain({ x: -5000, y: 900, scale: 1 }, size, area), { x: -1800, y: 500, scale: 1 });
  });

  it("resists past a bound, and can be caught there without a jump", () => {
    const bounds: Range = [0, 100];
    assert.equal(resist(50, bounds, 400), 50);
    const shown = resist(300, bounds, 400);
    assert.ok(shown > 100 && shown < 300);
    close(unresist(shown, bounds, 400), 300);
    close(unresist(resist(-250, bounds, 400), bounds, 400), -250);
    assert.ok(resist(1e6, bounds, 400) <= 500);
  });
});

describe("canvas momentum", () => {
  const run = (at: number, speed: number, bounds: Range, dt: number) => {
    let time = 0;
    while (speed !== 0) {
      [at, speed] = coast(at, speed, bounds, dt);
      time += dt;
      assert.ok(time < 5000, "stops");
    }
    return at;
  };

  it("takes the speed from the last moments of the drag", () => {
    const samples = [0, 20, 40, 60, 80].map((time) => ({ time: 1000 + time, x: time * 2, y: -time }));
    assert.deepEqual(velocity(samples, 1080), { x: 2, y: -1 });
    assert.deepEqual(velocity(samples, 1300), { x: 0, y: 0 }, "a finger that rested throws nothing");
    assert.deepEqual(velocity([], 0), { x: 0, y: 0 });
  });

  it("moves the same at any frame rate", () => {
    const at = (dt: number, bounds: Range) => {
      let state: [number, number] = [0, 2];
      for (let t = 0; t < 480; t += dt) state = coast(...state, bounds, dt);
      return state[0];
    };
    for (const bounds of [[-1e5, 1e5], [-1e5, 200]] satisfies Range[]) {
      close(at(8, bounds), at(16, bounds), 0.01);
      close(at(8, bounds), at(48, bounds), 0.01);
    }
  });

  it("goes past a bound, then settles exactly on it", () => {
    let state: [number, number] = [0, 3];
    let furthest = 0;
    for (let i = 0; i < 300; i++) {
      state = coast(...state, [-1000, 100], 8);
      furthest = Math.max(furthest, state[0]);
    }
    assert.ok(furthest > 110 && furthest < 250, String(furthest));
    assert.deepEqual(state, [100, 0]);
    assert.equal(run(-1500, 0.001, [-1000, 100], 16), -1000, "content left outside comes back");
  });
});

describe("canvas wheel", () => {
  const wheel = { deltaX: 0, deltaY: 0, deltaMode: 0 };
  it("tells a mouse wheel from a trackpad", () => {
    assert.equal(isStep({ ...wheel, deltaY: 120, wheelDeltaY: -120 }), true);
    assert.equal(isStep({ ...wheel, deltaY: 3, deltaMode: 1 }), true);
    assert.equal(isStep({ ...wheel, deltaY: 7, wheelDeltaY: -21 }), false);
  });
  it("zooms by a similar amount for a pinch and for a wheel step", () => {
    assert.ok(zoomFactor({ ...wheel, deltaY: -120 }, true) > 1.2);
    assert.ok(zoomFactor({ ...wheel, deltaY: -120 }, true) < 1.35);
    assert.ok(zoomFactor({ ...wheel, deltaY: 5 }, false) < 0.96);
    assert.equal(zoomFactor({ ...wheel, deltaY: -1e9 }, false), 2);
  });
  it("accepts only proper messages from mockups", () => {
    const message = { ...wheel, x: 1, y: 2 };
    assert.deepEqual(readWheel(message), { ...message, wheelDeltaX: 0, wheelDeltaY: 0 });
    for (const bad of [{ ...message, x: "1" }, { ...message, deltaY: NaN }, { ...message, y: Infinity }, { x: 1, y: 2 }]) assert.equal(readWheel(bad), null);
  });
});
