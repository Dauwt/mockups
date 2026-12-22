"use client";
import type { SetRef } from "@core/library.ts";
import type { Device, Display, Orientation, Theme } from "@core/schema.ts";
import { mockupUrl } from "@core/urls.ts";
import { useContentOrigin } from "@/lib/client.tsx";
import { DeviceFrame } from "./device-frame.tsx";

export function SingleFrame({ refs, ...frame }: { refs: SetRef; round: { page: string; id: string }; version: number | null; file: string; query: string; device: Device; orientation: Orientation; theme: Theme; display: Display }) {
  const src = mockupUrl({ origin: useContentOrigin(refs), ref: refs, ...frame });
  return (
    <div style={{ padding: 8, display: "inline-block" }}>
      <style>{"html, body { background: transparent !important }"}</style>
      <DeviceFrame device={frame.device} orientation={frame.orientation} src={src} theme={frame.theme} display={frame.display} chrome scale={1} frameId="shot" />
    </div>
  );
}
