/** Which of its own devices a round shows its mockups on. */
import type { Display, ResolvedRound, ResolvedState } from "@core/schema.ts";
import { showSlots, type ShownDevice } from "../devices/shown.ts";

/** The devices of a state. */
export const slotsOf = (round: ResolvedRound, state: ResolvedState, display: Display): ShownDevice[] => showSlots(state.devices, round.deviceDefinitions, display);

/** The devices a round offers to compare on. */
export const roundSlots = (round: ResolvedRound, display: Display): ShownDevice[] => showSlots(round.devices, round.deviceDefinitions, display);

/** The device asked for by its key, or the state's first one when the round doesn't have it. */
export function slotFor(round: ResolvedRound, state: ResolvedState, key: string, display: Display): ShownDevice | undefined {
  const [device = "", orientation] = key.split(":");
  const asked = orientation === "portrait" || orientation === "landscape" ? showSlots([{ device, orientation }], round.deviceDefinitions, display) : [];
  return asked[0] ?? slotsOf(round, state, display)[0];
}
