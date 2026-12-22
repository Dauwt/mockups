// Removes the previous server build, so renamed files don't linger.
import { rm } from "node:fs/promises";
await rm(new URL("../dist", import.meta.url), { recursive: true, force: true });
