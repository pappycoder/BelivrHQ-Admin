"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export default function CopyButton({
  value,
  label,
  successMessage,
  failureMessage,
  notify,
  className = "icon-button",
  showLabel = false,
}: {
  value: string;
  label: string;
  successMessage: string;
  failureMessage: string;
  notify: (message: string, error?: boolean) => void;
  className?: string;
  showLabel?: boolean;
}) {
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);
  const copied = copiedValue === value;
  async function copy() {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(value);
      if (!mounted.current) return;
      clearTimeout(timer.current);
      setCopiedValue(value);
      timer.current = setTimeout(() => setCopiedValue(null), 2000);
      notify(successMessage);
    } catch {
      if (!mounted.current) return;
      setCopiedValue(null);
      notify(failureMessage, true);
    } finally {
      if (mounted.current) setCopying(false);
    }
  }
  return (
    <button
      type="button"
      className={className}
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
      aria-busy={copying}
      disabled={copying}
      onClick={() => void copy()}
    >
      {copied ? (
        <Check size={16} aria-hidden="true" />
      ) : (
        <Copy size={16} aria-hidden="true" />
      )}
      {showLabel && (copied ? "Copied" : label)}
    </button>
  );
}
