import Link from "next/link";
import type { ReactNode } from "react";
import { button } from "./button";

/** État vide commun (aucune vidéo ouverte, aucun clip…) : une icône, une phrase, une action. */
export default function EmptyState({
  icon,
  title,
  text,
  href,
  action,
  onAction,
}: {
  icon: ReactNode;
  title: string;
  text?: string;
  href: string;
  action: string;
  onAction?: () => void;
}) {
  return (
    <main className="grid flex-1 place-items-center px-6 py-20">
      <div className="max-w-sm text-center animate-fade-in">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface text-muted">
          {icon}
        </span>
        <h1 className="mt-5 font-display text-xl font-bold tracking-tight">{title}</h1>
        {text && <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>}
        <Link href={href} onClick={onAction} className={button("primary", "lg", "mt-7")}>
          {action}
        </Link>
      </div>
    </main>
  );
}
