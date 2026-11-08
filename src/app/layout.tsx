import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { PRODUCT } from "@/config/product";
import { ProjectProvider } from "@/state/project";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${PRODUCT.name} — ${PRODUCT.tagline}`,
  description: PRODUCT.description,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={jakarta.variable}>
      <body className="font-sans">
        {/* Le projet en cours reste en mémoire quand on change de page. */}
        <ProjectProvider>{children}</ProjectProvider>
      </body>
    </html>
  );
}
