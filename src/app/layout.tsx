import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, TikTok_Sans } from "next/font/google";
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

/**
 * Police des sous-titres et de l'accroche (dessinés sur la vidéo) : TikTok Sans, libre (licence OFL),
 * celle que les utilisateurs de TikTok voient dans l'application. Chargée seulement quand on dessine.
 */
const captions = TikTok_Sans({
  subsets: ["latin"],
  variable: "--font-captions",
  display: "swap",
  preload: false,
  // Next.js ne connaît pas les mesures de cette police pour fabriquer une police de secours
  // ajustée (avertissement « Failed to find font override values for font `TikTok Sans` ») :
  // inutile ici, car elle sert seulement à dessiner sur la vidéo, une fois chargée.
  // `adjustFontFallback: false` suffit avec webpack ; Turbopack (next dev) cherche ces mesures
  // dès qu'aucune police de secours n'est donnée : on la donne donc nous-mêmes.
  adjustFontFallback: false,
  fallback: ["system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: `${PRODUCT.name} — ${PRODUCT.tagline}`,
  description: PRODUCT.description,
};

/** Couleur de la barre du navigateur sur mobile : celle du fond de l'application. */
export const viewport: Viewport = { themeColor: "#121214" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${jakarta.variable} ${captions.variable}`}>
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
