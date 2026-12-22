import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { listen, type Browser, type Stream } from "../web/lib/live.ts";
import { emphasize, plain, search, wordsOf, type Searchable } from "../web/lib/search.ts";
import { cookieOf, readSettings } from "../web/lib/settings-shared.ts";
import { moveBetween } from "../web/lib/travel.ts";

test("a navigation knows its direction, and the same place never animates", () => {
  assert.equal(moveBetween("/", "/shop"), "deeper");
  assert.equal(moveBetween("/", "/-/archive"), "deeper");
  assert.equal(moveBetween("/shop/web-app/home/r1", "/shop/web-app"), "back");
  assert.equal(moveBetween("/shop/web-app/home/r1", "/shop/web-app/-/spec"), "across");
  assert.equal(moveBetween("/shop/web-app/home/r1/b", "/shop/web-app/home/r1?version=2"), null);
});

test("search ignores accents and order, and puts the best kind first", () => {
  const item = (kind: Searchable["kind"], name: string, rest: string) => ({ kind, name: plain(name), rest: plain(rest) });
  const all = [item("round", "Ronda 1", "Coração da cidade"), item("page", "Início", "Coração da cidade"), item("set", "Coração da cidade", "Shop")];
  assert.deepEqual(search(all, wordsOf("CORACAO"), 5).map((g) => g.kind), ["set", "page", "round"]);
  assert.deepEqual(search(all, wordsOf("cidade inicio"), 5).map((g) => g.kind), ["page"]);
  const [pages] = search([item("page", "A1", ""), item("page", "A2", "")], ["a"], 1);
  assert.deepEqual([pages?.items.length, pages?.total], [1, 2]);
});

test("matches are marked in the original text", () => {
  assert.deepEqual(emphasize("Coração da cidade", wordsOf("coracao")), [
    { text: "Coração", match: true },
    { text: " da cidade", match: false },
  ]);
});

test("a setting is read from the page's own cookies", () => {
  const value = encodeURIComponent(JSON.stringify({ ui: "light", sheetOpen: false }));
  assert.equal(readSettings(cookieOf(`a=1; mockups-settings=${value}; b=2`)).ui, "light");
  assert.equal(cookieOf("a=1; not-mockups-settings=x"), undefined);
  assert.equal(cookieOf("mockups-settings=%E0%A4%A"), undefined);
});

describe("one stream of events for all tabs", () => {
  /** Tabs of one browser: a lock that goes to the next when its holder leaves, and a channel that reaches the others. */
  function browser() {
    const streams: Stream[] = [];
    const channels = new Set<{ onmessage: ((e: MessageEvent<string>) => void) | null }>();
    const turns: (() => void)[] = [];
    let held = false;
    const next = () => {
      held = false;
      turns.shift()?.();
    };
    const tab = (): Browser => ({
      open: () => {
        const stream: Stream = { onmessage: null, close: () => void streams.splice(streams.indexOf(stream), 1) };
        streams.push(stream);
        return stream;
      },
      locks: {
        request: (_name: string, { signal }: LockOptions, run: LockGrantedCallback<unknown>) =>
          new Promise((resolve, reject) => {
            const start = () => {
              held = true;
              void Promise.resolve(run(null)).then(resolve).then(next);
            };
            signal?.addEventListener("abort", () => {
              const at = turns.indexOf(start);
              if (at >= 0) turns.splice(at, 1);
              reject(new Error("aborted"));
            });
            if (held) turns.push(start);
            else start();
          }),
      } as Browser["locks"],
      channel: () => {
        const mine = {
          onmessage: null as ((e: MessageEvent<string>) => void) | null,
          postMessage: (data: string) => channels.forEach((c) => c !== mine && c.onmessage?.({ data } as MessageEvent<string>)),
          close: () => void channels.delete(mine),
        };
        channels.add(mine);
        return mine;
      },
    });
    return { tab, streams };
  }

  it("reaches every tab once, also after the tab that held it closes", async () => {
    const { tab, streams } = browser();
    const heard: string[][] = [[], [], []];
    const stop = heard.map((h) => listen((data) => h.push(data), tab()));
    assert.equal(streams.length, 1);
    streams[0]!.onmessage!({ data: "one" });
    assert.deepEqual(heard, [["one"], ["one"], ["one"]]);

    stop[1]!(); // Not the holder, and never its turn.
    stop[0]!();
    await new Promise((r) => setTimeout(r));
    assert.equal(streams.length, 1, "the next tab opened its own");
    streams[0]!.onmessage!({ data: "two" });
    assert.deepEqual(heard, [["one"], ["one"], ["one", "two"]]);
    stop[2]!();
    assert.equal(streams.length, 0);
  });

  it("opens its own where the browser has no locks", () => {
    const { tab, streams } = browser();
    const stop = [1, 2].map(() => listen(() => {}, { ...tab(), locks: undefined }));
    assert.equal(streams.length, 2);
    for (const s of stop) s();
    assert.equal(streams.length, 0);
  });
});
