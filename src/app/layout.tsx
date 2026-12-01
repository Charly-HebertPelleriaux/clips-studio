import type { Metadata, Viewport } from "next";
import { Anton, Archivo_Black, Bebas_Neue, Bricolage_Grotesque, Inter, Luckiest_Guy, Montserrat, Plus_Jakarta_Sans, Poppins, Source_Serif_4, TikTok_Sans } from "next/font/google";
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

/** Titres (font-display) : Bricolage Grotesque, libre (OFL). */
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
  display: "swap",
});

/** Accent éditorial (font-editorial) : Source Serif 4 italique, quelques mots du titre de l'accueil. */
const serif = Source_Serif_4({
  subsets: ["latin"],
  weight: "400",
  style: "italic",
  variable: "--font-serif",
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

/**
 * Polices du Brand Kit (lib/brand/kit.ts › BRAND_FONTS), libres (OFL, Apache pour Luckiest Guy) et
 * servies par le site : elles marchent toujours à l'export. Rien n'est téléchargé tant qu'une
 * identité ne les utilise pas (`preload: false`). Une seule graisse chacune : celle dessinée.
 */
// (Options écrites en entier pour chaque police : Next.js les lit avant l'exécution du code.)
const montserrat = Montserrat({ subsets: ["latin"], weight: "800", variable: "--font-brand-montserrat", display: "swap", preload: false, adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });
const poppins = Poppins({ subsets: ["latin"], weight: "800", variable: "--font-brand-poppins", display: "swap", preload: false, adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });
const inter = Inter({ subsets: ["latin"], weight: "800", variable: "--font-brand-inter", display: "swap", preload: false, adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });
const bebas = Bebas_Neue({ subsets: ["latin"], weight: "400", variable: "--font-brand-bebas", display: "swap", preload: false, adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });
const anton = Anton({ subsets: ["latin"], weight: "400", variable: "--font-brand-anton", display: "swap", preload: false, adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });
const archivo = Archivo_Black({ subsets: ["latin"], weight: "400", variable: "--font-brand-archivo", display: "swap", preload: false, adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });
const luckiest = Luckiest_Guy({ subsets: ["latin"], weight: "400", variable: "--font-brand-luckiest", display: "swap", preload: false, adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });
const brandFonts = [montserrat, poppins, inter, bebas, anton, archivo, luckiest].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  metadataBase: new URL(PRODUCT.url),
  // Les pages filles donnent seulement leur nom (« Aide ») : la marque s'ajoute ici.
  title: { default: `${PRODUCT.name} — ${PRODUCT.tagline}`, template: `%s — ${PRODUCT.name}` },
  description: PRODUCT.description,
  // Sans og:title ni og:url, les réseaux reprennent le <title> et l'adresse de chaque page.
  openGraph: { type: "website", siteName: PRODUCT.name, locale: "fr_FR" },
  // Grande carte sur X pour l'image de partage (opengraph-image.tsx).
  twitter: { card: "summary_large_image" },
};

/** Couleur de la barre du navigateur sur mobile : celle du fond de l'application. */
export const viewport: Viewport = { themeColor: "#151317" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Le script de <head> pose le thème, les animations et la langue avant le premier affichage :
    // les attributs de <html> peuvent donc différer de la page préparée (suppressHydrationWarning).
    <html lang="fr" data-theme="dark" className={`${jakarta.variable} ${bricolage.variable} ${serif.variable} ${captions.variable} ${brandFonts}`} suppressHydrationWarning>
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
