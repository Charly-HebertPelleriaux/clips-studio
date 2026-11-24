"use client";

/**
 * Menu du profil, en bas de la barre latérale (inspiré de celui de Claude).
 *
 * Un clic sur le profil déroule, au-dessus de lui, un menu :
 *   adresse e-mail · Profil · Paramètres · Langue › · Aide · Transparence ·
 *   Mettre à niveau le forfait · Se déconnecter.
 * Sans compte, le même menu propose Paramètres, Langue, Aide, Transparence, les offres et la connexion.
 * Avec un compte, l'avatar et le nom suivent le profil (photo, nom affiché ou @pseudo, couleur).
 * Barre latérale réduite : seul l'avatar reste, le menu s'ouvre à sa droite.
 *
 * Le menu est dessiné hors de la barre latérale (portail vers <body>, position fixe) : il n'est
 * jamais coupé par elle, et le sous-menu des langues peut s'ouvrir sur le côté. Quand la place
 * manque à droite (téléphone), les langues se déroulent dans le menu lui-même.
 *
 * Clavier : Entrée ou Espace ouvre ; flèches haut/bas pour se déplacer, droite/gauche pour le
 * sous-menu des langues, Échap pour fermer (le focus revient sur le profil), Tab ferme aussi.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Avatar from "@/components/profile/Avatar";
import {
  IconCheck,
  IconChevronRight,
  IconChevronUpDown,
  IconEye,
  IconGlobe,
  IconHelp,
  IconSettings,
  IconShield,
  IconSignIn,
  IconSignOut,
  IconUpgrade,
  IconUser,
} from "@/components/ui/icons";
import { t, UI_LANGUAGES, type UiLanguage } from "@/i18n";
import { useAuth } from "@/state/auth";
import { isAdmin } from "@/lib/cloud-creator";
import { billingEnabled } from "@/lib/creator-program";
import { isTopPlan } from "@/lib/offer";
import { profileInitial, profileLabel } from "@/lib/profile";
import { usePreferences } from "@/state/preferences";
import { useProfile } from "@/state/profile";
import { useProject } from "@/state/project";
import { usePresence } from "@/state/usePresence";

/** Largeur du sous-menu des langues (px), pour savoir s'il tient à droite du menu. */
const FLYOUT_WIDTH = 180;
const ITEM_SELECTOR = '[role="menuitem"]:not([aria-disabled="true"]), [role="menuitemradio"]:not([aria-disabled="true"])';

interface Placement {
  left: number;
  bottom: number;
  width: number;
  /** Sous-menu des langues : sur le côté, ou déroulé dans le menu. */
  flyout: "side" | "inline";
  /** Côté d'où le menu apparaît (animation). */
  from: "below" | "left";
}

export default function AccountMenu({
  compact = false,
  onNavigate,
}: {
  /** Barre latérale réduite : avatar seul, menu à droite. */
  compact?: boolean;
  /** Appelé après un choix qui change de page (ferme le tiroir sur téléphone). */
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const { status, user, offer, available, requireAccount, signOut } = useAuth();
  const { busy, historySync } = useProject();
  const { language, theme, setPreference, languageLocked } = usePreferences();
  const { profile, avatarUrl } = useProfile();

  const [open, setOpen] = useState(false);
  const [languagesOpen, setLanguagesOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const presence = usePresence(open);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const languageItem = useRef<HTMLButtonElement>(null);

  const signedIn = status === "signed-in" && user !== null;
  // Lien « Administration » : seulement pour un compte inscrit dans program_admins (vérifié par la base).
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (!billingEnabled || !signedIn) return setAdmin(false);
    let alive = true;
    isAdmin()
      .then((yes) => alive && setAdmin(yes))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [signedIn]);
  const planName = offer ? t.offers.planName(offer.plan, offer.planName) : null;
  /** Offre la plus complète : rien à proposer au-dessus. */
  const topPlan = isTopPlan(offer);

  const place = useCallback(() => {
    const el = trigger.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = compact ? 256 : Math.max(r.width, 240);
    const left = compact ? r.right + 8 : r.left;
    const bottom = compact ? window.innerHeight - r.bottom : window.innerHeight - r.top + 6;
    setPlacement({
      left,
      bottom,
      width,
      flyout: left + width + 4 + FLYOUT_WIDTH <= window.innerWidth - 8 ? "side" : "inline",
      from: compact ? "left" : "below",
    });
  }, [compact]);

  const close = useCallback((focusTrigger = false) => {
    setOpen(false);
    setLanguagesOpen(false);
    if (focusTrigger) trigger.current?.focus();
  }, []);

  const toggle = () => {
    if (open) return close();
    place();
    setOpen(true);
  };

  // Ouverture : le premier choix reçoit le focus (navigation au clavier immédiate).
  useLayoutEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus({ preventScroll: true });
  }, [open]);

  // Clic ailleurs, redimensionnement : le menu se ferme.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menu.current?.contains(target) || trigger.current?.contains(target)) return;
      close();
    };
    const onResize = () => close();
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("resize", onResize);
    };
  }, [open, close]);

  const go = (href: string) => {
    close();
    router.push(href);
    onNavigate?.();
  };

  const chooseLanguage = (code: UiLanguage) => {
    if (languageLocked) return;
    setPreference("language", code);
    close(true);
  };

  const openLanguages = (focusFirst: boolean) => {
    setLanguagesOpen(true);
    if (focusFirst) {
      requestAnimationFrame(() =>
        menu.current?.querySelector<HTMLElement>('[data-submenu] [role="menuitemradio"]')?.focus({ preventScroll: true }),
      );
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const inSubmenu = Boolean((document.activeElement as HTMLElement | null)?.closest("[data-submenu]"));
    const move = (to: number) => items[(to + items.length) % items.length]?.focus({ preventScroll: true });
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(index + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        move(index - 1);
        break;
      case "Home":
        e.preventDefault();
        move(0);
        break;
      case "End":
        e.preventDefault();
        move(items.length - 1);
        break;
      case "ArrowRight":
        if (document.activeElement === languageItem.current) {
          e.preventDefault();
          openLanguages(true);
        }
        break;
      case "ArrowLeft":
        if (inSubmenu) {
          e.preventDefault();
          setLanguagesOpen(false);
          languageItem.current?.focus({ preventScroll: true });
        }
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        if (inSubmenu) {
          setLanguagesOpen(false);
          languageItem.current?.focus({ preventScroll: true });
        } else close(true);
        break;
      case "Tab":
        close();
        break;
    }
  };

  // Session en cours de vérification : place réservée, sans contenu (pas de saut à l'affichage).
  if (status === "loading") {
    return compact ? <span className="h-9 w-9" aria-hidden="true" /> : <div className="h-[61px] border-t border-line" aria-hidden="true" />;
  }

  const avatar = signedIn ? (
    <Avatar url={avatarUrl} initial={profileInitial(profile, user.email)} accent={profile?.accent} />
  ) : (
    <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line-strong text-muted">
      <IconUser className="h-3.5 w-3.5" />
    </span>
  );

  const name = signedIn ? profileLabel(profile, user.email) : t.menu.guest;
  const detail = signedIn
    ? historySync === "error"
      ? t.menu.unsynced
      : planName
        ? t.menu.planLine(planName)
        : null
    : t.menu.guestHint;

  const triggerButton = compact ? (
    <button
      ref={trigger}
      type="button"
      onClick={toggle}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={`${t.menu.open} (${name})`}
      title={name}
      className="grid h-9 w-9 place-items-center rounded-lg transition-colors hover:bg-raised"
    >
      {avatar}
    </button>
  ) : (
    <div className="border-t border-line p-2">
      <button
        ref={trigger}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t.menu.open} (${name})`}
        className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-raised ${open ? "bg-raised" : ""}`}
      >
        {avatar}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-fg">{name}</span>
          {detail && (
            <span className={`block truncate text-[11px] ${historySync === "error" && signedIn ? "text-warning" : "text-subtle"}`}>
              {detail}
            </span>
          )}
        </span>
        <IconChevronUpDown className="h-4 w-4 shrink-0 text-subtle" />
      </button>
    </div>
  );

  const currentLanguage = UI_LANGUAGES.find((l) => l.code === language)?.label ?? "";
  const languageList = (
    <div
      data-submenu
      role="menu"
      aria-label={t.menu.language}
      className={
        placement?.flyout === "side"
          ? "absolute left-full top-0 ml-1 rounded-xl border border-line bg-surface p-1 shadow-[var(--shadow-pop)] animate-pop-in"
          : "mx-1 mb-1 rounded-lg bg-raised/50 p-1 animate-fade-in"
      }
      style={placement?.flyout === "side" ? { width: FLYOUT_WIDTH } : undefined}
    >
      {UI_LANGUAGES.map((l) => (
        <button
          key={l.code}
          type="button"
          role="menuitemradio"
          aria-checked={language === l.code}
          aria-disabled={languageLocked || undefined}
          lang={l.code}
          tabIndex={-1}
          onClick={() => chooseLanguage(l.code)}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-fg outline-none transition-colors hover:bg-raised focus-visible:bg-raised aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        >
          <span className="flex-1">{l.label}</span>
          {language === l.code && <IconCheck className="h-4 w-4 text-accent" />}
        </button>
      ))}
      {languageLocked && <p className="px-2.5 pb-1.5 pt-1 text-[11px] leading-snug text-subtle">{t.menu.languageLocked}</p>}
    </div>
  );

  return (
    <>
      {triggerButton}
      {presence.mounted &&
        placement &&
        createPortal(
          <div
            ref={menu}
            data-theme={theme}
            role="menu"
            aria-label={t.menu.open}
            onKeyDown={onMenuKey}
            style={{ left: placement.left, bottom: placement.bottom, width: placement.width }}
            className={`fixed z-50 rounded-xl border border-line bg-surface p-1 text-fg shadow-[var(--shadow-pop)] ${
              placement.from === "below" ? "origin-bottom" : "origin-bottom-left"
            } ${presence.leaving ? "pointer-events-none animate-pop-out" : "animate-pop-in"}`}
          >
            <p className="truncate px-2.5 pb-1.5 pt-2 text-xs text-subtle" title={signedIn ? user.email : undefined}>
              {signedIn ? user.email : t.menu.guestHint}
            </p>

            {signedIn && (
              <MenuItem icon={<IconUser />} onSelect={() => go("/profil")} onHover={() => setLanguagesOpen(false)}>
                {t.menu.profile}
              </MenuItem>
            )}

            <MenuItem icon={<IconSettings />} onSelect={() => go("/parametres")} onHover={() => setLanguagesOpen(false)}>
              {t.menu.settings}
            </MenuItem>

            <div className="relative">
              <button
                ref={languageItem}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={languagesOpen}
                tabIndex={-1}
                onClick={() => (languagesOpen ? setLanguagesOpen(false) : openLanguages(false))}
                onMouseEnter={() => placement.flyout === "side" && setLanguagesOpen(true)}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-fg outline-none transition-colors hover:bg-raised focus-visible:bg-raised ${
                  languagesOpen ? "bg-raised" : ""
                }`}
              >
                <span className="text-muted">
                  <IconGlobe />
                </span>
                <span className="flex-1">{t.menu.language}</span>
                <span className="text-[12px] text-subtle">{currentLanguage}</span>
                <IconChevronRight
                  className={`h-3.5 w-3.5 text-subtle transition-transform ${
                    placement.flyout === "inline" && languagesOpen ? "rotate-90" : ""
                  }`}
                />
              </button>
              {languagesOpen && placement.flyout === "side" && languageList}
            </div>
            {languagesOpen && placement.flyout === "inline" && languageList}

            <MenuItem icon={<IconHelp />} onSelect={() => go("/aide")} onHover={() => setLanguagesOpen(false)}>
              {t.menu.help}
            </MenuItem>

            <MenuItem icon={<IconEye />} onSelect={() => go("/transparence")} onHover={() => setLanguagesOpen(false)}>
              {t.menu.transparency}
            </MenuItem>

            {admin && (
              <MenuItem icon={<IconShield />} onSelect={() => go("/admin")} onHover={() => setLanguagesOpen(false)}>
                {t.admin.title}
              </MenuItem>
            )}

            <div role="separator" className="mx-2 my-1 h-px bg-line" />

            {signedIn ? (
              <>
                {!topPlan && (
                  <MenuItem icon={<IconUpgrade />} onSelect={() => go("/offres")} onHover={() => setLanguagesOpen(false)}>
                    {t.menu.upgrade}
                  </MenuItem>
                )}
                <MenuItem
                  icon={<IconSignOut />}
                  disabled={busy}
                  onHover={() => setLanguagesOpen(false)}
                  onSelect={() => {
                    close();
                    void signOut();
                  }}
                >
                  {t.common.signOut}
                </MenuItem>
              </>
            ) : (
              <>
                <MenuItem icon={<IconUpgrade />} onSelect={() => go("/offres")} onHover={() => setLanguagesOpen(false)}>
                  {t.menu.offers}
                </MenuItem>
                {available && (
                  <MenuItem
                    icon={<IconSignIn />}
                    onHover={() => setLanguagesOpen(false)}
                    onSelect={() => {
                      close();
                      onNavigate?.();
                      requireAccount();
                    }}
                  >
                    {t.common.signIn}
                  </MenuItem>
                )}
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

function MenuItem({
  icon,
  children,
  onSelect,
  onHover,
  disabled = false,
}: {
  icon: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  onHover?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onSelect()}
      onMouseEnter={onHover}
      className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-fg outline-none transition-colors hover:bg-raised focus-visible:bg-raised aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
    >
      <span className="text-muted">{icon}</span>
      <span className="flex-1">{children}</span>
    </button>
  );
}
