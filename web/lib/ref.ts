import type { SetRef } from "@core/library.ts";

export const refKey = (r: SetRef) => `${r.project}/${r.set}`;
