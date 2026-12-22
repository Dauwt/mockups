"use client";
/** The review screen: mockups on a stage, with the brief, questions and feedback beside them. */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { imagesOf } from "@core/image.ts";
import type { SetRef } from "@core/library.ts";
import type { Theme } from "@core/schema.ts";
import type { PageOk } from "@core/views.ts";
import type { RoundData } from "@server/hub.ts";
import { useFileChanges } from "@/lib/client.tsx";
import { BACKDROPS, type Backdrop } from "@/lib/settings-shared.ts";
import { useSetting, useSettingsNow, useUpdateSettings } from "@/lib/settings.tsx";
import { useDraft, type Verdict } from "@/lib/use-draft.ts";
import { useAhead } from "@/lib/ahead.ts";
import { useQuery } from "@/lib/use-query.ts";
import { useUploads } from "@/lib/use-uploads.ts";
import { CommentsProvider, useCommentsState } from "./comments/comments.tsx";
import { ReviewSheet } from "./review-sheet.tsx";
import { EmptyState } from "./ui/page-header.tsx";
import styles from "./viewer/main.module.css";
import { Problems } from "./viewer/problems.tsx";
import { RoundBar } from "./viewer/round-bar.tsx";
import type { NextRound } from "./viewer/send-area.tsx";
import { Stage } from "./viewer/stage.tsx";
import type { Thumbs } from "./viewer/switcher.tsx";
import type { View } from "./viewer/toolbar.tsx";

interface Shown {
  vi: number;
  si: number;
  view: View;
}
interface Props {
  refs: SetRef;
  setName: string;
  defaultTheme: Theme;
  page: PageOk;
  roundId: string;
  /** `null` for the live files. */
  version: number | null;
  data: RoundData;
  /** Pictures of the variations, as they are in this display mode. */
  thumbs: Thumbs | null;
  briefHtml: string;
  /** Variation named in the path. */
  focus: string | null;
  /** This version waits for the user's feedback. */
  awaiting: boolean;
  /** An agent is waiting for this version's feedback. */
  listening: boolean;
  /** Another round that waits for the user. */
  next: NextRound | null;
}

export function RoundView(props: Props) {
  const { data } = props;
  useStayOnVersion(props);
  if (data.kind === "ready") return <Review {...props} data={data} />;
  return (
    <main className={styles.main}>
      <RoundBar {...props} />
      {data.kind === "error" && <Problems items={data.details} />}
      <div className={styles.message}>
        {data.kind === "preparing" ? (
          <EmptyState icon="layers" title="The agent is preparing this round">
            Its mockups appear here as they are added.
          </EmptyState>
        ) : (
          <EmptyState icon="warning" title="This round can't be shown">
            {data.message}
          </EmptyState>
        )}
      </div>
    </main>
  );
}

/**
 * Keeps showing the version the user opened, by naming it in the URL. Without that, a refresh would show a version the
 * agent presented meanwhile, in the middle of an answer. Live files of a round never presented have no answer to lose.
 */
function useStayOnVersion({ data, version }: Props) {
  const { query, set } = useQuery();
  const free = data.kind === "ready" && version !== null && !query.get("version");
  useEffect(() => {
    if (!free) return;
    // After the effects of the whole page: only then does the router notice changes of the URL.
    const timer = setTimeout(() => set({ version: String(version) }));
    return () => clearTimeout(timer);
  }, [free, version, set]);
}

function Review({ data, ...props }: Omit<Props, "data"> & { data: Extract<RoundData, { kind: "ready" }> }) {
  const { refs, page, roundId, version, focus } = props;
  const { round, feedback } = data;
  const { variations } = round;
  const router = useRouter();
  const set = useUpdateSettings();
  const settings = useSettingsNow();
  const kept = useSetting("theme");
  const url = useQuery();
  const { query, set: setQuery } = url;

  const asked = query.get("theme");
  const theme: Theme = asked === "light" || asked === "dark" ? asked : (kept ?? props.defaultTheme);
  const setTheme = useCallback(
    (next: Theme) => {
      set({ theme: next });
      setQuery({ theme: null });
    },
    [set, setQuery],
  );

  const vi = Math.max(0, variations.findIndex((v) => v.id === (query.get("v") ?? focus)));
  const variation = variations[vi]!;
  const si = Math.max(0, variation.states.findIndex((s) => s.id === query.get("state")));
  // With one variation there is nothing to see side by side.
  const view = query.get("view") === "all" && variations.length > 1 ? "all" : "one";
  // Each variation reopens at the state it was left in.
  const [left, setLeft] = useState<Record<string, string>>({});

  // Live files reload their frames when they change; frozen versions never do.
  const [reloads, setReloads] = useState(0);
  useFileChanges(refs, (changed) => {
    if (version === null && changed.some((p) => p.startsWith(`pages/${page.id}/${roundId}/`) || p.startsWith("shared/"))) setReloads((n) => n + 1);
  });

  const presentation = version === null ? null : (feedback.presentations.find((p) => p.version === version) ?? null);
  const { draft, merged, change, sent } = useDraft(`${refs.project}/${refs.set}/${page.id}/${roundId}:v${version}`, presentation, round.questions);

  const uploads = useUploads(refs, `v${version}`, () => new Set(imagesOf(draft)).size);
  const comments = useCommentsState({ refs, round, variation, state: variation.states[si]!, draft, changeDraft: change, uploads, query: url, enabled: presentation !== null });
  const marking = comments?.marking ?? false;
  const mark = comments?.setMarking;
  /** Comments go on one variation at a time, so that is what is shown for it. */
  const toggleMarking = useCallback(() => {
    if (!marking) setQuery({ view: null });
    mark?.(!marking);
  }, [marking, mark, setQuery]);

  const [ahead, goTo] = useAhead<Shown>();
  /** What the controls say: where the user is going, until the mockups are there. */
  const at = ahead ?? { vi, si, view };
  const goVariation = useCallback(
    (i: number) => {
      const v = variations[i];
      if (v) goTo({ vi: i, si: Math.max(0, v.states.findIndex((s) => s.id === left[v.id])), view: "one" }, () => setQuery({ v: v.id, state: left[v.id] ?? null, view: null }));
    },
    [variations, left, setQuery, goTo],
  );
  const goState = useCallback(
    (i: number) => {
      const s = variation.states[i];
      if (!s) return;
      goTo({ vi, si: i, view: "one" }, () => {
        setLeft((l) => ({ ...l, [variation.id]: s.id }));
        setQuery({ v: variation.id, state: s.id });
      });
    },
    [variation, vi, setQuery, goTo],
  );
  const setView = useCallback(
    (v: "one" | "all") => {
      if (v === "all") mark?.(false); // A click opens a variation there.
      goTo({ vi, si, view: v }, () => setQuery({ view: v === "all" ? "all" : null }));
    },
    [mark, vi, si, setQuery, goTo],
  );
  const setVerdict = useCallback(
    (verdict: Verdict) => {
      if (!presentation) return;
      change((d) => {
        const current = d.verdicts[variation.id] ?? {};
        return { ...d, verdicts: { ...d.verdicts, [variation.id]: { ...current, verdict: current.verdict === verdict ? undefined : verdict } } };
      });
    },
    [variation.id, presentation, change],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog") || e.metaKey || e.ctrlKey || e.altKey) return;
      const states = variation.states.length;
      const backdrops = Object.keys(BACKDROPS) as Backdrop[];
      const actions: Record<string, () => void> = {
        ArrowRight: () => goVariation(Math.min(variations.length - 1, at.vi + 1)),
        ArrowLeft: () => goVariation(Math.max(0, at.vi - 1)),
        // All shows the first state of each, so stepping there would change nothing the user sees.
        ...(view === "one" && { ArrowDown: () => goState((at.si + 1) % states), ArrowUp: () => goState((at.si + states - 1) % states) }),
        "1": () => setVerdict("like"),
        "2": () => setVerdict("mixed"),
        "3": () => setVerdict("no"),
        a: () => setView(at.view === "all" ? "one" : "all"),
        "]": () => set({ sheetOpen: !settings().sheetOpen }),
        c: toggleMarking,
        h: () => comments?.setHidden(!comments.hidden),
        t: () => setTheme(theme === "dark" ? "light" : "dark"),
        b: () => set({ backdrop: backdrops[(backdrops.indexOf(settings().backdrop) + 1) % backdrops.length]! }),
      };
      const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!action) return;
      action();
      e.preventDefault();
    };
    // Before everything else that Escape would close or leave.
    const onEscape = (e: KeyboardEvent) => {
      if (!marking || e.key !== "Escape" || (e.target as Element).closest?.("input, textarea, select, dialog, [popover]")) return;
      e.preventDefault();
      if (comments?.open != null) comments.close();
      else mark?.(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onEscape, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onEscape, true);
    };
  }, [toggleMarking, comments, marking, mark, goVariation, goState, setVerdict, setView, set, setTheme, variations.length, variation, at.vi, at.si, at.view, settings, theme]);

  const approved = page.approved;
  return (
    <CommentsProvider value={comments && { ...comments, setMarking: (on) => on !== marking && toggleMarking() }}>
      <main className={styles.main}>
        <RoundBar {...props} variation={variation.id} />
        <Stage
          refs={refs}
          round={round}
          version={version}
          thumbs={props.thumbs}
          vi={vi}
          si={si}
          view={view}
          at={at}
          theme={theme}
          reloadKey={reloads}
          problems={data.problems.filter((p) => p.level === "error")}
          verdictOf={(id) => (presentation ? draft.verdicts[id]?.verdict : undefined)}
          onVariation={goVariation}
          onState={goState}
          onView={setView}
          onTheme={setTheme}
        />
      </main>
      <ReviewSheet
        key={version}
        refs={refs}
        round={round}
        version={version}
        variation={variation}
        state={variation.states[si]!}
        briefHtml={props.briefHtml}
        presentation={presentation}
        draft={draft}
        merged={Boolean(merged)}
        changeDraft={change}
        onSent={(d, result) => {
          sent(d, result);
          router.refresh();
        }}
        listening={props.listening}
        approved={Boolean(approved && approved.round === roundId && approved.variation === variation.id && approved.version === version)}
        next={props.next}
        onChanged={() => router.refresh()}
        uploads={uploads}
      />
    </CommentsProvider>
  );
}
