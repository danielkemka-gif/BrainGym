"use client";

import { useState, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { Mail, AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import Link from "next/link";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;

    setError(null);
    const trimmedEmail = email.trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    submittingRef.current = true;
    setLoading(true);

    try {
      const supabase = createClient();
      const origin =
        typeof window !== "undefined" && window.location.origin
          ? window.location.origin
          : "https://brain-gym-nsu6.vercel.app";

      // Include both next=/reset-password and type=recovery so PKCE and OTP recovery flows always land on /reset-password
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(
        "/reset-password"
      )}&type=recovery`;

      const { error: authError } = await supabase.auth.resetPasswordForEmail(
        trimmedEmail,
        { redirectTo }
      );

      if (authError) {
        const raw = (authError.message || "").toLowerCase();
        const isNetwork =
          raw.includes("failed to fetch") ||
          raw.includes("network") ||
          raw.includes("enotfound") ||
          raw.includes("load failed") ||
          (authError as any).status === 0;

        if (isNetwork) {
          setError("We couldn't connect to Akuche. Please check your internet connection.");
          return;
        }

        if (raw.includes("rate limit") || raw.includes("too many") || (authError as any).status === 429) {
          setError("Too many recovery requests. Please wait a minute before trying again.");
          return;
        }

        // Security best practice: do NOT reveal whether a specific email address has an account.
        // For non-network/non-rate-limit errors (such as user not found), show the neutral confirmation.
        if (raw.includes("not found") || raw.includes("invalid")) {
          setEmail(trimmedEmail);
          setSent(true);
          return;
        }

        setError(authError.message || "Unable to send recovery link right now. Please try again.");
        return;
      }

      setEmail(trimmedEmail);
      setSent(true);
    } catch (err: any) {
      console.error("Forgot password error:", err);
      const raw = (err?.message || "").toLowerCase();
      const isNetwork =
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        raw.includes("failed to fetch") ||
        raw.includes("network") ||
        raw.includes("enotfound") ||
        err?.name === "TypeError";

      setError(
        isNetwork
          ? "We couldn't connect to Akuche. Please check your internet connection."
          : "Unable to send recovery link right now. Please try again."
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-card p-5 sm:p-6 text-center space-y-4 shadow-sm animate-in fade-in">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-foreground">Check Your Email</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            If an Akuche account exists for <strong className="text-foreground">{email}</strong>, we have sent a secure, time-limited password recovery link.
          </p>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Open the link on this device to choose a new password. If you don&apos;t see it within 2 minutes, check your Spam or Promotions folder.
        </p>

        <div className="pt-2 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              setSent(false);
              setError(null);
            }}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted transition touch-manipulation"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Request Another Recovery Link</span>
          </button>
          <Link
            href="/login"
            className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-sm hover:bg-primary/90 transition"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div className="space-y-1.5">
        <label
          htmlFor="recovery-email"
          className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
        >
          <Mail className="h-3.5 w-3.5" />
          Email Address
        </label>
        <input
          id="recovery-email"
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="flex h-12 w-full rounded-xl border border-border bg-background px-4 py-2 text-base sm:text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
        />
      </div>

      {error && (
        <div className="rounded-xl bg-destructive/10 p-3 sm:p-4 text-xs sm:text-sm text-destructive border border-destructive/20 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <p className="flex-1 leading-relaxed">{error}</p>
          </div>
          {error.includes("connect") && (
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 font-bold text-primary hover:underline text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try again
            </button>
          )}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm sm:text-base font-bold text-primary-foreground transition-all hover:bg-primary/90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 shadow-md shadow-primary/20 touch-manipulation"
      >
        {loading ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          "Send Recovery Link"
        )}
      </button>
    </form>
  );
}
