import { authenticatedSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { sameOrigin } from "@/lib/request-origin";
import { issueProof, verifyProof } from "@/lib/wallet-proof";
import { ownerWalletType, walletTypeName } from "@/domain/wallet-identity";
import { polygonClient } from "@/lib/polygon";
import { createPublicClient } from "@polymarket/client";
import { z } from "zod";
import type { Address, Hex } from "viem";
export const maxDuration = 45;
const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({
  walletId: z.string().min(1).max(100),
  action: z.enum(["challenge", "verify"]),
  token: z.string().max(4000).optional(),
  signature: z
    .string()
    .regex(/^0x[0-9a-fA-F]{130}$/)
    .optional(),
});
export async function GET(request: Request) {
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  const walletId = new URL(request.url).searchParams.get("walletId");
  const { data: w } = await auth.client
    .from("wallets")
    .select("*")
    .eq("id", walletId)
    .single();
  if (!w || w.archived_at)
    return Response.json(
      {
        error: "Подключение удалено. Восстановите его во вкладке «Удалённые».",
      },
      { status: 404, headers },
    );
  try {
    const type = w.signer_address
      ? ownerWalletType(w.signer_address as Address, w.address)
      : undefined;
    const { data: proof, error } = await auth.client
      .from("wallet_connections")
      .select("*")
      .eq("wallet_id", w.id)
      .eq("workspace_id", w.workspace_id)
      .maybeSingle();
    if (error) throw error;
    const verified = Boolean(
      proof &&
      proof.address.toLowerCase() === w.address.toLowerCase() &&
      proof.signer_address.toLowerCase() === w.signer_address.toLowerCase(),
    );
    const deployed =
      type !== undefined &&
      Boolean(await polygonClient().getCode({ address: w.address as Address }));
    const approvals = deployed
      ? await createPublicClient({
          fetch: (u, i) =>
            fetch(u, { ...i, signal: AbortSignal.timeout(12000) }),
        }).fetchTradingApprovalsState({ user: w.address })
      : null;
    return Response.json(
      {
        verified,
        deployed,
        walletType: type ?? null,
        walletTypeName:
          type === undefined ? "Не привязан" : walletTypeName(type),
        approved: approvals?.isFullyApproved ?? false,
        missing: approvals
          ? {
              erc20: approvals.missing.erc20.map((approval) => ({
                ...approval,
                // The official SDK returns bigint allowances. Preserve their
                // precision as decimal strings at the HTTP JSON boundary.
                amount: approval.amount.toString(),
              })),
              erc1155: approvals.missing.erc1155,
            }
          : null,
        reason:
          type === undefined
            ? "Укажите торговый адрес из профиля Polymarket, принадлежащий этому подписанту. Адрес MetaMask и адрес моста не подходят."
            : null,
      },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Не удалось проверить счёт в Polymarket. Повторите проверку." },
      { status: 502, headers },
    );
  }
}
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
    const b = schema.parse(await request.json());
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
    const type = ownerWalletType(w.signer_address as Address, w.address);
    if (type === undefined)
      return Response.json(
        {
          error:
            "Этот торговый адрес не принадлежит выбранному подписанту. Скопируйте адрес из профиля Polymarket.",
        },
        { status: 422, headers },
      );
    const expected = {
      user: auth.userId,
      id: w.id,
      wallet: w.address,
      signer: w.signer_address,
      origin: new URL(request.headers.get("origin")!).origin,
    };
    if (b.action === "challenge")
      return Response.json(issueProof(expected), { headers });
    if (
      !b.token ||
      !b.signature ||
      !(await verifyProof(b.token, b.signature as Hex, expected))
    )
      return Response.json(
        {
          error: "Подпись недействительна или истекла. Повторите подключение.",
        },
        { status: 422, headers },
      );
    if (!(await polygonClient().getCode({ address: w.address as Address })))
      return Response.json(
        {
          error: "Счёт ещё не развёрнут. Завершите подключение на Polymarket.",
        },
        { status: 422, headers },
      );
    const { error } = await adminSupabase().from("wallet_connections").upsert({
      workspace_id: w.workspace_id,
      wallet_id: w.id,
      address: w.address,
      signer_address: w.signer_address,
      wallet_type: type,
      verified_at: new Date().toISOString(),
    });
    if (error) throw error;
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json(
      {
        error:
          "Не удалось подтвердить счёт. Проверьте адрес и повторите попытку.",
      },
      { status: 400, headers },
    );
  }
}
