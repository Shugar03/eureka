import { Activity, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Detached, not just invisible: form IDs and editor DOM queries belong to
 * the current page. React still owns the parked tree and its drafts. */
export function WorkPage({ id, active, live, hosts, children }: {
  id: number; active: boolean; live: boolean; hosts: Map<number, HTMLElement>; children: ReactNode;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const [page] = useState(() => {
    const el = document.createElement("section");
    el.className = "work-page";
    return el;
  });
  useLayoutEffect(() => {
    hosts.set(id, page);
    return () => { hosts.delete(id); };
  }, [hosts, id, page]);
  useLayoutEffect(() => {
    if (active) slot.current?.append(page);
    return () => page.remove();
  }, [active, page]);
  return <div className="work-slot" hidden={!active} ref={slot}>
    {createPortal(<Activity mode={active || live ? "visible" : "hidden"}>{children}</Activity>, page)}
  </div>;
}
