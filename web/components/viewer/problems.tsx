import { Icon } from "../ui/icon.tsx";
import styles from "./problems.module.css";

/** What is wrong with a round's files, for the agent to fix. One line until it is opened. */
export function Problems({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <details className={styles.problems}>
      <summary>
        <Icon name="warning" size={14} />
        <span>{items.length === 1 ? "1 problem in this round's files" : `${items.length} problems in this round's files`}</span>
        <Icon name="chevronDown" size={13} className={styles.chevron} />
      </summary>
      <ul>
        {items.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    </details>
  );
}
