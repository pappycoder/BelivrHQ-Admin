"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, CircleAlert, X } from "lucide-react";

export type Notice = { message: string; error: boolean };

/** Render inside the active modal's top layer so feedback stays visible and accessible. */
export default function Notification({
  notice,
  dismiss,
}: {
  notice: Notice | null;
  dismiss: () => void;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const update = () =>
      setHost(
        document.activeElement?.closest<HTMLElement>("dialog[open]") ||
          Array.from(document.querySelectorAll<HTMLElement>("dialog[open]")).at(
            -1,
          ) ||
          document.body,
      );
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    document.addEventListener("focusin", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", update);
    };
  }, []);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(dismiss, 4000);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);
  if (!notice || !host) return null;
  return createPortal(
    <div
      className={`admin-toast notice ${notice.error ? "error" : "success"}`}
      role={notice.error ? "alert" : "status"}
      aria-atomic="true"
    >
      {notice.error ? <CircleAlert size={18} /> : <CheckCircle2 size={18} />}
      <span>{notice.message}</span>
      <button type="button" aria-label="Dismiss notification" onClick={dismiss}>
        <X size={16} />
      </button>
    </div>,
    host,
  );
}
