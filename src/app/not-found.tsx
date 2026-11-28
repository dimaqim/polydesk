import { ru } from "@/lib/locale";
import Link from "next/link";
export default function NotFound() {
  return (
    <main className="not-found">
      <h1>{ru("Workspace not found")}</h1>
      <p>{ru("Return to your trading overview.")}</p>
      <Link className="button primary" href="/">
        {ru("Open overview")}
      </Link>
    </main>
  );
}
