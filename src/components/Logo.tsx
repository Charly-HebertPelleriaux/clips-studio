import Link from "next/link";
import { PRODUCT } from "@/config/product";

/** Logo provisoire : une pastille + le nom défini dans src/config/product.ts. */
export default function Logo({
  small = false,
  tone = "light",
  suffix,
}: {
  small?: boolean;
  /** "light" sur fond clair (accueil), "dark" sur fond sombre (studio). */
  tone?: "light" | "dark";
  /** Petit libellé après le nom, ex. « Studio ». */
  suffix?: string;
}) {
  const badge =
    tone === "light" ? "bg-ink text-paper" : "bg-white text-ink";
  return (
    <Link href="/" className="flex items-center gap-2 font-display font-extrabold tracking-tight">
      <span
        aria-hidden="true"
        className={`grid place-items-center rounded-lg ${badge} ${small ? "h-6 w-6 text-[10px]" : "h-8 w-8 text-xs"}`}
      >
        ▶
      </span>
      <span className={small ? "text-base" : "text-lg"}>
        {PRODUCT.name}
        <span className="text-accent">.</span>
      </span>
      {suffix && <span className="text-xs font-medium opacity-60">{suffix}</span>}
    </Link>
  );
}
