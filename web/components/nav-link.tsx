"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useState, type ComponentProps } from "react";
import { moveBetween } from "@/lib/travel.ts";

const types = (from: string, to: string) => {
  const move = moveBetween(from, to);
  return move ? { transitionTypes: [move] } : {};
};

let going: Element | null = null;
/** The clicked link shows it at once, however long the page takes. Its component draws `[data-going]`. */
function go(link: Element) {
  arrive();
  going = link;
  link.setAttribute("data-going", "");
}
/** The page is there. */
export function arrive() {
  going?.removeAttribute("data-going");
  going = null;
}

/** A link that loads its whole page as soon as the pointer or focus reaches it, so the click is instant. */
export function NavLink({ onClick, onMouseEnter, onFocus, onTouchStart, ...props }: Omit<ComponentProps<typeof Link>, "prefetch" | "transitionTypes">) {
  const [near, setNear] = useState(false);
  const path = usePathname();
  const load = <E,>(also?: (e: E) => void) => (e: E) => {
    setNear(true);
    also?.(e);
  };
  return <Link {...props} {...(typeof props.href === "string" ? types(path, props.href) : {})} prefetch={near} onClick={(e) => {
        onClick?.(e);
        const here = e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && !e.defaultPrevented && !props.target;
        if (here && e.currentTarget.pathname !== location.pathname) go(e.currentTarget);
      }} onMouseEnter={load(onMouseEnter)} onFocus={load(onFocus)} onTouchStart={load(onTouchStart)} />;
}

/** Goes to a page from code, animated like a `NavLink`. */
export function useNavigate() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href, types(location.pathname, href)), [router]);
}
