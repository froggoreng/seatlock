"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

const STORAGE_KEY = "color-scheme";

function getSystemScheme(): "light" | "dark" {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getEffectiveScheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  const content = meta?.content;
  if (content === "light" || content === "dark") return content;
  return getSystemScheme();
}

export function ThemeToggle() {
  const [rendered, setRendered] = useState<"light" | "dark">("light");

  useEffect(() => {
    setRendered(getEffectiveScheme());

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setRendered(getEffectiveScheme());
    mq.addEventListener("change", sync);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const meta = document.querySelector<HTMLMetaElement>(
        'meta[name="color-scheme"]',
      );
      if (meta) {
        meta.content = e.newValue === "light" || e.newValue === "dark" ? e.newValue : "light dark";
      }
      sync();
    };
    window.addEventListener("storage", onStorage);

    return () => {
      mq.removeEventListener("change", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const handleToggle = () => {
    const current = getEffectiveScheme();
    const target: "light" | "dark" = current === "dark" ? "light" : "dark";
    const system = getSystemScheme();
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="color-scheme"]',
    );

    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
        if (meta) meta.content = "light dark";
      } else {
        localStorage.setItem(STORAGE_KEY, target);
        if (meta) meta.content = target;
      }
    } catch {
      if (meta) meta.content = target;
    }

    setRendered(target);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={
        rendered === "dark" ? "Switch to light theme" : "Switch to dark theme"
      }
      title={rendered === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      className="sl-btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-full"
    >
      {rendered === "dark" ? (
        <Sun className="h-4 w-4" />
      ) : (
        <Moon className="h-4 w-4" />
      )}
    </button>
  );
}
