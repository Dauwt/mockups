"use client";
/** Managing projects and sets from the app. */
import { useState, type ReactNode } from "react";
import type { SetRef } from "@core/library.ts";
import { useRpc } from "@/lib/client.tsx";
import { useNavigate } from "./nav-link.tsx";
import styles from "./library-actions.module.css";
import { Button, IconButton } from "./ui/button.tsx";
import { useDialogs } from "./ui/dialog.tsx";
import { Menu, MenuItem, MenuLine, Popover } from "./ui/menu.tsx";

/** Runs an operation and shows its error next to the buttons. */
function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return {
    run,
    busy,
    error: error && (
      <span className={styles.error} role="alert">
        {error}
      </span>
    ),
  };
}

export function ProjectActions({ id, name }: { id: string; name: string }) {
  const rpc = useRpc();
  const dialogs = useDialogs();
  const { run, busy, error } = useAction();
  const rename = async () => {
    const next = await dialogs.prompt({ title: "Rename project", body: "Links stay the same.", action: "Rename", value: name });
    if (next && next !== name) await run(() => rpc("project.update", { id, name: next }));
  };
  return (
    <span className={styles.actions}>
      {error}
      <Button icon="pencil" disabled={busy} onClick={rename}>
        Rename
      </Button>
    </span>
  );
}

export function SetActions({ refs, name, archived, dir, activity }: { refs: SetRef; name: string; archived: boolean; dir: string; /** What happened in the set, one click away. */ activity?: ReactNode }) {
  const rpc = useRpc();
  const navigate = useNavigate();
  const dialogs = useDialogs();
  const { run, busy, error } = useAction();
  const [copied, setCopied] = useState(false);
  const key = `${refs.project}/${refs.set}`;
  const rename = async () => {
    const next = await dialogs.prompt({ title: "Rename set", body: "Links stay the same.", action: "Rename", value: name });
    if (next && next !== name) await run(() => rpc("set.update", { ref: refs, name: next }));
  };
  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(`Continue the mockups in "${name}". Run \`mockups use ${key}\`, then \`mockups context\` to see where they stand.`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  const trash = async () => {
    if (!(await dialogs.confirm({ title: `Move “${name}” to the trash?`, body: "You can restore it from there.", action: "Move to trash", danger: true }))) return;
    await run(async () => {
      await rpc("set.trash", { ref: refs });
      navigate("/");
    });
  };
  return (
    <span className={styles.actions}>
      {error}
      {activity && (
        <Popover label="Activity" align="end" trigger={(props) => <IconButton {...props} icon="history" label="Activity" />}>
          <div className={styles.activity}>{activity}</div>
        </Popover>
      )}
      <Menu label="More actions" align="end" trigger={(props) => <IconButton {...props} icon="more" label="More actions" disabled={busy} />}>
        <MenuItem icon="pencil" onSelect={rename}>
          Rename
        </MenuItem>
        <MenuItem icon={archived ? "restore" : "archive"} onSelect={() => run(() => rpc("set.archive", { ref: refs, archived: !archived }))}>
          {archived ? "Unarchive" : "Archive"}
        </MenuItem>
        <MenuLine />
        <MenuItem icon="trash" danger onSelect={trash}>
          Delete
        </MenuItem>
      </Menu>
      <Button variant="primary" icon={copied ? "check" : "copy"} onClick={copy} title={dir}>
        {/* Both labels take their place, so the button keeps its width. */}
        <span className={styles.swap} aria-live="polite">
          <span aria-hidden={copied}>Copy prompt for an agent</span>
          <span aria-hidden={!copied}>Copied</span>
        </span>
      </Button>
    </span>
  );
}

export function TrashActions({ id, name }: { id: string; name: string }) {
  const rpc = useRpc();
  const dialogs = useDialogs();
  const { run, busy, error } = useAction();
  const purge = async () => {
    if (await dialogs.confirm({ title: `Delete “${name}” for good?`, body: "Its mockups and feedback are erased. This can’t be undone.", action: "Delete for good", danger: true })) await run(() => rpc("trash.purge", { id }));
  };
  return (
    <span className={styles.actions}>
      {error}
      <Button icon="restore" disabled={busy} onClick={() => run(() => rpc("trash.restore", { id }))}>
        Restore
      </Button>
      <Button variant="ghost" icon="trash" disabled={busy} onClick={purge}>
        Delete for good
      </Button>
    </span>
  );
}
