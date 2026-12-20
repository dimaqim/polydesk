"use client";
import { useState, useSyncExternalStore } from "react";
const readTab = () =>
  ["holdings", "executions", "journal"].includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : "orders";
const serverTab = () => "orders";
function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  return () => {
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}
/** Overview links open the corresponding dataset; the embedded trade table stays local. */
export function useDealTab(syncURL: boolean) {
  const fromURL = useSyncExternalStore(subscribe, readTab, serverTab);
  const [local, setLocal] = useState("orders");
  return [
    syncURL ? fromURL : local,
    (value: string) => {
      if (!syncURL) {
        setLocal(value);
        return;
      }
      history.replaceState(
        history.state,
        "",
        `${location.pathname}${location.search}#${value}`,
      );
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    },
  ] as const;
}
