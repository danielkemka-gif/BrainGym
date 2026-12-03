import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    "https://qxivwyyompzpipfzcufl.supabase.co"
  ).replace(/\/+$/, "");

  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "sb_publishable_2AwU9whNSoohKmLAdq6wtw_VC7Oydiu";

  const hasAdminKey = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      method: "GET",
      headers: {
        apikey: supabaseAnonKey,
      },
      cache: "no-store",
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      return NextResponse.json(
        {
          reachable: false,
          googleEnabled: false,
          emailEnabled: false,
          hasAdminKey,
          status: res.status,
          reason: `Auth server returned HTTP ${res.status}`,
        },
        { status: 200 }
      );
    }

    const settings = await res.json();
    const external = settings?.external || {};

    return NextResponse.json(
      {
        reachable: true,
        googleEnabled: Boolean(external.google),
        emailEnabled: external.email !== false,
        disableSignup: Boolean(settings?.disable_signup),
        mailerAutoconfirm: Boolean(settings?.mailer_autoconfirm),
        hasAdminKey,
      },
      { status: 200 }
    );
  } catch (err: any) {
    const causeCode = err?.cause?.code || err?.code || "";
    const msg = err?.message || "Connection failed";
    const isDns =
      causeCode === "ENOTFOUND" ||
      msg.includes("ENOTFOUND") ||
      msg.includes("getaddrinfo");

    return NextResponse.json(
      {
        reachable: false,
        googleEnabled: false,
        emailEnabled: false,
        hasAdminKey,
        reason: isDns
          ? "supabase_unreachable_dns"
          : err?.name === "AbortError"
            ? "supabase_timeout"
            : "supabase_unreachable",
      },
      { status: 200 }
    );
  }
}
