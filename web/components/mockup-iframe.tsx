"use client";
/**
 * The iframe of a mockup. Changing the `src` of one adds a step to the browser's history, and Back would then go through
 * what mockups showed before instead of leaving the page. So it keeps the `src` it was made with, and goes to another
 * address by replacing the one it has. The old page stays until the new one is there.
 */
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps, type Ref } from "react";

export function MockupIframe({ src, ref, ...rest }: Omit<ComponentProps<"iframe">, "src" | "ref"> & { src: string; ref?: Ref<HTMLIFrameElement | null> }) {
  const el = useRef<HTMLIFrameElement>(null);
  const [first] = useState(src);
  const shown = useRef(src);
  useImperativeHandle<HTMLIFrameElement | null, HTMLIFrameElement | null>(ref, () => el.current, []);
  useLayoutEffect(() => {
    if (shown.current === src) return;
    shown.current = src;
    el.current?.contentWindow?.location.replace(src);
  }, [src]);
  return <iframe {...rest} ref={el} src={first} />;
}
