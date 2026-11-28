import { serverSupabase } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
export async function GET(request: Request) {
  const url = new URL(request.url),
    token = url.searchParams.get("token_hash"),
    type = url.searchParams.get("type");
  if (
    token &&
    [
      "signup",
      "email",
      "recovery",
      "invite",
      "magiclink",
      "email_change",
    ].includes(type ?? "")
  ) {
    const { error } = await (
      await serverSupabase()
    ).auth.verifyOtp({ token_hash: token, type: type as EmailOtpType });
    if (!error)
      return NextResponse.redirect(
        new URL(type === "recovery" ? "/login?mode=recovery" : "/", url.origin),
      );
  }
  return NextResponse.redirect(
    new URL("/login?error=confirmation", url.origin),
  );
}
