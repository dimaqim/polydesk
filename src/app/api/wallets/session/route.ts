import { authenticatedSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { sameOrigin } from "@/lib/request-origin";
import { openSession, sealSession } from "@/lib/session-cipher";
import { clobGrant, savedSessionSchema } from "@/domain/saved-session";
import { polymarketEnvironment } from "@/domain/polymarket-environment";
import { createSecureClient, type ApiKeyCreds } from "@polymarket/client";
import { privateKey } from "@polymarket/client/viem";
import { privateKeyToAddress } from "viem/accounts";
import { readOwnerSessionKeys, sessionContext } from "@/lib/trading-authority";
import { z } from "zod";

export const maxDuration = 45;
const headers = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie, Origin",
};
const input = z.object({
  action: z.enum(["save", "restore", "forget"]),
  walletId: z.string().min(1).max(100),
  secret: savedSessionSchema.optional(),
});
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json(
      { error: "Недопустимый источник." },
      { status: 403, headers },
    );
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  try {
    const b = input.parse(await request.json());
    const { data: w } = await auth.client
      .from("wallets")
      .select("*")
      .eq("id", b.walletId)
      .single();
    if (!w || w.archived_at)
      return Response.json(
        { error: "Кошелёк не найден." },
        { status: 404, headers },
      );
    const admin = adminSupabase();
    const rows = () =>
      admin
        .from("trading_session_vault")
        .select("*")
        .eq("workspace_id", w.workspace_id)
        .eq("wallet_id", w.id)
        .eq("user_id", auth.userId);
    const remove = () =>
      admin
        .from("trading_session_vault")
        .delete()
        .eq("workspace_id", w.workspace_id)
        .eq("wallet_id", w.id)
        .eq("user_id", auth.userId);
    if (b.action === "forget") {
      const { error } = await remove();
      if (error) throw error;
      return Response.json({ ok: true }, { headers });
    }
    const context = sessionContext(auth.userId, w);
    let secret = b.secret;
    if (b.action === "restore") {
      const { data: row, error } = await rows().maybeSingle();
      if (error) throw error;
      if (!row) return Response.json({ session: null }, { headers });
      if (
        row.address.toLowerCase() !== w.address.toLowerCase() ||
        row.owner_address.toLowerCase() !== w.signer_address.toLowerCase() ||
        Date.parse(row.valid_until) <= Date.now() + 30000
      ) {
        const { error } = await remove();
        if (error) throw error;
        return Response.json(
          {
            session: null,
            reason:
              "Сохранённый доступ истёк или счёт изменился. Подключите торговлю заново.",
          },
          { headers },
        );
      }
      secret = savedSessionSchema.parse(
        openSession(row.ciphertext, context, process.env.TRADING_VAULT_KEY),
      );
    }
    if (!secret)
      return Response.json(
        { error: "Не указан торговый ключ." },
        { status: 400, headers },
      );
    const { data: proof } = await auth.client
      .from("wallet_connections")
      .select("address,signer_address,wallet_type")
      .eq("workspace_id", w.workspace_id)
      .eq("wallet_id", w.id)
      .maybeSingle();
    if (
      !proof ||
      proof.wallet_type !== 3 ||
      proof.address.toLowerCase() !== w.address.toLowerCase() ||
      proof.signer_address.toLowerCase() !== w.signer_address.toLowerCase()
    )
      return Response.json(
        { error: "Подтвердите владельца Deposit Wallet." },
        { status: 403, headers },
      );
    const signerAddress = privateKeyToAddress(secret.key as `0x${string}`);
    if (signerAddress.toLowerCase() === w.signer_address.toLowerCase())
      return Response.json(
        { error: "Сохранение ключа владельца запрещено." },
        { status: 422, headers },
      );
    // Official SDK checks wallet identity. No transaction or approval is signed here.
    const client = await createSecureClient({
      environment: polymarketEnvironment,
      wallet: w.address,
      signer: privateKey(secret.key as `0x${string}`),
      credentials: secret.credentials as ApiKeyCreds,
      fetch: (url, init) =>
        fetch(url, { ...init, signal: AbortSignal.timeout(12000) }),
    });
    const grant = clobGrant(
      await readOwnerSessionKeys(w, secret.ownerCredentials as ApiKeyCreds),
      signerAddress,
    );
    if (
      client.account.walletType !== 3 ||
      client.account.signerType !== "SESSION_KEY" ||
      !grant
    ) {
      if (b.action === "restore") {
        const { error } = await remove();
        if (error) throw error;
      }
      return Response.json(
        {
          session: null,
          error:
            "Торговое разрешение отозвано или истекло. Подключите его заново.",
        },
        { status: 409, headers },
      );
    }
    if (b.action === "save") {
      // Check that the supplied credentials actually authenticate this scoped signer.
      await client.fetchClosedOnlyMode();
      const { error } = await admin.from("trading_session_vault").upsert({
        workspace_id: w.workspace_id,
        wallet_id: w.id,
        user_id: auth.userId,
        address: w.address,
        owner_address: w.signer_address,
        session_address: grant.address,
        valid_until: new Date(grant.validUntil * 1000).toISOString(),
        ciphertext: sealSession(secret, context, process.env.TRADING_VAULT_KEY),
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      return Response.json({ session: grant }, { headers });
    }
    return Response.json(
      {
        session: grant,
        secret: { key: secret.key, credentials: secret.credentials },
      },
      { headers },
    );
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof z.ZodError
            ? "Неверные параметры торгового доступа."
            : "Не удалось подключить сохранённый торговый доступ. Повторите попытку; новое разрешение пока не создавайте.",
      },
      { status: 502, headers },
    );
  }
}
