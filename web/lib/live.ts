/**
 * The app's events, once for all tabs. A browser allows six connections to an address, so with one per tab the seventh
 * would never load. One tab holds the stream and passes everything on; when it closes, the browser gives the lock to
 * another. No React, so it can be tested.
 */
export interface Stream {
  onmessage: ((e: { data: string }) => void) | null;
  close: () => void;
}
export interface Browser {
  open: () => Stream;
  /** Missing on the local network, where pages aren't secure. */
  locks?: Pick<LockManager, "request"> | undefined;
  channel: () => Pick<BroadcastChannel, "postMessage" | "close"> & { onmessage: ((e: MessageEvent<string>) => void) | null };
}

const NAME = "mockups:events";
const real = (): Browser => ({
  open: () => new EventSource("/api/events") as Stream,
  locks: (navigator as Partial<Navigator>).locks,
  channel: () => new BroadcastChannel(NAME),
});

/** Calls `hear` with every event until the returned function is called. */
export function listen(hear: (data: string) => void, browser = real()): () => void {
  const hold = (pass: (data: string) => void) => {
    const stream = browser.open();
    stream.onmessage = (e) => {
      hear(e.data);
      pass(e.data);
    };
    return () => stream.close();
  };
  if (!browser.locks) return hold(() => {});

  const channel = browser.channel();
  channel.onmessage = (e) => hear(e.data);
  const waiting = new AbortController();
  let finish: (() => void) | undefined;
  let over = false;
  browser.locks
    .request(NAME, { signal: waiting.signal }, () => {
      if (over) return;
      const stop = hold((data) => channel.postMessage(data));
      return new Promise<void>((resolve) => {
        finish = () => {
          stop();
          resolve();
        };
      });
    })
    .catch(() => {}); // Closed while waiting for its turn.
  return () => {
    over = true;
    waiting.abort();
    finish?.();
    channel.close();
  };
}
