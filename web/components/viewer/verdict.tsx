/** How each verdict looks, everywhere it is shown. */
import type { Verdict } from "@/lib/use-draft.ts";
import { cx } from "../ui/cx.ts";
import { Icon, type IconName } from "../ui/icon.tsx";
import styles from "./verdict.module.css";

export const VERDICTS: readonly { id: Verdict; label: string; icon: IconName; key: string }[] = [
  { id: "like", label: "Like", icon: "thumbUp", key: "1" },
  { id: "mixed", label: "Mixed", icon: "mixed", key: "2" },
  { id: "no", label: "No", icon: "thumbDown", key: "3" },
];

export function VerdictMark({ verdict, size = 14, className }: { verdict: Verdict | undefined; size?: number; className?: string }) {
  const look = VERDICTS.find((v) => v.id === verdict);
  if (!look) return null;
  return (
    <span className={cx(styles.mark, styles[look.id], className)} role="img" aria-label={look.label}>
      <Icon name={look.icon} size={size} />
    </span>
  );
}

export function VerdictPicker({ value, onChange }: { value: Verdict | undefined; onChange: (verdict: Verdict | undefined) => void }) {
  return (
    <div className={styles.picker} role="group" aria-label="Verdict">
      {VERDICTS.map((v) => (
        <button key={v.id} type="button" className={styles[v.id]} aria-pressed={value === v.id} aria-keyshortcuts={v.key} onClick={() => onChange(value === v.id ? undefined : v.id)}>
          <Icon name={v.icon} size={15} />
          {v.label}
        </button>
      ))}
    </div>
  );
}
