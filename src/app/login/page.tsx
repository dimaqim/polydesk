"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { safeRedirect } from "@/lib/safe-redirect";
import { browserSupabase } from "@/lib/supabase/client";
import { Button, Input, Field, ErrorMessage } from "@/components/ui";
export default function Login() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [mode, setMode] = useState<"login" | "register" | "reset" | "recovery">(
    "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("mode") === "recovery")
      setMode("recovery");
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const client = browserSupabase();
      const recovery = mode === "recovery";
      if (recovery) {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        router.replace("/");
        router.refresh();
        return;
      }
      if (mode === "register") {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${location.origin}/auth/callback` },
        });
        if (error) throw error;
        if (!data.session) {
          setMessage(
            "Подтвердите адрес по ссылке в письме, затем войдите в аккаунт.",
          );
          return;
        }
      } else if (mode === "reset") {
        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent("/login?mode=recovery")}`,
        });
        if (error) throw error;
        setMessage(
          "Если аккаунт существует, письмо для восстановления отправлено.",
        );
        return;
      } else {
        const { error } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      }
      const next =
        new URLSearchParams(window.location.search).get("next") ?? "/";
      router.replace(safeRedirect(next));
      router.refresh();
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(
        code === "invalid_credentials"
          ? "Неверный адрес электронной почты или пароль."
          : code === "email_not_confirmed"
            ? "Сначала подтвердите электронную почту."
            : code === "user_already_exists"
              ? "Аккаунт уже существует. Войдите или восстановите пароль."
              : code === "over_email_send_rate_limit"
                ? "Слишком много писем. Подождите немного и повторите."
                : "Не удалось выполнить запрос. Проверьте данные и повторите попытку.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <div className="auth-brand">
        PolyDesk<span>Торговое пространство</span>
      </div>
      <button
        className="icon-button auth-theme"
        aria-label="Переключить тему"
        onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      >
        <Sun size={18} className="theme-sun" />
        <Moon size={18} className="theme-moon" />
      </button>
      <section className="panel auth-panel">
        <div className="auth-symbol">
          <ShieldCheck size={26} />
        </div>
        <h1>
          {mode === "register"
            ? "Ваше рабочее пространство"
            : mode === "reset"
              ? "Восстановление доступа"
              : "Вход в PolyDesk"}
        </h1>
        <p>Кошельки, рынки и настройки вашего аккаунта.</p>
        <form onSubmit={submit}>
          {mode !== "recovery" && (
            <Field label="Электронная почта">
              <Input
                type="email"
                value={email}
                autoComplete="email"
                required
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          )}
          {mode !== "reset" && (
            <Field label="Пароль">
              <Input
                type="password"
                value={password}
                autoComplete={
                  mode === "register" ? "new-password" : "current-password"
                }
                minLength={10}
                maxLength={128}
                required
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          )}
          <ErrorMessage>{error}</ErrorMessage>
          {message && (
            <p className="auth-message" role="status">
              {message}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy
              ? "Подождите…"
              : mode === "register"
                ? "Создать аккаунт"
                : mode === "reset"
                  ? "Восстановить доступ"
                  : mode === "recovery"
                    ? "Сохранить пароль"
                    : "Войти"}
            <ArrowRight size={16} />
          </Button>
        </form>
        <div className="auth-links">
          <button
            onClick={() => {
              setMode(mode === "register" ? "login" : "register");
              setMessage("");
              setError("");
            }}
          >
            {mode === "register"
              ? "Уже есть аккаунт? Войти"
              : "Создать аккаунт"}
          </button>
          <button
            onClick={() => {
              setMode("reset");
              setMessage("");
              setError("");
            }}
          >
            Забыли пароль?
          </button>
        </div>
      </section>
    </main>
  );
}
