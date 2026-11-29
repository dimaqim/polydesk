import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { verifyMessage, type Address, type Hex } from "viem";
type Proof = {
  user: string;
  id: string;
  wallet: string;
  signer: string;
  origin: string;
  nonce: string;
  exp: number;
};
function mac(value: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw Error("Сервер не настроен.");
  return createHmac("sha256", secret)
    .update("polydesk-owner-proof-v1:" + value)
    .digest("base64url");
}
export function proofMessage(p: Proof) {
  return `PolyDesk: подтвердить владение торговым счётом\nСайт: ${p.origin}\nАккаунт PolyDesk: ${p.user}\nПодписант: ${p.signer}\nТорговый адрес: ${p.wallet}\nИдентификатор: ${p.id}\nКод: ${p.nonce}\nДействует до: ${new Date(p.exp).toISOString()}\nЭта подпись не разрешает переводы или торговые операции.`;
}
export function issueProof(values: Omit<Proof, "nonce" | "exp">) {
  const p = { ...values, nonce: randomUUID(), exp: Date.now() + 300000 };
  const body = Buffer.from(JSON.stringify(p)).toString("base64url");
  return { token: `${body}.${mac(body)}`, message: proofMessage(p) };
}
export async function verifyProof(
  token: string,
  signature: Hex,
  expected: Omit<Proof, "nonce" | "exp">,
) {
  const [body, sig, extra] = token.split(".");
  if (
    !body ||
    !sig ||
    extra ||
    sig.length !== mac(body).length ||
    !timingSafeEqual(Buffer.from(sig), Buffer.from(mac(body)))
  )
    return false;
  const p = JSON.parse(Buffer.from(body, "base64url").toString()) as Proof;
  if (
    p.exp < Date.now() ||
    p.exp > Date.now() + 300000 ||
    Object.entries(expected).some(([k, v]) => p[k as keyof Proof] !== v)
  )
    return false;
  return verifyMessage({
    address: p.signer as Address,
    message: proofMessage(p),
    signature,
  });
}
