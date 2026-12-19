"use client";
import { Agentation } from "agentation";
import { usePathname } from "next/navigation";
import { useCallback, useState } from "react";
import { useMobile } from "./use-mobile";
export default function DevAnnotations() {
  const path = usePathname();
  const mobile = useMobile();
  const [created, setCreated] = useState<{ path: string; id: string } | null>(
    null,
  );
  const onSessionCreated = useCallback(
    (id: string) => {
      setCreated({ path, id });
      localStorage.setItem(`pd-annotation-session:${path}`, id);
    },
    [path],
  );
  // Enabled on the signed-in production workspace for the owner's UI feedback.
  if (mobile) return null;
  return (
    <>
      <span
        hidden
        data-polydesk-annotation-session={
          created?.path === path
            ? created.id
            : (localStorage.getItem(`pd-annotation-session:${path}`) ??
              localStorage.getItem(`agentation-session-${path}`) ??
              "")
        }
        data-page={path}
      />
      <Agentation
        appName="PolyDesk"
        endpoint={
          ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
            ? "http://127.0.0.1:4747"
            : undefined
        }
        onSessionCreated={onSessionCreated}
      />
    </>
  );
}
