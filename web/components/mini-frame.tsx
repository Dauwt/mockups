"use client";
/**
 * A mockup scaled down to fill its box, never interactive. A picture of it when there is one, which costs the browser almost
 * nothing; the live mockup until then, loaded when it comes near the screen.
 */
import { useEffect, useRef, useState } from "react";
import type { Picture } from "@core/views.ts";
import { usePicture } from "@/lib/client.tsx";
import { MockupIframe } from "./mockup-iframe.tsx";
import styles from "./mini-frame.module.css";

interface Props {
  src: string;
  viewport: { width: number; height: number };
  picture?: Picture | undefined;
}

export function MiniFrame({ src, viewport, picture }: Props) {
  const url = usePicture(picture);
  const [broken, setBroken] = useState<string | null>(null);
  /** The live mockup was shown first, so it stays until the picture is there. */
  const [covered, setCovered] = useState(url !== null);
  const still = url !== null && url !== broken;
  // An image of the server's page can fail before React hears of it.
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (image.current?.complete && !image.current.naturalWidth) setBroken(url);
  }, [url]);
  return (
    <span className={styles.mini} aria-hidden>
      {!(still && covered) && <Live src={src} viewport={viewport} />}
      {still && <img ref={image} src={url} alt="" loading="lazy" decoding="async" draggable={false} onLoad={() => setCovered(true)} onError={() => setBroken(url)} />}
    </span>
  );
}

function Live({ src, viewport }: Omit<Props, "picture">) {
  const ref = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let seen = false;
    const measure = () => seen && setScale(Math.max(el.clientWidth / viewport.width, el.clientHeight / viewport.height));
    const resize = new ResizeObserver(measure);
    const visible = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen = true;
        visible.disconnect();
        measure();
      },
      { rootMargin: "300px" },
    );
    resize.observe(el);
    visible.observe(el);
    return () => {
      resize.disconnect();
      visible.disconnect();
    };
  }, [viewport.width, viewport.height]);
  return (
    <span className={styles.live} ref={ref}>
      {scale !== null && <MockupIframe src={src} title="" tabIndex={-1} data-ready={ready || undefined} onLoad={() => setReady(true)} sandbox="allow-scripts allow-same-origin" style={{ width: viewport.width, height: viewport.height, transform: `scale(${scale})` }} />}
    </span>
  );
}
