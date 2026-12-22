"use client";
/** The top bar of a round: its page, which round and version is shown, and what to do with them. */
import { useRouter } from "next/navigation";
import type { SetRef } from "@core/library.ts";
import { paths } from "@core/urls.ts";
import type { PageOk, VersionView } from "@core/views.ts";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import { withQuery } from "@/lib/use-query.ts";
import { Ago } from "../ago.tsx";
import { Button, ButtonLink, IconButton } from "../ui/button.tsx";
import { MenuItem, MenuLabel, MenuLine } from "../ui/menu.tsx";
import { LiveDot } from "../ui/status.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { Picker } from "./picker.tsx";
import { TopBar, WideOnly } from "./top-bar.tsx";
import { ViewOptions } from "./view-options.tsx";

interface Props {
  refs: SetRef;
  setName: string;
  page: PageOk;
  roundId: string;
  /** `null` for the live files. */
  version: number | null;
  /** This version waits for the user's feedback. */
  awaiting: boolean;
  /** The variation on screen. Without one there is nothing to compare or adjust. */
  variation?: string;
}

const versionName = (v: number | null) => (v === null ? "Draft" : `v${v}`);
const versionState = (v: VersionView) => (v.state === "answered" ? "answered" : "no feedback yet");

export function RoundBar({ refs, setName, page, roundId, version, awaiting, variation }: Props) {
  const router = useRouter();
  const sheetOpen = useSetting("sheetOpen");
  const set = useUpdateSettings();
  const round = page.rounds.find((r) => r.id === roundId)!;
  const versions = round.versions.toReversed();
  const shown = versions.find((v) => v.version === version);
  const showVersion = (v: number | null) => router.replace(withQuery({ version: String(v ?? "draft") }), { scroll: false });
  return (
    <TopBar
      refs={refs}
      setName={setName}
      title={page.title}
      actions={
        variation && (
          <>
            <Tooltip label="Compare side by side">
              <ButtonLink variant="ghost" icon="compare" href={compareHref(refs, page, roundId, version, variation)}>
                <WideOnly>Compare</WideOnly>
              </ButtonLink>
            </Tooltip>
            <ViewOptions switcher />
            {sheetOpen ? (
              <IconButton icon="panelRight" label="Hide the review" shortcut="]" aria-pressed onClick={() => set({ sheetOpen: false })} />
            ) : (
              <Tooltip label="Show the review" shortcut="]">
                <Button icon="panelRight" onClick={() => set({ sheetOpen: true })}>
                  Review
                  {awaiting && <LiveDot label="Waiting for your feedback" />}
                </Button>
              </Tooltip>
            )}
          </>
        )
      }
    >
      <Picker label="Round" value={round.title}>
        <MenuLabel>Rounds</MenuLabel>
        {page.rounds.toReversed().map((r) => (
          <MenuItem key={r.id} checked={r.id === roundId} href={paths.target(refs, page.id, r.id)} hint={r.versions.length ? versionName(r.versions.at(-1)!.version) : "Draft"}>
            {r.title}
          </MenuItem>
        ))}
      </Picker>
      <Picker short label="Version" value={versionName(version)} detail={shown && (awaiting ? <LiveDot label="Waiting for your feedback" /> : <WideOnly>{versionState(shown)}</WideOnly>)}>
        {versions.map((v) => (
          <MenuItem key={v.version} checked={v.version === version} hint={<Ago at={v.answeredAt ?? v.presentedAt} />} onSelect={() => showVersion(v.version)}>
            {versionName(v.version)}, {awaiting && v.version === version ? "waiting for you" : versionState(v)}
          </MenuItem>
        ))}
        {versions.length > 0 && <MenuLine />}
        <MenuItem checked={version === null} hint="Live files" onSelect={() => showVersion(null)}>
          Draft
        </MenuItem>
      </Picker>
    </TopBar>
  );
}

/** Compares with the version before; without one, with another variation, and then with the round before. */
function compareHref(refs: SetRef, page: PageOk, roundId: string, version: number | null, variation: string): string {
  const index = page.rounds.findIndex((r) => r.id === roundId);
  const round = page.rounds[index]!;
  const at = (r: string, id: string | undefined, v: number | null) => `${page.id}/${r}${id ? `/${id}` : ""}@${v ?? "draft"}`;
  const otherVersion = round.versions.findLast((v) => (version === null ? true : v.version < version)) ?? round.versions.find((v) => v.version !== version);
  const otherVariation = round.variations.find((v) => v.id !== variation);
  const before = page.rounds[index - 1];
  const other = otherVersion
    ? at(roundId, variation, otherVersion.version)
    : otherVariation
      ? at(roundId, otherVariation.id, version)
      : before
        ? at(before.id, undefined, before.versions.at(-1)?.version ?? null)
        : at(roundId, variation, version);
  return `${paths.compare(refs)}?a=${encodeURIComponent(other)}&b=${encodeURIComponent(at(roundId, variation, version))}`;
}
