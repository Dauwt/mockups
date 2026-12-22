"use client";
import { Component, type ReactNode } from "react";
import { isSliding, look, panels, slide, stop, type Panel } from "./slide.ts";

/** Around a panel. Tells the page when it opens and closes. */
export class Slide extends Component<{ open: boolean; easing: "--ease" | "--ease-out"; /** Null while it isn't there. */ panel: () => Panel | null; children: ReactNode }> {
  #panel: Panel | null = null;
  override componentDidMount() {
    this.#panel = this.props.panel();
    if (this.#panel) panels.add(this.#panel);
  }
  override componentWillUnmount() {
    if (!this.#panel) return;
    panels.delete(this.#panel);
    if (!isSliding()) return;
    stop();
    this.#panel.hold(false);
    for (const p of panels) p.hold(false);
  }
  override getSnapshotBeforeUpdate(old: { open: boolean }) {
    if (old.open !== this.props.open) look();
    return null;
  }
  override componentDidUpdate(old: { open: boolean }) {
    if (old.open !== this.props.open) slide(this.props.easing);
  }
  override render() {
    return this.props.children;
  }
}
