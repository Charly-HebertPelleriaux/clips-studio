import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, TikTok_Sans } from "next/font/google";
import { PRODUCT } from "@/config/product";
import GlobalInteractions from "@/components/layout/GlobalInteractions";
import LanguageBoundary from "@/components/layout/LanguageBoundary";
import { AuthProvider } from "@/state/auth";
import { PREFERENCES_BOOT_SCRIPT } from "@/lib/preferences";
import { PreferencesProvider } from "@/state/preferences";
import { BrandSync } from "@/state/brand";
import { PreferencesSync } from "@/state/preferences-sync";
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
    // Le script de <head> pose le thème, les animations et la langue avant le premier affichage :
    // les attributs de <html> peuvent donc différer de la page préparée (suppressHydrationWarning).
    <html lang="fr" data-theme="dark" className={`${jakarta.variable} ${captions.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFERENCES_BOOT_SCRIPT }} />
      </head>
      <body className="font-sans">
        {/* Clavier et glisser-déposer : règles communes à toutes les pages. */}
        <GlobalInteractions />
        {/* Préférences (langue, thème), compte, puis projet en cours : ils restent en mémoire quand
            on change de page ou de langue. */}
        <PreferencesProvider>
          <AuthProvider>
            {/* Préférences de montage gardées dans le compte. */}
            <PreferencesSync />
            <BrandSync />
            <ProjectProvider>
              <TranscriptProvider>
                <LanguageBoundary>{children}</LanguageBoundary>
              </TranscriptProvider>
            </ProjectProvider>
          </AuthProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
