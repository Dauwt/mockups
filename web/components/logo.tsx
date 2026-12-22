/** The mark: an m cut out of a device frame, its last stem in the accent. Files for other uses are in design/logo/. */
const FRAME = "M0 11a7 7 0 0 1 7 -7h18a7 7 0 0 1 7 7v10a7 7 0 0 1 -7 7h-18a7 7 0 0 1 -7 -7zM4.5 9.1H11.4A6.9 6.9 0 0 1 16 10.857A6.9 6.9 0 0 1 27.5 16V22.9H22.9V16A2.3 2.3 0 0 0 18.3 16V22.9H13.7V16A2.3 2.3 0 0 0 9.1 16V22.9H4.5z";
const STEM = "M25.479 11.121A6.9 6.9 0 0 1 27.5 16V22.9H22.9V16A2.3 2.3 0 0 0 22.226 14.374z";

export function LogoMark({ height = 18 }: { height?: number }) {
  return (
    <svg width={(height * 4) / 3} height={height} viewBox="0 4 32 24" aria-hidden style={{ flex: "none" }}>
      <path fill="currentColor" fillRule="evenodd" d={FRAME} />
      <path fill="var(--accent)" d={STEM} />
    </svg>
  );
}

/** The mark with the name. */
export function Logo() {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 9, fontSize: "var(--text-lg)", fontWeight: 600, letterSpacing: "-0.02em" }}>
      <LogoMark />
      <span data-logo-name>mockups</span>
    </span>
  );
}
