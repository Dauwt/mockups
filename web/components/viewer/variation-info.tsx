"use client";
/** The variation's name and idea in one line over the canvas. A click tells the rest. */
import type { ReactNode } from "react";
import type { ResolvedState, ResolvedVariation } from "@core/schema.ts";
import { Icon } from "../ui/icon.tsx";
import { Popover } from "../ui/menu.tsx";
import styles from "./variation-info.module.css";

export function VariationInfo({ variation, state, named }: { variation: ResolvedVariation; state: ResolvedState; /** Leave the name out when the tabs already show it. */ named: boolean }) {
  return (
    <Popover
      label={`About ${variation.label}`}
      className={styles.panel}
      trigger={(props) => (
        <button {...props} type="button" className={styles.line} data-glide>
          {named && <b>{variation.label}</b>}
          {/* A note is about exactly what is on screen, so it goes before the general idea. */}
          <span>{state.note ?? variation.lead}</span>
          <Icon name="info" size={14} />
        </button>
      )}
    >
      <h2>{variation.label}</h2>
      <p>{variation.lead}</p>
      <dl>
        {state.note && <Fact name={`About “${state.label}”`}>{state.note}</Fact>}
        {variation.reference && <Fact name="Reference">{variation.reference}</Fact>}
        {variation.tests?.length ? <Fact name="What it tests">{variation.tests.join(" · ")}</Fact> : null}
        {variation.invented && <Fact name="Invented for the mockup">{variation.invented}</Fact>}
      </dl>
    </Popover>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);
