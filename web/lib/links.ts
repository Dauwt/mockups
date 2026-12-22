import type { SetRef } from "@core/library.ts";
import { paths } from "@core/urls.ts";
import type { PageOk } from "@core/views.ts";

/** A page opens at its latest round. */
export const pageHref = (ref: SetRef, p: PageOk) => paths.target(ref, p.id, p.rounds.at(-1)?.id);
