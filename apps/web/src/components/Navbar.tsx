"use client";

import {
  Activity,
  LogOut,
  Search,
  Ticket,
  UserCheck,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "./AuthProvider";
import { ThemeToggle } from "./ThemeToggle";

const NAV_ITEMS = [
  { href: "/tickets", label: "My Tickets", icon: UserCheck },
  { href: "/lab", label: "Stress Test Lab", icon: Zap },
  { href: "/admin", label: "Host / Organizer", icon: Activity },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, demoLogin, logout, openAuthModal } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    router.push(trimmed ? `/?q=${encodeURIComponent(trimmed)}` : "/");
  };

  const shortDisplayName = user
    ? user.name.replace(/\s*\([^)]*\)/g, "").trim()
    : "";

  return (
    <header
      className="sticky top-0 z-30 backdrop-blur-md"
      style={{
        backgroundColor: "color-mix(in srgb, var(--bg-card) 92%, transparent)",
        borderBottom: "1px solid var(--border-subtle)",
      }}
    >
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Left: Marketplace Brand */}
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: "var(--brand)" }}
          >
            <Ticket className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <span
            className="font-display text-xl font-extrabold tracking-tight"
            style={{ color: "var(--brand)" }}
          >
            seatlock
          </span>
        </Link>

        {/* Center: Vibe 3 Unified Pill Search Bar */}
        <form
          onSubmit={handleSearch}
          className="hidden max-w-md flex-1 items-center rounded-full py-1.5 pl-4 pr-1.5 transition lg:flex"
          style={{
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search concerts, venues, or comedy..."
            aria-label="Search live events"
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: "var(--text-primary)" }}
          />
          <span
            className="mx-3 h-5 w-px shrink-0"
            style={{ backgroundColor: "var(--border-subtle)" }}
          />
          <span
            className="mr-3 shrink-0 text-xs font-semibold"
            style={{ color: "var(--text-secondary)" }}
          >
            Kuala Lumpur
          </span>
          <button
            type="submit"
            aria-label="Search events"
            className="sl-btn-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
          >
            <Search className="h-3.5 w-3.5" strokeWidth={2.4} />
          </button>
        </form>

        {/* Right: Clean Marketplace Links + Theme Toggle + Account */}
        <div className="flex items-center gap-2">
          <nav
            aria-label="Main navigation"
            className="hidden items-center gap-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-full px-3.5 py-2 text-sm font-semibold transition"
                  style={{
                    backgroundColor: active ? "var(--bg-well)" : "transparent",
                    color: active
                      ? "var(--text-primary)"
                      : "var(--text-secondary)",
                  }}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <ThemeToggle />

          {loading ? (
            <div
              className="h-9 w-24 animate-pulse rounded-full"
              style={{ backgroundColor: "var(--bg-well)" }}
            />
          ) : user ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void demoLogin(user.role === "ADMIN" ? "USER" : "ADMIN")
                }
                title="Switch demo persona"
                className="hidden rounded-full px-3 py-1.5 text-xs font-semibold sm:inline-flex sl-btn-secondary"
              >
                {user.role === "ADMIN" ? "Buyer View" : "Organizer View"}
              </button>
              <div
                className="flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-well)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      user.role === "ADMIN"
                        ? "var(--status-ok)"
                        : "var(--brand)",
                  }}
                />
                <span className="whitespace-nowrap">{shortDisplayName}</span>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                aria-label="Sign out"
                title="Sign out"
                className="sl-btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-full"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void demoLogin("USER")}
                className="hidden rounded-full px-3.5 py-2 text-xs font-semibold sm:inline-flex sl-btn-secondary"
              >
                Demo Buyer
              </button>
              <button
                type="button"
                onClick={openAuthModal}
                className="sl-btn-primary rounded-full px-4 py-2 text-xs font-semibold"
              >
                Sign In
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile navigation strip */}
      <div
        className="flex items-center gap-2 overflow-x-auto px-4 py-2 md:hidden"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <Link
          href="/"
          className="whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: pathname === "/" ? "var(--bg-well)" : "transparent",
            color:
              pathname === "/"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          Discover
        </Link>
        {NAV_ITEMS.map((item) => {
          const active = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor: active ? "var(--bg-well)" : "transparent",
                color: active ? "var(--text-primary)" : "var(--text-secondary)",
              }}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </header>
  );
}
