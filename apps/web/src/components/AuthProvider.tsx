"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { ApiError, type AuthUserDTO, api } from "@/lib/api";
import { ModalDialog } from "./ModalDialog";

interface AuthContextValue {
  user: AuthUserDTO | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  demoLogin: (role: "USER" | "ADMIN") => Promise<AuthUserDTO>;
  logout: () => Promise<void>;
  openAuthModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.getMe();
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const demoLogin = useCallback(async (role: "USER" | "ADMIN") => {
    const res = await api.demoLogin(role);
    setUser(res.user);
    setModalOpen(false);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res =
        mode === "login"
          ? await api.login(email, password)
          : await api.register(name, email, password);
      setUser(res.user);
      setModalOpen(false);
      setName("");
      setEmail("");
      setPassword("");
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Could not sign you in.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        refreshUser,
        demoLogin,
        logout,
        openAuthModal: () => {
          setFormError(null);
          setModalOpen(true);
        },
      }}
    >
      {children}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={mode === "login" ? "Welcome back" : "Create your SeatLock account"}
        subtitle="Jump right in with a 1-click demo account or sign in with email."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void demoLogin("USER")}
            className="sl-btn-primary px-3 py-2.5 text-xs"
          >
            Continue as Demo Buyer
          </button>
          <button
            type="button"
            onClick={() => void demoLogin("ADMIN")}
            className="sl-btn-secondary px-3 py-2.5 text-xs"
          >
            Continue as Organizer
          </button>
        </div>

        <div
          className="my-5 flex items-center gap-3 text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          <div
            className="h-px flex-1"
            style={{ backgroundColor: "var(--border-subtle)" }}
          />
          <span>or continue with email</span>
          <div
            className="h-px flex-1"
            style={{ backgroundColor: "var(--border-subtle)" }}
          />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" ? (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1 block text-sm font-semibold"
              >
                Full Name
              </label>
              <span
                className="mb-1.5 block text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                At least 2 characters
              </span>
              <input
                id="auth-name"
                name="name"
                type="text"
                required
                minLength={2}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Chen"
                className="sl-input"
              />
              <p className="sl-field-error">
                Please enter at least 2 characters for your name.
              </p>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1 block text-sm font-semibold"
            >
              Email Address
            </label>
            <span
              className="mb-1.5 block text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              Format: you@example.com
            </span>
            <input
              id="auth-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="buyer@seatlock.dev"
              className="sl-input"
            />
            <p className="sl-field-error">
              Enter a valid email address (e.g. you@example.com).
            </p>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1 block text-sm font-semibold"
            >
              Password
            </label>
            <span
              className="mb-1.5 block text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              Minimum 6 characters
            </span>
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              minLength={6}
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="sl-input"
            />
            <p className="sl-field-error">
              Password must be at least 6 characters long.
            </p>
          </div>

          {formError ? (
            <div
              role="alert"
              className="rounded-xl px-3.5 py-2.5 text-sm font-medium"
              style={{
                backgroundColor: "var(--status-crit-soft)",
                color: "var(--status-crit-ink)",
              }}
            >
              {formError}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="sl-btn-primary w-full px-4 py-2.5 text-sm"
          >
            {submitting
              ? "Please wait..."
              : mode === "login"
                ? "Sign In"
                : "Create Account"}
          </button>
        </form>

        <div
          className="mt-4 text-center text-xs"
          style={{ color: "var(--text-secondary)" }}
        >
          {mode === "login" ? (
            <>
              New to SeatLock?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setFormError(null);
                }}
                className="font-semibold underline"
                style={{ color: "var(--brand)" }}
              >
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setFormError(null);
                }}
                className="font-semibold underline"
                style={{ color: "var(--brand)" }}
              >
                Sign in instead
              </button>
            </>
          )}
        </div>
      </ModalDialog>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
