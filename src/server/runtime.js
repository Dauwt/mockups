/* mockups runtime (CONTRACT.md §6). Load in <head>: <script src="/_mockups/runtime.js"></script> */
(function () {
  "use strict";
  var RESERVED = ["theme", "device", "orientation", "safe", "mk"];
  var isReserved = function (name) {
    return RESERVED.indexOf(name) !== -1 || name.indexOf("mk-") === 0;
  };
  var params = new URLSearchParams(location.search);
  var theme = params.get("theme") === "dark" ? "dark" : "light";
  var device = params.get("device") || null;
  var orientation = params.get("orientation") || null;
  var frame = params.get("mk") || null;
  var root = document.documentElement;

  root.setAttribute("data-theme", theme);
  if (device) root.setAttribute("data-device", device);
  if (orientation) root.setAttribute("data-orientation", orientation);

  var sides = ["top", "right", "bottom", "left"];
  var safe = (params.get("safe") || "").split(",").map(Number);
  sides.forEach(function (side, i) {
    var value = safe.length === 4 && safe.every(function (n) { return isFinite(n); })
      ? safe[i] + "px"
      : "env(safe-area-inset-" + side + ", 0px)";
    root.style.setProperty("--safe-" + side, value);
  });

  /** Keeps the reserved parameters on a same-document URL. */
  function keepReserved(url) {
    var u = new URL(url, location.href);
    if (u.origin !== location.origin || u.pathname !== location.pathname) return u;
    var current = new URLSearchParams(location.search);
    current.forEach(function (value, key) {
      if (isReserved(key)) u.searchParams.set(key, value);
    });
    return u;
  }

  function stateQuery() {
    var out = new URLSearchParams();
    new URLSearchParams(location.search).forEach(function (value, key) {
      if (!isReserved(key)) out.append(key, value);
    });
    return out.toString();
  }

  var parentOrigin = null;
  function post(message) {
    if (!parentOrigin || !frame || window.parent === window) return;
    message.frame = frame;
    window.parent.postMessage(message, parentOrigin);
  }
  function reportNavigation() {
    post({ type: "mk:navigate", query: stateQuery(), hash: location.hash });
  }

  // The viewer sends {type:"mk:hello", frame} after load; only then do we report.
  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (data && data.type === "mk:hello" && data.frame === frame) {
      parentOrigin = event.origin;
      reportNavigation();
      if (readyCalled) post({ type: "mk:ready" });
    }
  });

  ["pushState", "replaceState"].forEach(function (name) {
    var original = history[name];
    history[name] = function (state, title, url) {
      var result = original.call(history, state, title, url == null ? url : keepReserved(url).href);
      reportNavigation();
      return result;
    };
  });
  window.addEventListener("popstate", reportNavigation);
  window.addEventListener("hashchange", reportNavigation);

  document.addEventListener(
    "click",
    function (event) {
      var a = event.target && event.target.closest ? event.target.closest("a[href]") : null;
      if (!a || event.defaultPrevented || a.target === "_blank" || a.hasAttribute("download")) return;
      var href = a.getAttribute("href");
      if (!href || href.charAt(0) === "#" || /^(mailto|tel|javascript):/i.test(href)) return;
      var url = new URL(href, location.href);
      var inside = url.origin === location.origin && /^\/s\/[^/]+\/[^/]+\/[mv]\//.test(url.pathname);
      if (!inside) {
        event.preventDefault();
        window.open(url.href, "_blank", "noopener");
        return;
      }
      if (url.pathname === location.pathname) {
        event.preventDefault();
        location.assign(keepReserved(url).href);
        return;
      }
      // Another mockup file: carry the viewer's parameters along.
      var current = new URLSearchParams(location.search);
      current.forEach(function (value, key) {
        if (isReserved(key) && !url.searchParams.has(key)) url.searchParams.set(key, value);
      });
      event.preventDefault();
      location.assign(url.href);
    },
    true
  );

  var readyCalled = false;
  window.mockups = {
    theme: theme,
    device: device,
    orientation: orientation,
    params: params,
    setTheme: function (next) {
      theme = next === "dark" ? "dark" : "light";
      window.mockups.theme = theme;
      root.setAttribute("data-theme", theme);
      post({ type: "mk:theme", theme: theme });
    },
    ready: function () {
      readyCalled = true;
      post({ type: "mk:ready" });
    },
  };
})();
