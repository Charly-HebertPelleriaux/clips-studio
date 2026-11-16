"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { iconButton } from "@/components/ui/button";
import { IconMenu } from "@/components/ui/icons";
import { PRODUCT } from "@/config/product";
import { usePresence } from "@/state/usePresence";
import Sidebar from "./Sidebar";
import { t } from "@/i18n";
import { usePreferences } from "@/state/preferences";
import { useDismiss } from "@/state/useShortcuts";

const SIDEBAR_KEY = `${PRODUCT.fileSlug}:sidebar`;

/** Thème de la page : celui des Paramètres (sombre par défaut), sauf choix imposé par la page. */
export type SidebarTone = "dark" | "light";

const MenuContext = createContext<() => void>(() => {});

/**
 * Cadre commun à toutes les pages qui ont la barre latérale (accueil et pages de travail) :
 * - ordinateur : barre à gauche, réductible, choix mémorisé dans le navigateur ;
 * - téléphone et tablette : tiroir ouvert par <MenuButton />, fermé par Échap,
 *   un toucher à côté ou un changement de page. Ouvert, il a la main sur le clavier : le focus
 *   y entre, Échap ne ferme que lui (pas la fenêtre ouverte par-dessus), les raccourcis de la page
 *   (Espace…) sont suspendus, et le focus revient sur le bouton menu à la fermeture.
 */
export default function SidebarFrame({
  tone,
  header,
  children,
}: {
  /** Thème imposé à la page ; par défaut, celui choisi dans les Paramètres. */
  tone?: SidebarTone;
  /** En-tête de la page (peut contenir <MenuButton />). */
  header: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const { theme } = usePreferences();
  const [collapsed, setCollapsed] = useState(false);
  // La largeur ne s'anime qu'au clic : le choix mémorisé s'applique sans mouvement au chargement
  // (sinon la barre se repliait sous les yeux à chaque changement de page).
  const [animateWidth, setAnimateWidth] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawer = usePresence(mobileOpen);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(SIDEBAR_KEY) === "collapsed");
    } catch {
      /* stockage indisponible : barre ouverte par défaut */
    }
  }, []);

  const toggleCollapsed = () => {
    setAnimateWidth(true);
    setCollapsed((c) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, c ? "open" : "collapsed");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  useEffect(() => setMobileOpen(false), [pathname]);
  useDismiss(mobileOpen, () => setMobileOpen(false), { modal: true });

  // Ouverture : le focus entre dans le tiroir. Fermeture : il revient là où il était (bouton menu).
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    drawerRef.current?.querySelector<HTMLElement>("button:not([disabled]), a[href]")?.focus({ preventScroll: true });
    return () => {
      // Seulement si le focus est resté dans le tiroir (pas après un changement de page).
      const active = document.activeElement;
      const lost = !active || active === document.body || Boolean(drawerRef.current?.contains(active));
      if (lost && before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [mobileOpen]);

  return (
    <MenuContext.Provider value={() => setMobileOpen(true)}>
      <div data-theme={tone ?? theme} className="flex min-h-screen bg-canvas text-fg">
        {/* Le contenu prend tout de suite sa largeur finale ; la barre le découvre ou le recouvre
            (pas de texte recomposé à chaque image pendant l'animation). */}
        <aside
          className={`sticky top-0 hidden h-screen shrink-0 overflow-hidden border-r border-line bg-surface/70 lg:block ${
            animateWidth ? "transition-[width] duration-200" : ""
          } ${collapsed ? "w-[60px]" : "w-[264px]"}`}
        >
          <div className={`h-full ${collapsed ? "w-[60px]" : "w-[264px]"}`}>
            <Sidebar variant="desktop" collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
          </div>
        </aside>

        {drawer.mounted && (
          <div className={`fixed inset-0 z-40 lg:hidden ${drawer.leaving ? "pointer-events-none" : ""}`}>
            <button
              type="button"
              aria-label={t.sidebar.closeMenu}
              onClick={() => setMobileOpen(false)}
              className={`absolute inset-0 bg-black/60 backdrop-blur-[2px] ${drawer.leaving ? "animate-fade-out" : "animate-fade-in"}`}
            />
            <aside
              ref={drawerRef}
              className={`absolute inset-y-0 left-0 w-[280px] max-w-[85vw] border-r border-line bg-surface shadow-[var(--shadow-pop)] ${
                drawer.leaving ? "animate-slide-out" : "animate-slide-in"
              }`}
            >
              <Sidebar variant="mobile" onClose={() => setMobileOpen(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {header}
          {children}
        </div>
      </div>
    </MenuContext.Provider>
  );
}

/** Bouton « menu » qui ouvre le tiroir ; visible seulement sur téléphone et tablette. */
export function MenuButton() {
  const openMenu = useContext(MenuContext);
  return (
    <button type="button" aria-label={t.sidebar.openMenu} onClick={openMenu} className={iconButton("md", "lg:hidden")}>
      <IconMenu />
    </button>
  );
}
