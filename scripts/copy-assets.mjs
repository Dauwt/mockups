// Copies non-TypeScript server assets into dist/.
import { chmod, cp } from "node:fs/promises";
for (const script of ["runtime.js", "frame.js"]) await cp(`src/server/${script}`, `dist/server/${script}`);
await chmod("dist/cli/index.js", 0o755);
