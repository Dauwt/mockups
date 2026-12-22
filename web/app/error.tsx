"use client";
import { Button, ButtonLink } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/page-header.tsx";
import styles from "./alone.module.css";

export default function ErrorPage({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <main className={styles.alone}>
      <EmptyState
        icon="warning"
        title="This page couldn't be shown"
        action={
          <div className={styles.actions}>
            <Button variant="primary" onClick={() => retry()}>
              Try again
            </Button>
            <ButtonLink variant="ghost" href="/">
              Go home
            </ButtonLink>
          </div>
        }
      >
        <span className={styles.message}>{error.message}</span>
        The log has the details: <code>mockups logs</code>
      </EmptyState>
    </main>
  );
}
