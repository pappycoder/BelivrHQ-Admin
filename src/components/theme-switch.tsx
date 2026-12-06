"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const key = "belivrhq-admin-theme";
const event = "belivrhq-admin-theme-change";
function savedTheme() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function subscribe(notify: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const sync = () => {
    const saved = savedTheme();
    document.documentElement.dataset.theme =
      saved === "light" || saved === "dark"
        ? saved
        : media.matches
          ? "dark"
          : "light";
    notify();
  };
  window.addEventListener(event, notify);
  window.addEventListener("storage", sync);
  media.addEventListener("change", sync);
  sync();
  return () => {
    window.removeEventListener(event, notify);
    window.removeEventListener("storage", sync);
    media.removeEventListener("change", sync);
  };
}
export default function ThemeSwitch() {
  const theme = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme || "light",
    () => "light",
  );
  const dark = theme === "dark";
  const label = `Switch to ${dark ? "light" : "dark"} theme`;
  return (
    <button
      type="button"
      className="button theme-switch"
      aria-label={label}
      title={label}
      onClick={() => {
        const next = dark ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem(key, next);
        } catch {
          /* Still works for this page when storage is unavailable. */
        }
        window.dispatchEvent(new Event(event));
      }}
    >
      {dark ? (
        <Sun size={17} aria-hidden="true" />
      ) : (
        <Moon size={17} aria-hidden="true" />
      )}
      <span>{dark ? "Light" : "Dark"} theme</span>
    </button>
  );
}
