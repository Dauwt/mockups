import { SearchAction } from "@/components/command-palette.tsx";
import { ButtonLink } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/page-header.tsx";
import styles from "./alone.module.css";

export default function NotFound() {
  return (
    <main className={styles.alone}>
      <EmptyState
        icon="search"
        title="Nothing here"
        action={
          <div className={styles.actions}>
            <ButtonLink variant="primary" href="/">
              Go home
            </ButtonLink>
            <SearchAction />
          </div>
        }
      >
        It may have been moved to the trash, or the link is incomplete.
      </EmptyState>
    </main>
  );
}
