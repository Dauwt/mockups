"use client";
/** Search across every project, set, page, round, variation and state, and the app's commands (Ctrl/⌘ K). */
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as Key } from "react";
import { paths } from "@core/urls.ts";
import type { SearchItem } from "@server/hub.ts";
import { useRpc } from "@/lib/client.tsx";
import { recentPlaces, rememberPlace } from "@/lib/recent.ts";
import { emphasize, plain, search, wordsOf, type Kind, type Searchable } from "@/lib/search.ts";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import { placeOf } from "@/lib/travel.ts";
import styles from "./command-palette.module.css";
import { useNavigate } from "./nav-link.tsx";
import { Button } from "./ui/button.tsx";
import { cx } from "./ui/cx.ts";
import { Icon, type IconName } from "./ui/icon.tsx";
import { Kbd } from "./ui/kbd.tsx";

const OPEN = "mockups:search";
export const openPalette = () => window.dispatchEvent(new Event(OPEN));
export const SearchAction = () => (
  <Button icon="search" onClick={openPalette}>
    Search
  </Button>
);

interface Row extends Searchable {
  id: string;
  title: string;
  /** Where it is, from the outside in. */
  context: string[];
  icon: IconName;
  shortcut?: string;
  url?: string;
  run?: () => void;
}
interface Group {
  title: string;
  rows: Row[];
  total: number;
}

const KINDS: Record<Kind, { title: string; icon: IconName }> = {
  command: { title: "Commands", icon: "arrowRight" },
  project: { title: "Projects", icon: "folder" },
  set: { title: "Mockup sets", icon: "grid" },
  page: { title: "Pages", icon: "page" },
  round: { title: "Rounds", icon: "layers" },
  variation: { title: "Variations", icon: "device" },
  state: { title: "States", icon: "sliders" },
};
const PER_KIND = 7;
const RECENT = 6;

function toRow({ kind, title, context, url }: SearchItem): Row {
  const where = kind === "project" ? [] : context.split(" › ");
  return { id: `${kind}:${url}`, kind, title, context: where, icon: KINDS[kind].icon, url, name: plain(title), rest: plain(where.join(" ")) };
}

/** A round is remembered as the page it belongs to. */
function asRecent(row: Row): Row {
  const page = row.kind === "round" ? row.context.at(-1) : undefined;
  return page ? { ...row, title: page, context: [...row.context.slice(0, -1), row.title], icon: "page" } : row;
}

function useCommands(): Row[] {
  const set = useUpdateSettings();
  const [project, name] = placeOf(usePathname()).split("/");
  const [ui, sidebarOpen] = [useSetting("ui"), useSetting("sidebarOpen")];
  return useMemo(() => {
    const command = (title: string, icon: IconName, also: string, does: Pick<Row, "url" | "run" | "shortcut">): Row => ({ id: `command:${title}`, kind: "command", title, context: [], icon, name: plain(title), rest: also, ...does });
    const ref = project && project !== "-" && name ? { project, set: name } : null;
    return [
      command("Go home", "home", "start waiting", { url: paths.home }),
      ...(ref
        ? [
            command("Design spec", "book", "tokens colours open", { url: paths.spec(ref) }),
            command("Decision log", "history", "answers verdicts open", { url: paths.decisions(ref) }),
            command("Compare", "compare", "side by side versions open", { url: paths.compare(ref) }),
          ]
        : []),
      command(ui === "dark" ? "Switch to light theme" : "Switch to dark theme", ui === "dark" ? "sun" : "moon", "appearance mode toggle", { run: () => set({ ui: ui === "dark" ? "light" : "dark" }) }),
      command(sidebarOpen ? "Hide sidebar" : "Show sidebar", "panelLeft", "toggle collapse", { run: () => set({ sidebarOpen: !sidebarOpen }), shortcut: "[" }),
      command("Archive", "archive", "archived sets go open", { url: paths.archive }),
      command("Trash", "trash", "deleted restore go open", { url: paths.trash }),
    ];
  }, [project, name, ui, sidebarOpen, set]);
}

export function CommandPalette() {
  const router = useRouter();
  const navigate = useNavigate();
  const rpc = useRpc();
  const path = usePathname();
  const commands = useCommands();
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const outside = useRef(false);
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<Row[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => rememberPlace(path), [path]);

  useEffect(() => {
    const show = () => {
      const el = dialog.current;
      if (!el || el.open) return;
      setQuery("");
      setAt(0);
      setRecent(recentPlaces().filter((p) => p !== placeOf(location.pathname)));
      setOpen(true);
      delete el.dataset.instant;
      el.showModal();
      list.current?.scrollTo(0, 0);
      // What was found last time shows until the new answer arrives.
      rpc("search", {}).then(
        (found) => {
          setError(null);
          setPlaces(found.map(toRow));
        },
        (e: Error) => setError(e.message),
      );
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      if (dialog.current?.open) dialog.current.close();
      else show();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN, show);
    };
  }, [rpc]);

  const words = useMemo(() => wordsOf(query), [query]);
  const groups = useMemo<Group[]>(() => {
    if (words.length) return search([...places, ...commands], words, PER_KIND).map((g) => ({ title: KINDS[g.kind].title, rows: g.items, total: g.total }));
    const byPlace = new Map(places.filter((p) => p.kind !== "variation" && p.kind !== "state").map((p) => [placeOf(p.url!), p]));
    const visited = recent.flatMap((p) => byPlace.get(p) ?? []).slice(0, RECENT);
    const first = visited.length ? { title: "Recent", rows: visited.map(asRecent) } : { title: KINDS.set.title, rows: places.filter((p) => p.kind === "set").slice(0, RECENT) };
    return [first, { title: KINDS.command.title, rows: commands }].filter((g) => g.rows.length).map((g) => ({ ...g, total: g.rows.length }));
  }, [places, commands, recent, words]);
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const current = Math.min(at, rows.length - 1);
  const active = rows[current];

  // The page under the highlight loads ahead, so Enter shows it at once.
  const ahead = open ? active?.url : undefined;
  useEffect(() => {
    if (!ahead) return;
    const timer = setTimeout(() => router.prefetch(ahead, { kind: "full" }), 80);
    return () => clearTimeout(timer);
  }, [ahead, router]);

  const choose = (row: Row | undefined, newTab: boolean) => {
    if (!row || !dialog.current) return;
    if (newTab && row.url) return void window.open(row.url, "_blank", "noopener");
    // What comes next has its own transition; the palette just gets out of its way.
    dialog.current.dataset.instant = "";
    dialog.current.close();
    if (row.url) navigate(row.url);
    else row.run?.();
  };
  const move = (to: number) => {
    if (!rows.length) return;
    const next = (to + rows.length) % rows.length;
    setAt(next);
    if (next === 0) list.current?.scrollTo(0, 0);
    else list.current?.querySelectorAll("[role=option]")[next]?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: Key) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") move(current + 1);
    else if (e.key === "ArrowUp") move(current - 1);
    else if (e.key === "Enter") choose(active, e.ctrlKey || e.metaKey);
    else return;
    e.preventDefault();
  };

  return (
    <dialog
      ref={dialog}
      className={styles.palette}
      aria-label="Search"
      onClose={() => setOpen(false)}
      onPointerDown={(e) => (outside.current = e.target === dialog.current)}
      onClick={(e) => outside.current && e.target === dialog.current && dialog.current.close()}
    >
      <div className={styles.field}>
        <Icon name="search" />
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls="palette-results"
          aria-activedescendant={open && active ? `palette-${current}` : undefined}
          aria-autocomplete="list"
          aria-label="Search"
          autoComplete="off"
          spellCheck={false}
          placeholder="Search or run a command"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
            list.current?.scrollTo(0, 0);
          }}
          onKeyDown={onKeyDown}
        />
        <Kbd>Esc</Kbd>
      </div>
      <div className={styles.results} ref={list} id="palette-results" role="listbox" aria-label="Results">
        {open &&
          groups.map((g) => {
            const first = rows.indexOf(g.rows[0]!);
            return (
              <div key={g.title} role="group" aria-label={g.title}>
                <div className={styles.title} aria-hidden>
                  {g.title}
                  {g.total > g.rows.length && (
                    <span>
                      {g.rows.length} of {g.total}
                    </span>
                  )}
                </div>
                {g.rows.map((row, i) => (
                  <Option key={row.id + row.title} id={`palette-${first + i}`} row={row} words={words} active={first + i === current} onPoint={() => setAt(first + i)} onChoose={(newTab) => choose(row, newTab)} />
                ))}
              </div>
            );
          })}
        {!rows.length && (
          <p className={styles.none} role="status">
            Nothing matches “{query.trim()}”
          </p>
        )}
        {error && <p className={cx(styles.none, styles.error)}>Projects can&apos;t be searched: {error}</p>}
      </div>
      <div className={styles.hints} aria-hidden>
        <span>
          <Kbd>
            <Icon name="arrowUp" size={11} />
          </Kbd>
          <Kbd>
            <Icon name="arrowDown" size={11} />
          </Kbd>
          Move
        </span>
        <span>
          <Kbd>
            <Icon name="enter" size={11} />
          </Kbd>
          {active?.kind === "command" && !active.url ? "Run" : "Open"}
        </span>
        {active?.url && (
          <span>
            <Kbd>Ctrl</Kbd>
            <Kbd>
              <Icon name="enter" size={11} />
            </Kbd>
            New tab
          </span>
        )}
      </div>
    </dialog>
  );
}

function Option({ id, row, words, active, onPoint, onChoose }: { id: string; row: Row; words: string[]; active: boolean; onPoint: () => void; onChoose: (newTab: boolean) => void }) {
  return (
    // The focus stays in the field; the field's keys act on the active option.
    <div id={id} role="option" aria-selected={active} className={cx(styles.option, active && styles.active)} onPointerMove={() => active || onPoint()} onClick={(e) => onChoose(e.ctrlKey || e.metaKey)}>
      <Icon name={row.icon} />
      <span className={styles.name}>
        <Marked text={row.title} words={words} />
      </span>
      {row.context.length > 0 && (
        <span className={styles.context}>
          {row.context.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && <Icon name="chevronRight" size={11} />}
              <span>
                <Marked text={c} words={words} />
              </span>
            </Fragment>
          ))}
        </span>
      )}
      {row.shortcut && <Kbd>{row.shortcut}</Kbd>}
    </div>
  );
}

const Marked = ({ text, words }: { text: string; words: string[] }) => (words.length ? emphasize(text, words).map((p, i) => (p.match ? <mark key={i}>{p.text}</mark> : p.text)) : text);
