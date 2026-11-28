import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseConfig } from "./config";
/** Never import this module from client code. Never expose the secret as NEXT_PUBLIC_. */
export function adminSupabase() {
  const { url } = supabaseConfig();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Серверное подключение Supabase не настроено.");
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
