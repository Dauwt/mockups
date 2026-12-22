import type { Device, Orientation } from "@core/schema.ts";

/** A device's silhouette. With the same `scale`, devices compare by size. */
export function DeviceOutline({ device, orientation, scale, title }: { device: Device; orientation: Orientation; scale: number; title?: string }) {
  const spec = device.orientations[orientation] ?? device.orientations.portrait ?? device.orientations.landscape;
  if (!spec) return null;
  const width = Math.max(4, spec.viewport.width * scale);
  const height = Math.max(4, spec.viewport.height * scale);
  const base = device.kind === "laptop" || device.kind === "desktop";
  const total = height + (base ? 4 : 0);
  const radius = Math.min(Math.max(1.5, device.screenRadius * scale), Math.min(width, height) / 3);
  return (
    <svg width={width + 6} height={total + 2} viewBox={`-3 -1 ${width + 6} ${total + 2}`} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <rect x="0" y="0" width={width} height={height} rx={radius} fill="var(--fill)" />
      {device.kind === "laptop" && <path d={`M-2 ${height + 2.5}H${width + 2}`} />}
      {device.kind === "desktop" && <path d={`M${width / 2} ${height}v3M${width / 2 - 4} ${height + 3}h8`} />}
    </svg>
  );
}
