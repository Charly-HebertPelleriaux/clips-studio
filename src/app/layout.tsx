import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { PRODUCT } from "@/config/product";
import { AuthProvider } from "@/state/auth";
import { ProjectProvider } from "@/state/project";
import { TranscriptProvider } from "@/state/transcript";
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

/** Couleur de la barre du navigateur sur mobile : celle du fond de l'application. */
export const viewport: Viewport = { themeColor: "#121214" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={jakarta.variable}>
      <body className="font-sans">
        {/* Compte, puis projet en cours : ils restent en mémoire quand on change de page. */}
        <AuthProvider>
          <ProjectProvider>
            <TranscriptProvider>{children}</TranscriptProvider>
          </ProjectProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
