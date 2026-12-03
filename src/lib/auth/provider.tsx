"use client";

import { createContext, useContext, useEffect, useState, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import type { SupabaseClient, User } from "@supabase/supabase-js";

interface AuthContextValue {
  user: User | null;
  supabase: SupabaseClient;
  loading: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  supabase: null as unknown as SupabaseClient,
  loading: true,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const supabase = useRef<SupabaseClient>(null as unknown as SupabaseClient);

  if (!supabase.current) {
    supabase.current = createClient();
  }

  useEffect(() => {
    const sb = supabase.current;
    let mounted = true;

    // Safety timeout: ensure loading resolves within 3 seconds even if network is slow or offline
    const timeout = setTimeout(() => {
      if (mounted) setLoading(false);
    }, 3000);

    // 1. Hydrate immediately from persisted local session cookies so installed PWAs stay logged in on reopen
    async function initAuth() {
      let cachedUser: User | null = null;
      try {
        const { data: sessionData } = await sb.auth.getSession();
        cachedUser = sessionData?.session?.user ?? null;
        if (mounted && cachedUser) {
          setUser(cachedUser);
          setLoading(false);
        }
      } catch {
        // Continue to remote check
      }

      // 2. Validate session remotely with Supabase; preserve cached user on transient offline blips
      try {
        const { data, error } = await sb.auth.getUser();
        if (!mounted) return;

        if (data?.user) {
          setUser(data.user);
        } else if (error) {
          const msg = (error.message || "").toLowerCase();
          const isTransientNetwork =
            msg.includes("fetch") ||
            msg.includes("network") ||
            msg.includes("timeout") ||
            msg.includes("enotfound");
          // Only clear user if token is genuinely invalid/expired, NOT during a brief mobile signal drop
          if (!isTransientNetwork) {
            setUser(null);
          }
        } else {
          setUser(null);
        }
      } catch (err) {
        console.warn("Supabase auth unreachable during startup check:", err);
        if (mounted && !cachedUser) {
          setUser(null);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initAuth();

    // 3. Listen for auth state changes (sign-in, sign-out, token refresh, password recovery)
    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setUser(session?.user ?? null);
        setLoading(false);
      }
    });

    // 4. Refresh persisted session automatically when returning to the installed PWA or regaining connection
    const handleResume = () => {
      if (document.visibilityState === "visible") {
        sb.auth
          .getSession()
          .then(({ data }) => {
            if (mounted && data?.session?.user) {
              setUser(data.session.user);
            }
          })
          .catch(() => {});
      }
    };

    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("online", handleResume);

    return () => {
      mounted = false;
      clearTimeout(timeout);
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("online", handleResume);
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, supabase: supabase.current, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
