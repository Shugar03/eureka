import { useLayoutEffect, type KeyboardEvent, type RefObject } from "react";

function restoreFocus(element: Element | null | undefined) {
  if (!(element instanceof HTMLElement) || !element.isConnected ||
    (element === document.body && !element.hasAttribute("tabindex")) ||
    element.closest("[hidden], [inert]") || element.matches(":disabled") ||
    !Array.from(element.getClientRects()).some(({ width, height }) => width > 0 && height > 0) ||
    getComputedStyle(element).visibility !== "visible") return false;
  element.focus();
  return document.activeElement === element;
}

export function useModalFocus(
  root: RefObject<HTMLElement | null>,
  initial: RefObject<HTMLElement | null>,
  open = true,
  fallback?: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    if (!open || !root.current) return;
    const previous = document.activeElement;
    const background: Element[] = [];
    const inactivate = (sibling: Element) => {
      if (sibling.hasAttribute("inert")) return;
      sibling.setAttribute("inert", "");
      background.push(sibling);
    };
    const observer = new MutationObserver((changes) => {
      for (const { addedNodes } of changes) {
        for (const node of addedNodes) if (node instanceof Element) inactivate(node);
      }
      if (!root.current?.contains(document.activeElement)) initial.current?.focus();
    });
    for (let node = root.current; node.parentElement; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling !== node) inactivate(sibling);
      }
      observer.observe(node.parentElement, { childList: true });
      if (node.parentElement === document.body) break;
    }
    initial.current?.focus();
    return () => {
      observer.disconnect();
      for (const sibling of background) sibling.removeAttribute("inert");
      if (!restoreFocus(previous)) restoreFocus(fallback?.current);
    };
  }, [root, initial, open, fallback]);
}

export function keepFocusInside(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], [tabindex]',
  )).filter((item) => item.tabIndex >= 0 && !item.matches(":disabled") && !item.closest("[hidden], [inert]"));
  e.preventDefault();
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at + 1) % items.length;
  items[next].focus();
}
