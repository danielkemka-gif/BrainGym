"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Eye, EyeOff, RefreshCw, Mail, Lock, AlertCircle, CheckCircle2 } from "lucide-react";
import Link from "next/link";

export function LoginForm({ refCode }: { refCode?: string | null }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isUnconfirmed, setIsUnconfirmed] = useState(false);
  const [isNotFound, setIsNotFound] = useState(false);
  const [isExpiredLink, setIsExpiredLink] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const effectiveRef = refCode || searchParams.get("ref");

  useEffect(() => {
    const errorParam = searchParams.get("error");
    const errorCode = searchParams.get("error_code");
    const errorDesc = searchParams.get("error_description");
    const emailParam = searchParams.get("email");
    if (emailParam) {
      setEmail(emailParam);
    }
    if (errorParam || errorDesc || errorCode) {
      const fullError = (errorDesc || errorCode || errorParam || "").toLowerCase();
      if (fullError.includes("access_denied") || fullError.includes("cancelled")) {
        setError("Google sign-in was cancelled. Tap Continue with Google again or sign in with your email below.");
      } else if (
        fullError.includes("already exists") ||
        fullError.includes("identity_already_exists") ||
        fullError.includes("user already registered")
      ) {
        setError("An account already exists with this email address. Please enter your password below to sign in.");
      } else if (fullError.includes("otp_expired") || fullError.includes("link_expired") || fullError.includes("expired")) {
        setIsExpiredLink(true);
        setError("This sign-in or password reset link has expired. Request a new one.");
      } else if (errorParam === "auth_callback_error") {
        setError("Sign-in link expired or could not be verified. Please try signing in again.");
      } else {
        setError(errorDesc || errorParam || "Authentication could not be completed. Please try again.");
      }
    }
  }, [searchParams]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    setSuccessMsg(null);
    setIsUnconfirmed(false);
    setIsNotFound(false);
    setIsExpiredLink(false);
    setResendMessage(null);
    setLoading(true);

    if (effectiveRef) {
      try {
        document.cookie = `pending_ref=${encodeURIComponent(effectiveRef)}; path=/; max-age=900; SameSite=Lax`;
      } catch {}
    }

    const trimmedEmail = email.trim().toLowerCase();
    const supabase = createClient();

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (authError) {
        const msg = authError.message?.toLowerCase() || "";
        const isNetworkFailure =
          msg.includes("failed to fetch") ||
          msg.includes("networkerror") ||
          msg.includes("enotfound") ||
          msg.includes("fetch failed") ||
          msg.includes("load failed") ||
          (authError as any).status === 0;

        if (isNetworkFailure) {
          setError(
            "We couldn't connect to Akuche. Please check your internet connection."
          );
        } else if (msg.includes("email not confirmed")) {
          setIsUnconfirmed(true);
          setError("Your account has been created. Please check your email to verify your account before signing in.");
        } else if (
          msg.includes("invalid login credentials") ||
          msg.includes("invalid_grant") ||
          msg.includes("invalid_credentials")
        ) {
          setError("Your email or password is incorrect. Please try again.");
        } else if (msg.includes("user not found")) {
          setIsNotFound(true);
          setError("No account found with this email. Would you like to create one?");
        } else if (msg.includes("rate limit") || msg.includes("too many")) {
          setError("Too many sign-in attempts. Please wait a minute before trying again.");
        } else {
          setError("Your email or password is incorrect. Please try again.");
        }
        submittingRef.current = false;
        setLoading(false);
        return;
      }

      if (data?.session?.user) {
        setSuccessMsg("Welcome back to Akuche!");
        // Attribute referral if present
        if (effectiveRef) {
          try {
            await supabase.rpc("attribute_referral", {
              p_user_id: data.session.user.id,
              p_ref: effectiveRef,
            });
          } catch (err) {
            console.error("Failed to attribute referral on login:", err);
          }
        }

        // Check onboarding completion
        const { data: profile } = await supabase
          .from("profiles")
          .select("onboarding_complete")
          .eq("user_id", data.session.user.id)
          .maybeSingle();

        const redirectParam = searchParams.get("redirect");
        const safeRedirect =
          redirectParam && redirectParam.startsWith("/") && !redirectParam.startsWith("//")
            ? redirectParam
            : null;
        const destination =
          safeRedirect || (!profile || !profile.onboarding_complete ? "/onboarding" : "/dashboard");

        // Full navigation ensures fresh Supabase auth cookies are immediately sent on mobile Safari/Chrome
        window.location.assign(destination);
        return;
      }
    } catch (err: any) {
      console.error("Login attempt error:", err);
      const isDnsOrNetwork =
        !navigator.onLine ||
        err?.message?.includes("Failed to fetch") ||
        err?.message?.includes("NetworkError") ||
        err?.message?.includes("ENOTFOUND") ||
        err?.name === "TypeError";

      if (isDnsOrNetwork) {
        setError(
          "We couldn't connect to Akuche. Please check your internet connection."
        );
      } else {
        setError("Your email or password is incorrect. Please try again.");
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    if (!email) return;
    setResending(true);
    setResendMessage(null);

    const supabase = createClient();
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: email.trim().toLowerCase(),
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (resendError) {
        setResendMessage(resendError.message || "Failed to resend link. Please wait a moment.");
      } else {
        setResendMessage("Verification email resent! Please check your inbox and spam folder.");
      }
    } catch {
      setResendMessage("Unable to resend email. Please check your connection.");
    } finally {
      setResending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div className="space-y-1.5">
        <label
          htmlFor="login-email"
          className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
        >
          <Mail className="h-3.5 w-3.5" />
          Email Address
        </label>
        <input
          id="login-email"
          type="email"
          placeholder="name@example.com"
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

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="login-password"
            className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
          >
            <Lock className="h-3.5 w-3.5" />
            Password
          </label>
          <Link
            href="/forgot-password"
            className="text-xs text-primary font-medium hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <div className="relative">
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            autoComplete="current-password"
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

      {successMsg && (
        <div className="rounded-xl bg-emerald-500/10 p-3 sm:p-4 text-xs sm:text-sm text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-2 font-semibold">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-destructive/10 p-3 sm:p-4 text-xs sm:text-sm text-destructive border border-destructive/20 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <p className="flex-1 leading-relaxed">{error}</p>
          </div>
          {error.includes("connect") && (
            <div className="pt-1">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 font-bold text-primary hover:underline text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry connection
              </button>
            </div>
          )}
          {isExpiredLink && (
            <div className="pt-1">
              <Link
                href="/forgot-password"
                className="inline-flex items-center gap-1.5 font-bold text-primary hover:underline text-xs"
              >
                Request a new password reset link →
              </Link>
            </div>
          )}
          {isUnconfirmed && (
            <div className="pt-1">
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resending}
                className="inline-flex items-center gap-1.5 font-bold text-primary hover:underline text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`} />
                {resending ? "Resending..." : "Click here to resend verification email"}
              </button>
            </div>
          )}
          {isNotFound && (
            <div className="pt-1">
              <Link
                href={`/signup?email=${encodeURIComponent(email)}`}
                className="inline-flex items-center gap-1.5 font-bold text-primary hover:underline text-xs"
              >
                Create new free account →
              </Link>
            </div>
          )}
        </div>
      )}

      {resendMessage && (
        <div
          className={`rounded-xl p-3 text-xs border ${
            resendMessage.includes("resent")
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
              : "bg-destructive/10 text-destructive border-destructive/20"
          }`}
        >
          {resendMessage}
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
          "Sign In"
        )}
      </button>
    </form>
  );
}
