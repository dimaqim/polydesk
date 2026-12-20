import { notFound, redirect } from "next/navigation";
const sections = [
  "wallets",
  "accounts",
  "trade",
  "orders",
  "positions",
  "funding",
  "activity",
];
export function generateStaticParams() {
  return sections.map((section) => ({ section }));
}
export default async function Section({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (section === "settings") redirect("/");
  if (!sections.includes(section)) notFound();
  if (section === "orders") redirect("/positions");
  if (section === "activity") redirect("/positions#journal");
  return null;
}
