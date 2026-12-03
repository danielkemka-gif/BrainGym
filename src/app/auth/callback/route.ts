import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getSiteUrl } from "@/lib/site-url";

const FALLBACK_SUPABASE_URL = "https://qxivwyyompzpipfzcufl.supabase.co";
const FALLBACK_SUPABASE_ANON_KEY = "sb_publishable_2AwU9whNSoohKmLAdq6wtw_VC7Oydiu";

function getSupabasePublicConfig() {
  return {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || FALLBACK_SUPABASE_URL,
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || FALLBACK_SUPABASE_ANON_KEY,
  };
}

function resolveRequestOrigin(request: NextRequest, fallbackOrigin: string): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost && process.env.NODE_ENV === "production") {
    return `${forwardedProto}://${forwardedHost}`;
  }
  if (fallbackOrigin && fallbackOrigin.startsWith("http")) {
    return fallbackOrigin;
  }
  return getSiteUrl();
}

async function createServiceClient() {
  const { supabaseUrl } = getSupabasePublicConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;

  const cookieStore = await cookies();
  return createServerClient(supabaseUrl, serviceKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll() {},
    },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams, origin } = new URL(request.url);
    const code = searchParams.get("code");
    const token_hash = searchParams.get("token_hash");
    const type = searchParams.get("type") as EmailOtpType | null;
    const next = searchParams.get("next");
    const errorParam = searchParams.get("error");
    const errorCode = searchParams.get("error_code");
    const errorDesc = searchParams.get("error_description");
    const pendingRef = request.cookies.get("pending_ref")?.value ?? null;
    const refCode =
      searchParams.get("ref") ??
      (pendingRef ? decodeURIComponent(pendingRef) : null);

    const safeOrigin = resolveRequestOrigin(request, origin);
    const isRecoveryFlow = type === "recovery" || next === "/reset-password";

    // If OAuth provider or Supabase explicitly returned an error (e.g. access_denied or otp_expired)
    if (errorParam || errorDesc || errorCode) {
      if (isRecoveryFlow) {
        const failResponse = NextResponse.redirect(`${safeOrigin}/reset-password?error=link_expired`);
        failResponse.cookies.set("pending_ref", "", { path: "/", maxAge: 0 });
        return failResponse;
      }
      const failParams = new URLSearchParams();
      if (errorParam) failParams.set("error", errorParam);
      if (errorCode) failParams.set("error_code", errorCode);
      if (errorDesc) failParams.set("error_description", errorDesc);
      const failResponse = NextResponse.redirect(`${safeOrigin}/login?${failParams.toString()}`);
      failResponse.cookies.set("pending_ref", "", { path: "/", maxAge: 0 });
      return failResponse;
    }

    // Prepare cookie collection to synchronize onto the redirect response
    const cookiesToSetOnRedirect: { name: string; value: string; options: CookieOptions }[] = [];
    const { supabaseUrl, supabaseAnonKey } = getSupabasePublicConfig();

    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          cookiesToSet.forEach((cookieItem) =>
            cookiesToSetOnRedirect.push(cookieItem)
          );
        },
      },
    });

    let authSuccess = false;
    let failureDetail = "";

    // 1. Verify OTP token_hash (Email signup confirmation, magic links, recovery)
    if (token_hash && type) {
      const { error } = await supabase.auth.verifyOtp({
        type,
        token_hash,
      });
      if (!error) {
        authSuccess = true;
      } else {
        console.error("verifyOtp error:", error);
        failureDetail = error.message || "otp_verification_failed";
      }
    }

    // 2. Exchange PKCE / OAuth authorization code for session
    if (!authSuccess && code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        authSuccess = true;
      } else {
        console.error("exchangeCodeForSession error:", error);
        failureDetail = error.message || "code_exchange_failed";
      }
    }

    if (authSuccess) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        // Attribute referral if present
        const ref = refCode || user.user_metadata?.ref_code;
        if (ref) {
          try {
            const admin = await createServiceClient();
            if (admin) {
              await admin.rpc("attribute_referral", {
                p_user_id: user.id,
                p_ref: ref,
              });
            }
          } catch (err) {
            console.error("Failed to attribute referral in callback:", err);
          }
        }

        // Check or initialize profile safely with upsert (never overwrite existing profile data!)
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, onboarding_complete")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!profile) {
          const displayName =
            user.user_metadata?.full_name ||
            user.user_metadata?.name ||
            user.email?.split("@")[0] ||
            "User";
          try {
            await supabase.from("profiles").upsert(
              {
                user_id: user.id,
                name: displayName,
                onboarding_complete: false,
              },
              { onConflict: "user_id" }
            );
          } catch (profileErr) {
            console.warn("Non-fatal profile upsert warning in callback:", profileErr);
          }
        }

        // Determine destination target
        let targetPath = "/dashboard";
        if (isRecoveryFlow) {
          targetPath = "/reset-password";
        } else if (next && next.startsWith("/") && !next.startsWith("//")) {
          targetPath = next;
        } else if (!profile || !profile.onboarding_complete) {
          targetPath = "/onboarding";
        }

        const redirectResponse = NextResponse.redirect(`${safeOrigin}${targetPath}`);
        cookiesToSetOnRedirect.forEach(({ name, value, options }) => {
          redirectResponse.cookies.set(name, value, options);
        });
        redirectResponse.cookies.set("pending_ref", "", { path: "/", maxAge: 0 });
        return redirectResponse;
      }
    }

    // Auth verification failed or no code/token provided
    if (isRecoveryFlow) {
      const failResponse = NextResponse.redirect(`${safeOrigin}/reset-password?error=link_expired`);
      failResponse.cookies.set("pending_ref", "", { path: "/", maxAge: 0 });
      return failResponse;
    }

    const failParams = new URLSearchParams();
    failParams.set("error", "auth_callback_error");
    if (failureDetail) {
      failParams.set("error_description", failureDetail);
    }
    const failResponse = NextResponse.redirect(`${safeOrigin}/login?${failParams.toString()}`);
    failResponse.cookies.set("pending_ref", "", { path: "/", maxAge: 0 });
    return failResponse;
  } catch (err: any) {
    console.error("Auth callback unexpected error:", err);
    const safeOrigin = getSiteUrl();
    const detail = err?.message ? `&error_description=${encodeURIComponent(err.message)}` : "";
    return NextResponse.redirect(`${safeOrigin}/login?error=auth_callback_error${detail}`);
  }
}
