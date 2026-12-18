import { notFound } from "next/navigation";
const sections = [
  "wallets",
  "accounts",
  "trade",
  "orders",
  "positions",
  "funding",
  "activity",
  "settings",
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
  if (!sections.includes(section)) notFound();
  return null;
}
