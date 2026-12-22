"use client";
/** A QR code in a popover, for opening something on a phone or tablet in the same network. */
import { useEffect, useState, type ReactElement } from "react";
import styles from "./qr.module.css";
import { Popover, type TriggerProps } from "./ui/menu.tsx";

interface Props {
  label: string;
  url: string;
  /** Open the page being viewed, not the home page. */
  here?: boolean;
  /** The button that opens it; a plain one with the label by default. */
  trigger?: (props: TriggerProps) => ReactElement;
}

export function Qr({ label, url, here = false, trigger }: Props) {
  return (
    <Popover label={label} align="center" side="top" className={styles.panel} trigger={trigger ?? ((props) => <button {...props} type="button">{label}</button>)}>
      <Code label={label} url={url} here={here} />
    </Popover>
  );
}

function Code({ label, url, here }: { label: string; url: string; here: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    const target = new URL(url);
    if (here) {
      target.pathname = location.pathname;
      target.search = location.search;
    }
    let alive = true;
    void import("qrcode").then(async (qr) => {
      const data = await qr.toDataURL(target.href, { margin: 2, width: 400 });
      if (alive) setImage(data);
    });
    return () => {
      alive = false;
    };
  }, [url, here]);
  return (
    <>
      <div className={styles.code}>{image && <img src={image} width={200} height={200} alt={`QR code: ${label}`} />}</div>
      <p>Scan it with a device on the same network.</p>
    </>
  );
}
