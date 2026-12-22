import styles from "./progress.module.css";

/** How much of a set is settled. */
export function Progress({ approved, converging = 0, total }: { approved: number; converging?: number; total: number }) {
  return (
    <span className={styles.progress} data-glide>
      <span className={styles.bar} aria-hidden>
        {approved > 0 && <i style={{ width: `${(approved / total) * 100}%` }} />}
        {converging > 0 && <i className={styles.converging} style={{ width: `${(converging / total) * 100}%` }} />}
      </span>
      <span>
        <b>{approved}</b> of {total} approved
      </span>
    </span>
  );
}
