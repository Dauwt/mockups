/** What the agent says about the round. */
import { Clamp } from "../ui/clamp.tsx";
import styles from "./brief.module.css";

export const Brief = ({ html }: { html: string }) => (
  <Clamp what="the message from the agent">
    <div className={styles.prose} dangerouslySetInnerHTML={{ __html: html }} />
  </Clamp>
);
