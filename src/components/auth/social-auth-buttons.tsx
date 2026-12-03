"use client";

import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { getSiteUrl } from "@/lib/site-url";
import { AlertCircle, ExternalLink } from "lucide-react";

function GoogleIcon() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

function detectInAppBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|TikTok|BytedanceWebview|Twitter|LinkedInApp|; wv\)/i.test(
    ua
  );
}

export function SocialAuthButtons({
  redirectTo,
  refCode,
}: {
  redirectTo?: string;
  refCode?: string | null;
}) {
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);

  useEffect(() => {
    setIsInAppBrowser(detectInAppBrowser());
  }, []);

  async function handleOAuth(provider: "google") {
    setError(null);
    setLoading((prev) => ({ ...prev, [provider]: true }));

    try {
      // 1. Guard against embedded in-app WebViews (WhatsApp/Instagram/Facebook) where Google blocks OAuth
      if (detectInAppBrowser()) {
        setError(
          "Google sign-in is blocked inside in-app browsers (like WhatsApp or Instagram). Tap the browser menu (⋮ or ⋯) and choose \"Open in Chrome\" or \"Open in Safari\", or use Email sign-in below."
        );
        setLoading((prev) => ({ ...prev, [provider]: false }));
        return;
      }

      // 2. Fast preflight health check so smartphone users are never sent to a dead browser error page
      try {
        const statusRes = await fetch("/api/auth/status", { cache: "no-store" });
        if (statusRes.ok) {
          const statusData = await statusRes.json();
          if (statusData.reachable === false) {
            setError(
              "Akuche's authentication server is temporarily offline or waking up. Please try again in a moment, or contact support if this persists."
            );
            setLoading((prev) => ({ ...prev, [provider]: false }));
            return;
          }
          if (statusData.reachable === true && statusData.googleEnabled === false) {
            setError(
              "Google sign-in is currently being enabled on our server. Please use Email sign-in below for immediate access."
            );
            setLoading((prev) => ({ ...prev, [provider]: false }));
            return;
          }
        }
      } catch {
        // Non-blocking: proceed to OAuth if local preflight fails
      }

      if (refCode) {
        try {
          document.cookie = `pending_ref=${encodeURIComponent(refCode)}; path=/; max-age=900; SameSite=Lax`;
        } catch {
          // ignore cookie failures
        }
      }

      const supabase = createClient();
      const browserOrigin =
        typeof window !== "undefined" && window.location.origin
          ? window.location.origin
          : getSiteUrl();

      // Ensure the OAuth redirect ALWAYS targets /auth/callback so the server exchanges the code for a session cookie
      let oauthCallback = `${browserOrigin}/auth/callback`;
      if (redirectTo && typeof redirectTo === "string") {
        if (redirectTo.startsWith("/") && !redirectTo.startsWith("//")) {
          oauthCallback = `${browserOrigin}/auth/callback?next=${encodeURIComponent(redirectTo)}`;
        } else if (redirectTo.startsWith("http")) {
          try {
            const parsed = new URL(redirectTo);
            oauthCallback = `${browserOrigin}/auth/callback?next=${encodeURIComponent(parsed.pathname + parsed.search)}`;
          } catch {
            // keep standard /auth/callback
          }
        }
      }

      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: oauthCallback,
          skipBrowserRedirect: true,
          queryParams: {
            access_type: "offline",
            prompt: "select_account",
          },
        },
      });

      if (oauthError) {
        console.error(`${provider} OAuth error:`, oauthError);
        const rawMsg = oauthError?.message?.toLowerCase() || "";
        let message = "Google sign-in could not be completed. Please try again or use email below.";
        if (rawMsg.includes("provider is not enabled")) {
          message =
            "Google sign-in is currently being enabled on our authentication server. In the meantime, you can sign in instantly using email below.";
        } else if (rawMsg.includes("access_denied") || rawMsg.includes("cancelled")) {
          message = "Google sign-in was cancelled. Tap Continue with Google again to proceed.";
        } else if (oauthError?.message) {
          message = oauthError.message;
        }
        setError(message);
        setLoading((prev) => ({ ...prev, [provider]: false }));
        return;
      }

      if (data?.url) {
        window.location.assign(data.url);
        return;
      }

      setError("Could not start Google sign-in. Please try again or use email below.");
      setLoading((prev) => ({ ...prev, [provider]: false }));
    } catch (err: any) {
      console.error(`Unexpected ${provider} OAuth error:`, err);
      const isDnsOrNetwork =
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        err?.message?.includes("Failed to fetch") ||
        err?.message?.includes("NetworkError") ||
        err?.message?.includes("ENOTFOUND") ||
        err?.name === "TypeError";

      const message = isDnsOrNetwork
        ? "We're having trouble connecting to Akuche right now. Your internet connection or our service may be temporarily unavailable. Please try again shortly."
        : err?.message || err?.error_description || "Connection error. Please try again.";

      setError(message);
      setLoading((prev) => ({ ...prev, [provider]: false }));
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {isInAppBrowser && !error && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-700 dark:text-amber-300 leading-relaxed flex items-start gap-2">
          <ExternalLink className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            For 1-tap Google sign-in, open this page in <strong>Chrome</strong> or{" "}
            <strong>Safari</strong> (tap the ⋮ or ⋯ menu above).
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-destructive/10 border border-destructive/20 p-3 sm:p-4 text-xs sm:text-sm text-destructive leading-relaxed flex items-start gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <p className="flex-1">{error}</p>
        </div>
      )}

      {/* Primary 1-Tap Google Button */}
      <button
        type="button"
        onClick={() => handleOAuth("google")}
        disabled={loading["google"]}
        className="relative inline-flex h-13 sm:h-14 w-full items-center justify-center gap-3 rounded-2xl border-2 border-emerald-500/40 bg-card hover:bg-muted/80 text-foreground px-4 text-sm sm:text-base font-bold shadow-sm transition-all hover:border-emerald-500 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 touch-manipulation"
      >
        <span className="absolute -top-2.5 right-4 rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-white shadow-xs">
          FAST &amp; 1-TAP
        </span>
        {loading["google"] ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
        ) : (
          <GoogleIcon />
        )}
        <span>Continue with Google</span>
      </button>
      <p className="text-[11px] text-center text-muted-foreground">
        Fast, secure 1-tap sign-in with your Gmail or Google account
      </p>
    </div>
  );
}
