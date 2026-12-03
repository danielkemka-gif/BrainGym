"use client";

import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Eye, EyeOff, Lock, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";
import Link from "next/link";

export function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [linkExpired, setLinkExpired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    const supabase = createClient();

    async function verifyRecoveryState() {
      // 1. Check query parameters for explicit expired/failed recovery redirect
      const errParam = (searchParams.get("error") || "").toLowerCase();
      const errCode = (searchParams.get("error_code") || "").toLowerCase();
      const errDesc = (searchParams.get("error_description") || "").toLowerCase();

      // 2. Check URL hash fragment (Supabase sometimes passes #error=access_denied&error_code=otp_expired)
      let hashError = "";
      if (typeof window !== "undefined" && window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        hashError = (
          hashParams.get("error_code") ||
          hashParams.get("error") ||
          hashParams.get("error_description") ||
          ""
        ).toLowerCase();
      }

      if (
        errParam === "link_expired" ||
        errCode.includes("otp_expired") ||
        errDesc.includes("expired") ||
        errDesc.includes("invalid") ||
        hashError.includes("expired") ||
        hashError.includes("access_denied")
      ) {
        if (mounted) {
          setLinkExpired(true);
          setCheckingSession(false);
        }
        return;
      }

      // 3. Check if Supabase established a recovery session
      try {
        const { data } = await supabase.auth.getSession();
        if (mounted) {
          if (!data?.session) {
            setLinkExpired(true);
          }
          setCheckingSession(false);
        }
      } catch {
        if (mounted) {
          setCheckingSession(false);
        }
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        setLinkExpired(false);
        setCheckingSession(false);
      }
    });

    verifyRecoveryState();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [searchParams]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    if (password.length < 8) {
      setError("New password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match. Please re-enter your new password.");
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    const supabase = createClient();

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });

      if (updateError) {
        const raw = (updateError.message || "").toLowerCase();
        const isNetwork =
          raw.includes("failed to fetch") ||
          raw.includes("network") ||
          raw.includes("enotfound") ||
          raw.includes("load failed") ||
          (updateError as any).status === 0;

        if (isNetwork) {
          setError("We couldn't connect to Akuche. Please check your internet connection.");
          return;
        }

        if (
          raw.includes("session missing") ||
          raw.includes("expired") ||
          raw.includes("invalid") ||
          raw.includes("not authenticated")
        ) {
          setLinkExpired(true);
          return;
        }

        if (raw.includes("same password") || raw.includes("different from the old")) {
          setError("Please choose a new password that is different from your previous password.");
          return;
        }

        setError(updateError.message || "Unable to update your password. Please try again.");
        return;
      }

      setSuccess(true);
    } catch (err: any) {
      console.error("Password reset error:", err);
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
          : "An unexpected error occurred. Please try again."
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3">
        <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="text-sm text-muted-foreground">Verifying your recovery link...</p>
      </div>
    );
  }

  if (linkExpired) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-card p-5 sm:p-6 text-center space-y-4 shadow-sm animate-in fade-in">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <AlertCircle className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-foreground">Recovery Link Expired</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            This password reset link has expired. Request a new one.
          </p>
        </div>
        <div className="pt-2 space-y-2.5">
          <Link
            href="/forgot-password"
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm hover:bg-primary/90 transition"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Request New Recovery Link</span>
          </Link>
          <Link
            href="/login"
            className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted transition"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-card p-5 sm:p-6 text-center space-y-4 shadow-sm animate-in fade-in">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-foreground">Password Updated</h2>
          <p className="text-sm text-muted-foreground">
            Your password has been updated successfully.
          </p>
        </div>
        <div className="pt-2 space-y-2.5">
          <button
            type="button"
            onClick={() => window.location.assign("/dashboard")}
            className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm hover:bg-primary/90 transition touch-manipulation"
          >
            Continue to Dashboard
          </button>
          <Link
            href="/login"
            className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted transition"
          >
            Sign In with New Password
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div className="space-y-1.5">
        <label
          htmlFor="new-password"
          className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
        >
          <Lock className="h-3.5 w-3.5" />
          New Password (min 8 characters)
        </label>
        <div className="relative">
          <input
            id="new-password"
            type={showPassword ? "text" : "password"}
            placeholder="Enter your new password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className="flex h-12 w-full rounded-xl border border-border bg-background px-4 py-2 pr-11 text-base sm:text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
            tabIndex={-1}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="confirm-new-password"
          className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Confirm New Password
        </label>
        <div className="relative">
          <input
            id="confirm-new-password"
            type={showConfirmPassword ? "text" : "password"}
            placeholder="Re-enter your new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className={`flex h-12 w-full rounded-xl border bg-background px-4 py-2 pr-11 text-base sm:text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
              confirmPassword && password !== confirmPassword
                ? "border-destructive/60 focus-visible:ring-destructive"
                : "border-border"
            }`}
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
            tabIndex={-1}
            aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
          >
            {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {confirmPassword && password !== confirmPassword && (
          <p className="text-[11px] text-destructive">Passwords do not match</p>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-destructive/10 p-3 sm:p-4 text-xs sm:text-sm text-destructive border border-destructive/20 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <p className="flex-1 leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      <button
        type="submit"
        disabled={loading || (!!confirmPassword && password !== confirmPassword)}
        className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm sm:text-base font-bold text-primary-foreground transition-all hover:bg-primary/90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 shadow-md shadow-primary/20 touch-manipulation"
      >
        {loading ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          "Update Password"
        )}
      </button>
    </form>
  );
}
