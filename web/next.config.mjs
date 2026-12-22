import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** @type {import("next").NextConfig} */
export default {
  // Dependencies and shared types live one folder up.
  turbopack: { root: dirname(dirname(fileURLToPath(import.meta.url))) },
  poweredByHeader: false,
  compress: false, // Everything is served from this computer.
  devIndicators: false,
  // In development, pages would otherwise not start until the live-reload socket delivers React's debug data, and stay
  // dead in a browser where something blocks that socket.
  experimental: { reactDebugChannel: false },
};
