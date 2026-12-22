import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { jobsFor } from "../src/cli/shoot.ts";
import { checkCustomDevice, customDevice, type CustomDevice } from "../src/core/custom-device.ts";
import { BROWSERS, browserBars, displayOf, frameSize, freezeBrowser, pageArea } from "../src/core/display.ts";
import { addDevice, addPage, addRound, addVariation, init, loadRound, loadSnapshot, present, updateManifest } from "../src/core/ops.ts";
import { browserId, device as deviceSchema, setManifest, type Device, type Orientation } from "../src/core/schema.ts";
import { BUILTIN_DEVICES_DIR, builtinDevices, type MockupSet } from "../src/core/set.ts";
import { devicesParam, mockupUrl, parseDevicesParam } from "../src/core/urls.ts";

const ORIENTATIONS: Orientation[] = ["portrait", "landscape"];
const catalogue = await builtinDevices();
const get = (id: string) => catalogue.get(id)!;
const page = (id: string, o: Orientation, display: "browser" | "app" = "browser") => {
  const area = pageArea(get(id), o, display)!;
  return [area.page.width, area.page.height];
};

describe("device catalogue", async () => {
  for (const file of await readdir(BUILTIN_DEVICES_DIR)) {
    it(file, async () => {
      const d = deviceSchema.parse(JSON.parse(await readFile(join(BUILTIN_DEVICES_DIR, file), "utf8")));
      assert.equal(`${d.id}.json`, file);
      assert.ok(d.browser, "names its browser");
      assert.ok(d.notes, "says what is estimated");
      if (d.platform !== "generic") assert.ok(d.sources.length, "cites its sources");
      if (d.kind === "phone" || d.kind === "tablet") assert.ok(d.year && d.orientations.portrait && d.orientations.landscape);
      for (const o of ORIENTATIONS) {
        const spec = d.orientations[o];
        if (!spec) continue;
        const { width, height } = spec.viewport;
        if (d.kind === "phone" || d.kind === "tablet") assert.equal(width < height, o === "portrait");
        const area = pageArea(d, o, "browser")!;
        const bars = area.bars!;
        assert.equal(area.display, "browser");
        assert.equal(spec.statusBar.style, { ios: "ios", ipados: "ios", android: "android", macos: "none", windows: "none", generic: "none" }[d.platform]);
        // Bars and page fill the screen exactly, and the bars leave most of it.
        assert.equal(bars.status + bars.tabs + bars.toolbar + area.page.height + bars.bottom + bars.system, height);
        assert.equal(area.page.width, width);
        assert.ok(area.page.height > height * 0.6, `${o}: ${area.page.height} of ${height}`);
        // The cutout is inside the space the system keeps clear of pages.
        const { cutout } = spec;
        if (cutout.type !== "none") {
          const depth = cutout.type === "notch" ? cutout.depth : cutout.inset + (cutout.type === "island" ? cutout.height : cutout.diameter);
          assert.ok(depth <= spec.safeArea[cutout.edge], `${o}: cutout reaches ${depth}`);
        }
        for (const b of spec.buttons ?? []) assert.ok(b.offset >= 0 && b.offset + b.length <= (b.edge === "top" || b.edge === "bottom" ? width : height), `${o}: button on the edge`);
      }
    });
  }

  it("describes every browser, with its sources", () => {
    for (const id of browserId.options) assert.ok(BROWSERS[id].sources.length && BROWSERS[id].notes, id);
  });
});

describe("page area", () => {
  it("is what the browser leaves, as measured", () => {
    assert.deepEqual(page("iphone-17", "portrait"), [402, 714]);
    assert.deepEqual(page("iphone-17", "landscape"), [874, 338]);
    assert.deepEqual(page("ipad-10", "landscape"), [1180, 738]);
    assert.deepEqual(page("pixel-8", "portrait"), [412, 785]);
    assert.deepEqual(page("galaxy-tab-s9", "landscape"), [1280, 656]);
    assert.deepEqual(page("macbook-air-13", "landscape"), [1470, 836]);
    assert.deepEqual(page("laptop-1536", "landscape"), [1536, 729]);
    assert.deepEqual(page("desktop-1440", "landscape"), [1440, 813]);
  });

  it("is the whole screen, with every safe area, in app mode", () => {
    for (const d of catalogue.values()) {
      for (const o of ORIENTATIONS) {
        const spec = d.orientations[o];
        if (!spec) continue;
        const area = pageArea(d, o, "app")!;
        assert.deepEqual(area.page, { x: 0, y: 0, ...spec.viewport });
        assert.deepEqual(area.safeArea, spec.safeArea);
      }
    }
  });

  it("keeps only the insets that no bar covers", () => {
    assert.deepEqual(pageArea(get("iphone-17"), "portrait", "browser")!.safeArea, { top: 0, right: 0, bottom: 0, left: 0 });
    assert.deepEqual(pageArea(get("iphone-17"), "landscape", "browser")!.safeArea, { top: 0, right: 62, bottom: 20, left: 62 });
    assert.deepEqual(pageArea(get("ipad-10"), "portrait", "browser")!.safeArea, { top: 0, right: 0, bottom: 20, left: 0 });
  });

  it("falls back to app mode without a browser or without room for one", () => {
    const { browser: _browser, ...bare } = get("iphone-17");
    assert.equal(pageArea(bare, "portrait", "browser")!.display, "app");
    const spec = get("desktop-1440").orientations.landscape!;
    const tiny: Device = { ...get("desktop-1440"), orientations: { landscape: { ...spec, viewport: { width: 400, height: 80 } } } };
    assert.deepEqual(pageArea(tiny, "landscape", "browser")!.page.height, 80);
    assert.equal(pageArea(get("desktop-1440"), "portrait", "browser"), null);
  });

  it("sizes frames and links the same way", () => {
    const d = get("iphone-17");
    assert.deepEqual(frameSize(d, "portrait", false, "browser"), { width: 402, height: 714 });
    // The body doesn't change with the mode.
    assert.deepEqual(frameSize(d, "portrait", true, "browser"), frameSize(d, "portrait", true, "app"));
    const url = (display: "browser" | "app") => new URL(mockupUrl({ origin: "http://x.localhost:1", ref: { project: "p", set: "s" }, round: { page: "home", id: "r1" }, version: null, file: "a.html", query: "", device: d, orientation: "landscape", theme: "light", display }));
    assert.equal(url("browser").searchParams.get("safe"), "0,62,20,62");
    assert.equal(url("app").searchParams.get("safe"), "0,62,20,62");
    const upright = mockupUrl({ origin: "http://x.localhost:1", ref: { project: "p", set: "s" }, round: { page: "home", id: "r1" }, version: null, file: "a.html", query: "", device: d, orientation: "portrait", theme: "light", display: "browser" });
    assert.equal(new URL(upright).searchParams.get("safe"), "0,0,0,0");
  });

  it("keeps frozen numbers when a profile would say otherwise", () => {
    const frozen = freezeBrowser(get("iphone-17"));
    const spec = frozen.orientations.portrait!;
    assert.deepEqual(spec.browser, browserBars(get("iphone-17"), "portrait"));
    spec.browser = { ...spec.browser!, bottom: 50 };
    assert.equal(pageArea(frozen, "portrait", "browser")!.page.height, 762);
    deviceSchema.parse(frozen);
  });
});

describe("devices in links", () => {
  it("round-trips, and drops what isn't a device", () => {
    const slots = [{ device: "iphone-16", orientation: "portrait" as const }, { device: "ipad-10", orientation: "landscape" as const }];
    assert.equal(devicesParam(slots), "iphone-16:portrait,ipad-10:landscape");
    assert.deepEqual(parseDevicesParam(devicesParam(slots)), slots);
    const url = new URL("http://x/");
    url.searchParams.set("devices", devicesParam(slots));
    assert.deepEqual(parseDevicesParam(new URL(url.href).searchParams.get("devices")), slots);
    assert.deepEqual(parseDevicesParam("iphone-16:portrait,<b>,../x:portrait,ipad-10:sideways,iphone-16:portrait"), [slots[0]]);
    for (const none of [null, undefined, "", "nope"]) assert.equal(parseDevicesParam(none), null);
  });
});

describe("custom devices", () => {
  const input: CustomDevice = { name: "Reception kiosk", kind: "phone", width: 900, height: 600, dpr: 2, screenRadius: 10, browser: true };
  const free = () => false;

  it("builds a valid definition, upright for phones", () => {
    const d = deviceSchema.parse(customDevice(input));
    assert.equal(d.id, "reception-kiosk");
    assert.deepEqual(d.orientations.portrait!.viewport, { width: 600, height: 900 });
    assert.equal(pageArea(d, "portrait", "browser")!.page.height, 900 - 24 - 56 - 24);
    const desktop = deviceSchema.parse(customDevice({ ...input, kind: "desktop", browser: false }));
    assert.equal(desktop.orientations.portrait, undefined);
    assert.equal(pageArea(desktop, "landscape", "browser")!.display, "app");
  });

  it("names each wrong field", () => {
    assert.deepEqual(checkCustomDevice(input, free), {});
    assert.deepEqual(Object.keys(checkCustomDevice({ ...input, name: " ", width: 50, height: 700.5, dpr: NaN }, free)).sort(), ["dpr", "height", "name", "width"]);
    assert.ok(checkCustomDevice(input, (id) => id === "reception-kiosk").name);
    assert.ok(checkCustomDevice({ ...input, width: 300, screenRadius: 180 }, free).screenRadius);
  });
});

describe("display of sets and versions", () => {
  let root: string;
  let set: MockupSet;
  before(async () => {
    root = await mkdtemp(join(tmpdir(), "mockups-devices-"));
    set = await init(join(root, "set"), { name: "Test", devices: [{ device: "iphone-14", orientation: "portrait" }] });
    await addPage(set, "home", { title: "Home", phase: "language" });
    await addRound(set, "home", "r1", { title: "One", kind: "divergent" });
    await writeFile(join(root, "a.html"), "<h1>A</h1>");
    await addVariation(set, "home", "r1", { id: "a", label: "A", file: join(root, "a.html"), lead: "First." });
  });
  after(() => rm(root, { recursive: true, force: true }));

  it("shows a browser unless the set says otherwise", async () => {
    assert.equal((await set.loadManifest()).value.display, undefined);
    assert.equal((await loadRound(set, "home", "r1")).resolved.display, "browser");
    assert.equal(displayOf({}, null), "browser");
    assert.equal(displayOf({ display: "app" }, null), "app");
    assert.equal(displayOf({ display: "app" }, "browser"), "browser");
    assert.ok(!setManifest.safeParse({ schema: 1, name: "x", devices: [{ device: "a", orientation: "portrait" }], pages: [], display: "tv" }).success);
  });

  it("freezes the mode and the bars", async () => {
    await present(set, "home", "r1");
    await updateManifest(set, { display: "app" });
    const snapshot = await loadSnapshot(set, "home", "r1", 1);
    assert.equal(snapshot.display, "browser");
    assert.equal(snapshot.deviceDefinitions["iphone-14"]!.orientations.portrait!.browser!.bottom, 98);
    assert.equal((await loadRound(set, "home", "r1")).resolved.display, "app");
  });

  it("fills in what older versions lack, without writing to them", async () => {
    const path = join(set.snapshotDir("home", "r1", 1), "resolved.json");
    const old = JSON.parse(await readFile(path, "utf8"));
    delete old.display;
    const { browser: _browser, year: _year, ...iphone } = old.deviceDefinitions["iphone-14"];
    delete iphone.orientations.portrait.browser;
    delete iphone.orientations.landscape.browser;
    old.deviceDefinitions = { "iphone-14": iphone, "own-kiosk": { ...iphone, id: "own-kiosk" }, "no-bars": { ...iphone, id: "no-bars", browser: null } };
    const text = JSON.stringify(old);
    await writeFile(path, text);
    const snapshot = await loadSnapshot(set, "home", "r1", 1);
    assert.equal(snapshot.display, "app", "follows the set");
    assert.equal(pageArea(snapshot.deviceDefinitions["iphone-14"]!, "portrait", "browser")!.page.height, 699);
    assert.equal(pageArea(snapshot.deviceDefinitions["own-kiosk"]!, "portrait", "browser")!.display, "app");
    assert.equal(pageArea(snapshot.deviceDefinitions["no-bars"]!, "portrait", "browser")!.display, "app");
    assert.equal(await readFile(path, "utf8"), text);
  });

  it("shoots at the viewer's viewport", async () => {
    const { resolved } = await loadRound(set, "home", "r1");
    const [app] = jobsFor("http://x.localhost:1", { project: "p", set: "s" }, resolved, null, {});
    const [browser] = jobsFor("http://x.localhost:1", { project: "p", set: "s" }, resolved, null, { display: "browser" });
    assert.deepEqual([app!.display, app!.height, browser!.display, browser!.height], ["app", 844, "browser", 699]);
  });

  it("keeps the browser of a built-in device a set overrides, and takes custom ones without sources", async () => {
    const { browser: _browser, ...own } = get("iphone-14");
    await mkdir(join(set.dir, "devices"), { recursive: true });
    await writeFile(join(set.dir, "devices", "iphone-14.json"), JSON.stringify(own));
    assert.equal((await set.loadDevices()).get("iphone-14")!.browser, "safari-iphone");
    const kiosk = customDevice({ name: "Kiosk", kind: "desktop", width: 1080, height: 1920, dpr: 1, screenRadius: 0, browser: false });
    await addDevice(set, kiosk);
    assert.ok((await set.loadDevices()).has("kiosk"));
    await assert.rejects(addDevice(set, { ...kiosk, custom: undefined }), /sources/);
  });
});
