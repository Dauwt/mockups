/** Which agents are at work, from the commands they run and the mockup files they change. Kept only in memory. */

export interface Agent {
  branch: string | null;
  /** The worktree it works in, which tells two agents of a set apart. */
  root: string | null;
}
export interface AgentInfo extends Agent {
  at: string;
}

/** An agent that has shown nothing for this long isn't said to be working. */
export const QUIET_MS = 2 * 60_000;

export class Presence {
  private readonly known = new Map<string, AgentInfo & { key: string }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly changed: (key: string) => void;

  /** `changed` is called with the set when an agent starts or stops working in it. */
  constructor(changed: (key: string) => void) {
    this.changed = changed;
  }

  /** An agent did something in a set. */
  seen(key: string, agent: Agent) {
    const id = `${key}\n${agent.root ?? ""}`;
    const before = this.known.get(id);
    const was = before && fresh(before);
    this.known.set(id, { key, branch: agent.branch ?? before?.branch ?? null, root: agent.root, at: new Date().toISOString() });
    clearTimeout(this.timers.get(id));
    const timer = setTimeout(() => this.changed(key), QUIET_MS + 50);
    timer.unref();
    this.timers.set(id, timer);
    if (!was) this.changed(key);
  }

  /** Mockup files of a set changed: that was the agent last seen there, if there was one. */
  wrote(key: string) {
    const last = [...this.known.values()].filter((a) => a.key === key).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
    if (last) this.seen(key, last);
  }

  /** Agents at work, the latest first. */
  working(): (AgentInfo & { key: string })[] {
    return [...this.known.values()].filter(fresh).sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  close() {
    for (const timer of this.timers.values()) clearTimeout(timer);
  }
}
const fresh = (a: AgentInfo) => Date.now() - Date.parse(a.at) < QUIET_MS;
