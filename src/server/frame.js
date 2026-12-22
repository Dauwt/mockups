/*
 * Added by the app to every mockup it frames (CONTRACT.md §6), so mockups need nothing for it. While the mockup has the
 * pointer and keyboard, the viewer needs a few things from them: Escape leaves the mockup, C starts commenting, and a
 * wheel with Ctrl or Cmd (also a trackpad pinch) zooms the canvas. A page that handles one itself keeps it. For comments
 * it also tells the viewer which element is at a point and where the commented ones are. It only answers; what the user
 * writes never comes here.
 */
(function () {
  "use strict";
  if (window.parent === window) return;
  var viewer = null;

  function post(message) {
    message.frame = viewer.frame;
    window.parent.postMessage(message, viewer.origin);
  }

  function isTyping(event) {
    var el = event.composedPath ? event.composedPath()[0] : event.target;
    return Boolean(el && (el.isContentEditable || /^(?:input|textarea|select)$/.test(el.localName || "")));
  }

  function forwardInput() {
    window.addEventListener("keydown", function (event) {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") post({ type: "mk:escape" });
      else if ((event.key === "c" || event.key === "C") && !(event.ctrlKey || event.metaKey || event.altKey) && !isTyping(event)) post({ type: "mk:comment" });
    });
    window.addEventListener(
      "wheel",
      function (event) {
        if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented) return;
        event.preventDefault();
        post({
          type: "mk:wheel",
          x: event.clientX,
          y: event.clientY,
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          deltaMode: event.deltaMode,
          wheelDeltaX: event.wheelDeltaX || 0,
          wheelDeltaY: event.wheelDeltaY || 0,
        });
      },
      { passive: false }
    );
  }

  // The tree, through shadow DOM ----------------------------------------------------

  /** The element around this one as it is drawn: a slot, or the host of a shadow root. */
  function parentOf(el) {
    return el.assignedSlot || el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
  }
  function holds(outer, el) {
    for (; el; el = parentOf(el)) if (el === outer) return true;
    return false;
  }
  function elementAt(x, y) {
    var el = document.elementFromPoint(x, y);
    for (var i = 0; el && el.shadowRoot && i < 20; i++) {
      var inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }
  function boxOf(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }
  function isShown(el) {
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: false })) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }

  // What an element is ----------------------------------------------------------------

  function clean(text, most) {
    text = String(text || "").slice(0, 20000).replace(/\s+/g, " ").trim();
    return text.length > most ? text.slice(0, most - 1).trim() + "…" : text;
  }
  function textOf(el, most) {
    if (/^(?:html|body|script|style|input|textarea)$/.test(el.localName)) return "";
    if (el.localName === "select") return clean(el.selectedOptions[0] && el.selectedOptions[0].textContent, most);
    // Not innerText alone: SVG has none.
    return clean(typeof el.innerText === "string" ? el.innerText : el.textContent, most);
  }
  function labelOf(el) {
    var ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    var root = el.getRootNode();
    var said = ids.map(function (id) { var by = root.getElementById && root.getElementById(id); return by ? by.textContent : ""; }).join(" ");
    var title = el.localName === "svg" && el.querySelector("title");
    return clean(said.trim() || el.getAttribute("aria-label") || el.getAttribute("alt") || (title && title.textContent) || (el.labels && el.labels[0] && el.labels[0].textContent) || el.getAttribute("placeholder") || el.getAttribute("title"), 120);
  }
  function names(el, most) {
    return { tag: el.localName, role: el.getAttribute("role") || undefined, label: labelOf(el) || undefined, text: textOf(el, most) || undefined };
  }
  /** The nearest heading before the element, or before something around it. */
  function headingOf(el) {
    var HEADING = "h1,h2,h3,h4,h5,h6,[role=heading]";
    for (var at = el, up = 0; at && up < 30; at = parentOf(at), up++) {
      for (var before = at.previousElementSibling, i = 0; before && i < 50; before = before.previousElementSibling, i++) {
        var inside = before.matches(HEADING) ? [before] : before.querySelectorAll(HEADING);
        for (var n = inside.length - 1; n >= 0; n--) if (isShown(inside[n])) return textOf(inside[n], 120);
      }
    }
    return "";
  }

  // Selectors -------------------------------------------------------------------------

  /** Looks made by a person, so it's likely to be there again. */
  function isStable(name) {
    return name.length > 0 && name.length <= 60 && !/\d{4}|^[\d:_-]|:/.test(name) && !name.split(/[-_]+/).some(function (word) {
      return word.length >= 5 && /\d[a-z]*\d|\d[A-Za-z]/.test(word) && /[a-z]/i.test(word) || /[a-z][A-Z].*\d|\d.*[a-z][A-Z]/.test(word) || /^[bcdfghjklmnpqrstvwxz]{6,}$/i.test(word);
    });
  }
  var GENERATED = /^(?:css|sc|jsx|jss|emotion|svelte|astro)-/;
  /** Classes that say how something is now, not what it is. Very short ones usually do too ("on", "n" for now). */
  var MOMENT = /^(?:(?:is|has|js)-.*|on|off|open|opened|closed|active|inactive|selected|current|hover|focus|focused|show|shown|visible|hidden|hide|checked|disabled|dis|sel|expanded|collapsed|loading|pressed|dragging)$/;
  var MOMENT_DATA = /^data-(?:theme|device|orientation|state|active|open|selected|focus.*|hover.*|visible|status|index|mockups.*|on|expanded|pressed)$/;

  function attribute(name, value) {
    return "[" + name + (value ? '="' + value.replace(/["\\]/g, "\\$&") + '"' : "") + "]";
  }
  /** Ways to name an element by itself, the best first. */
  function ownNames(el) {
    var tag = CSS.escape(el.localName);
    var out = [];
    if (el.id && isStable(el.id)) out.push("#" + CSS.escape(el.id));
    var data = [];
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (a.name.indexOf("data-") !== 0 || MOMENT_DATA.test(a.name) || a.value.length > 60 || /[\n\r]/.test(a.value) || (a.value && !isStable(a.value) && !/^\d{1,3}$/.test(a.value))) continue;
      data[/^data-(?:testid|test|test-id|cy|qa)$/.test(a.name) ? "unshift" : "push"](attribute(a.name, a.value));
    }
    out = out.concat(data);
    ["name", "aria-label", "for", "href", "alt", "title", "placeholder", "role"].forEach(function (name) {
      var value = el.getAttribute(name);
      if (value && value.length <= 80 && !/[\n\r]/.test(value) && value !== "#") out.push(tag + attribute(name, value));
    });
    var classes = [].slice.call(el.classList).filter(function (c) { return c.length > 2 && isStable(c) && !GENERATED.test(c) && !MOMENT.test(c); }).slice(0, 5);
    classes.forEach(function (c) { out.push(tag + "." + CSS.escape(c)); });
    if (classes.length > 1) out.push(tag + classes.map(function (c) { return "." + CSS.escape(c); }).join(""));
    return out;
  }
  function only(root, selector) {
    try {
      var found = root.querySelectorAll(selector);
      return found.length === 1 ? found[0] : null;
    } catch (e) {
      return null;
    }
  }
  function step(el) {
    var tag = CSS.escape(el.localName);
    var nth = 1;
    var several = false;
    for (var s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.localName === el.localName) nth++;
    for (s = el.nextElementSibling; s && !several; s = s.nextElementSibling) several = s.localName === el.localName;
    return tag + (nth > 1 || several ? ":nth-of-type(" + nth + ")" : "");
  }
  /** A selector that finds only this element under its root, or null. Every candidate is tried. */
  function selectorOf(el) {
    var root = el.getRootNode();
    var is = function (selector) { return selector.length <= 1000 && only(root, selector) === el; };
    if (el === document.documentElement || el === document.body) return el.localName;
    var own = ownNames(el);
    var found = own.filter(is)[0];
    if (found) return found;
    var path = step(el);
    for (var a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      var anchor = a === document.body ? "body" : ownNames(a).filter(function (s) { return only(root, s) === a; })[0];
      if (anchor) {
        found = own.concat(CSS.escape(el.localName)).map(function (s) { return anchor + " " + s; }).filter(is)[0];
        if (found && anchor !== "body") return found;
        if (is(anchor + " > " + path)) return anchor + " > " + path;
        if (found) return found;
      }
      path = step(a) + " > " + path;
    }
    return is(path) ? path : null;
  }

  // Answering what is somewhere ---------------------------------------------------------

  /** Small drawings are one thing, or the button they are in; in a large one, such as a chart, each shape is. */
  function whole(el) {
    for (var svg = el; svg && svg.ownerSVGElement; ) svg = svg.ownerSVGElement;
    if (svg.localName !== "svg") return el;
    var r = svg.getBoundingClientRect();
    return r.width <= 64 && r.height <= 64 ? controlOf(svg) : el;
  }
  /** An icon that is all a button shows stands for the button. */
  function controlOf(icon) {
    for (var el = icon, up = 0; el && up < 4; el = parentOf(el), up++) {
      if (el.matches("button, a, summary, [role=button], [role=link], [role=tab], [role=menuitem]")) return textOf(el, 10) ? icon : el;
    }
    return icon;
  }
  function holderOf(area) {
    var el = elementAt(area.x + area.width / 2, area.y + area.height / 2);
    for (; el; el = parentOf(el)) {
      var r = el.getBoundingClientRect();
      if (r.width && r.left <= area.x + 1 && r.top <= area.y + 1 && r.right >= area.x + area.width - 1 && r.bottom >= area.y + area.height - 1) return el;
    }
    return document.body;
  }
  /** The text of what is entirely in the area, from a grid of points. */
  function textIn(area, holder) {
    var seen = [];
    for (var i = 0; i < 8; i++) {
      for (var j = 0; j < 6; j++) {
        var best = null;
        for (var el = elementAt(area.x + (area.width * (j + 0.5)) / 6, area.y + (area.height * (i + 0.5)) / 8); el && el !== holder; el = parentOf(el)) {
          var r = el.getBoundingClientRect();
          if (r.left < area.x - 1 || r.top < area.y - 1 || r.right > area.x + area.width + 1 || r.bottom > area.y + area.height + 1) break;
          best = el;
        }
        if (best && !seen.some(function (s) { return holds(s, best); })) seen = seen.filter(function (s) { return !holds(best, s); }).concat(best);
      }
    }
    return clean(seen.map(function (s) { return textOf(s, 200); }).filter(Boolean).join(" · "), 200);
  }

  function here() {
    return { query: location.search, hash: location.hash, path: location.pathname };
  }
  function inspect(ask) {
    var answer = { type: "mk:element", id: ask.id, element: null };
    var area = ask.width > 0 && ask.height > 0 ? ask : null;
    var el = area ? holderOf(area) : elementAt(ask.x, ask.y);
    if (!el) return answer;
    if (!area) el = whole(el);
    if (el === document.documentElement && document.body) el = document.body;
    if (ask.full) {
      var selector = selectorOf(el);
      var hosts = [];
      for (var root = el.getRootNode(); selector && root.host; root = root.host.getRootNode()) {
        var host = selectorOf(root.host);
        if (host) hosts.unshift(host);
        else selector = null;
      }
      if (!selector) return answer;
      answer.element = names(el, 200);
      answer.element.selector = selector;
      answer.element.hosts = hosts;
      answer.element.html = clean(el.cloneNode(false).outerHTML.replace(/<\/[^<]*$/, ""), 400);
      answer.element.heading = headingOf((area && elementAt(area.x + area.width / 2, area.y)) || el);
      if (area) answer.element.inside = textIn(area, el);
      answer.scroll = { x: window.scrollX, y: window.scrollY };
      Object.assign(answer, here());
    } else answer.element = names(el, 60);
    answer.box = boxOf(el);
    return answer;
  }

  // Following commented elements ----------------------------------------------------------

  var tracked = null;
  var last = "";
  var until = 0;
  var frame = 0;
  var stopWatching = null;

  function key(text) {
    return String(text || "").replace(/…$/, "").replace(/\s+/g, "").toLowerCase();
  }
  /** The same thing by its words. `item` may have its text cut. */
  function saysTheSame(el, item) {
    if (item.label && key(labelOf(el)) === key(item.label)) return true;
    if (!item.text) return !item.label && !textOf(el, 10);
    var wanted = key(item.text);
    var cut = /…$/.test(item.text);
    return [key(textOf(el, 400)), key(el.textContent)].some(function (t) { return cut ? t.indexOf(wanted) === 0 : t === wanted; });
  }
  function find(item) {
    var root = document;
    for (var i = 0; i < item.hosts.length; i++) {
      var host = only(root, item.hosts[i]);
      if (!host || !host.shadowRoot) return null;
      root = host.shadowRoot;
    }
    var el = only(root, item.selector);
    if (el && el.localName !== item.tag) el = null;
    // A path finds something in any page of the same shape, so it must also say the same.
    if (el && /:nth-/.test(item.selector) && !saysTheSame(el, item)) el = null;
    if (el && isShown(el)) return el;
    if (!item.text && !item.label) return null;
    var all = root.querySelectorAll(CSS.escape(item.tag));
    var match = null;
    for (i = 0; i < all.length && i < 2000; i++) {
      if (!isShown(all[i]) || !saysTheSame(all[i], item)) continue;
      if (match) return null;
      match = all[i];
    }
    return match;
  }

  /** What the containers around an element leave visible of the viewport. */
  function clipOf(el) {
    var clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    var position = getComputedStyle(el).position;
    for (var a = parentOf(el); a && a !== document.body && a !== document.documentElement && position !== "fixed"; a = parentOf(a)) {
      var style = getComputedStyle(a);
      if (position === "absolute" && style.position === "static" && style.transform === "none") continue;
      position = style.position;
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      var r = a.getBoundingClientRect();
      if (style.overflowX !== "visible") { clip.left = Math.max(clip.left, r.left); clip.right = Math.min(clip.right, r.right); }
      if (style.overflowY !== "visible") { clip.top = Math.max(clip.top, r.top); clip.bottom = Math.min(clip.bottom, r.bottom); }
    }
    return { x: clip.left, y: clip.top, width: Math.max(0, clip.right - clip.left), height: Math.max(0, clip.bottom - clip.top) };
  }
  /** Something that floats is over the point: a dialog and its backdrop, a menu, a bar that stays while the page scrolls. */
  function isCovered(el, x, y) {
    var top = elementAt(x, y);
    if (!top || holds(el, top) || holds(top, el)) return false;
    for (var a = top; a; a = parentOf(a)) {
      if (holds(a, el)) return false;
      if (/^(?:fixed|sticky)$/.test(getComputedStyle(a).position) || (a.localName === "dialog" && a.open)) return true;
    }
    return false;
  }
  function isInside(clip, x, y) {
    return x >= clip.x && x <= clip.x + clip.width && y >= clip.y && y <= clip.y + clip.height;
  }

  function placeOf(item, now) {
    if (!item.el || !item.el.isConnected || !isShown(item.el)) {
      item.el = null;
      // Looking for something that isn't there costs the most, so not at every frame.
      if (now < item.next) return null;
      item.next = now + 250;
      item.el = find(item);
      if (!item.el) return null;
    }
    var box = boxOf(item.el);
    var clip = clipOf(item.el);
    var x = box.x + box.width * item.at.x;
    var y = box.y + box.height * item.at.y;
    if (item.reveal) {
      item.reveal = false;
      if (!isInside(clip, x, y)) {
        item.el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        return placeOf(item, now);
      }
    }
    return { box: box, clip: clip, covered: isInside(clip, x, y) && isCovered(item.el, x, y) };
  }
  function measure() {
    if (!tracked) return;
    var now = performance.now();
    var message = Object.assign({ type: "mk:places", id: tracked.id, places: tracked.items.map(function (item) { return placeOf(item, now); }) }, here());
    var text = JSON.stringify(message);
    if (text === last) return;
    last = text;
    until = Math.max(until, now + 200); // It moved, so it may still be moving.
    post(message);
  }
  function tick() {
    frame = 0;
    measure();
    if (performance.now() < until) request();
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function wake() {
    until = Math.max(until, performance.now() + 100);
    request();
  }

  function watch() {
    var off = new AbortController();
    var options = { capture: true, passive: true, signal: off.signal };
    ["scroll", "resize", "load", "transitionrun", "transitionend", "animationstart", "animationend", "toggle", "input", "popstate"].forEach(function (type) {
      window.addEventListener(type, wake, options);
    });
    var changes = new MutationObserver(wake);
    changes.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    // Scripts can move things without any of these, and events of shadow DOM stay inside it.
    var timer = setInterval(measure, 400);
    return function () {
      off.abort();
      changes.disconnect();
      clearInterval(timer);
    };
  }
  function track(ask) {
    tracked = ask.items.length ? { id: ask.id, items: ask.items.map(function (item) { return Object.assign({ el: null, next: 0, reveal: false }, item); }) } : null;
    last = "";
    if (tracked && !stopWatching) stopWatching = watch();
    if (!tracked && stopWatching) {
      stopWatching();
      stopWatching = null;
    }
    measure();
  }

  // Nothing is sent before the viewer says hello, and then only to it.
  window.addEventListener("message", function (event) {
    var data = event.data;
    if (event.source !== window.parent || !data) return;
    if (data.type === "mk:hello" && typeof data.frame === "string") {
      var first = !viewer;
      viewer = { origin: event.origin, frame: data.frame };
      if (first) forwardInput();
      return;
    }
    if (!viewer || event.origin !== viewer.origin || data.frame !== viewer.frame) return;
    if (data.type === "mk:inspect") post(inspect(data));
    else if (data.type === "mk:track" && Array.isArray(data.items)) track(data);
    else if (data.type === "mk:reveal" && tracked && data.id === tracked.id && tracked.items[data.index]) {
      tracked.items[data.index].reveal = true;
      measure();
    }
  });
})();
