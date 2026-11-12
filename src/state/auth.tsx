"use client";

/**
 * Compte de l'utilisateur (connexion par lien envoyé par e-mail, sans mot de passe).
 *
 * Sans compte : import, analyse dans le navigateur et consultation des résultats.
 * Avec un compte : détection des clips par l'IA, montage, export, historique (règles : lib/journey.ts).
 * `requireAccount(raison)` ouvre la fenêtre de connexion.
 *
 * La session gardée dans le navigateur est confirmée auprès de Supabase (serveur) : une session
 * révoquée ou fabriquée n'ouvre pas le montage. Hors connexion, la session locale reste valable.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import LoginDialog from "@/components/auth/LoginDialog";
import { aiConfigured } from "@/lib/ai/config";
import { authErrorMessage, getSupabase, isEmail, LOGIN_RETURN_PATH } from "@/lib/auth/client";
import { offerFromRow, type Offer } from "@/lib/offer";
import { usePresence } from "./usePresence";
import { t } from "@/i18n";

export interface AccountUser {
  id: string;
  email: string;
}

type AuthStatus = "loading" | "signed-out" | "signed-in";

interface AuthContextValue {
  status: AuthStatus;
  user: AccountUser | null;
  /** Les comptes sont-ils utilisables (Supabase configuré) ? */
  available: boolean;
  /** Envoie le lien de connexion ; renvoie un message d'erreur ou null. */
  sendLink: (email: string) => Promise<string | null>;
  /** Déconnexion : de ce navigateur seulement (par défaut) ou de tous les appareils. */
  signOut: (scope?: "local" | "global") => Promise<void>;
  /** Jeton à joindre aux appels des fonctions serveur (null sans compte). */
  getAccessToken: () => Promise<string | null>;
  /** Ouvre la fenêtre de connexion, avec la raison affichée en tête. */
  requireAccount: (reason?: string) => void;
  /** Offre et crédits du mois (null sans compte ou pendant le chargement). */
  offer: Offer | null;
  /** Relit l'offre et les crédits (après une transcription, par exemple). */
  refreshOffer: () => Promise<Offer | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AccountUser | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; reason?: string }>({ open: false });
  const login = usePresence(dialog.open);
  const [offer, setOffer] = useState<Offer | null>(null);
  const supabase = getSupabase();

  const refreshOffer = useCallback(async () => {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc("mon_offre");
    const row = (data as Record<string, unknown>[] | null)?.[0];
    if (error || !row) {
      if (error) console.error("mon_offre", error.message);
      setOffer(null);
      return null;
    }
    const next = offerFromRow(row);
    setOffer(next);
    return next;
  }, [supabase]);

  const userId = user?.id ?? null;
  useEffect(() => {
    if (userId) void refreshOffer();
    else setOffer(null);
  }, [userId, refreshOffer]);

  useEffect(() => {
    if (!supabase) {
      setStatus("signed-out");
      return;
    }
    const apply = (session: { user: { id: string; email?: string } } | null) => {
      setUser(session ? { id: session.user.id, email: session.user.email ?? "" } : null);
      setStatus(session ? "signed-in" : "signed-out");
    };
    supabase.auth.getSession().then(async ({ data }) => {
      const session = data.session;
      if (session) {
        // Vérification par le serveur d'authentification (pas seulement la copie locale).
        const { error } = await supabase.auth.getUser();
        const status = (error as { status?: number } | null)?.status;
        if (status === 401 || status === 403) {
          await supabase.auth.signOut({ scope: "local" });
          apply(null);
          return;
        }
      }
      apply(session);
    });
    // Connexion faite dans un autre onglet (lien ouvert depuis l'e-mail) : cet onglet suit.
    // La session déjà enregistrée (« INITIAL_SESSION ») n'est prise qu'après vérification, ci-dessus.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION") apply(session);
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  // Une fois connecté, la fenêtre se ferme d'elle-même.
  useEffect(() => {
    if (status === "signed-in") setDialog((d) => ({ ...d, open: false }));
  }, [status]);

  const sendLink = useCallback(
    async (email: string) => {
      if (!supabase) return t.login.notConfigured;
      if (!isEmail(email)) return t.login.invalidEmail;
      try {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: `${window.location.origin}${LOGIN_RETURN_PATH}`, shouldCreateUser: true },
        });
        return error ? authErrorMessage(error) : null;
      } catch (e) {
        console.error(e);
        return authErrorMessage({ message: "network" });
      }
    },
    [supabase],
  );

  const signOut = useCallback(
    async (scope: "local" | "global" = "local") => {
      await supabase?.auth.signOut({ scope });
    },
    [supabase],
  );

  const getAccessToken = useCallback(async () => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, [supabase]);

  const requireAccount = useCallback((reason?: string) => setDialog({ open: true, reason }), []);
  // Fonction stable : la fenêtre ne reprend pas le focus à chaque mise à jour du compte (offre…).
  // La raison reste affichée pendant l'animation de fermeture.
  const closeDialog = useCallback(() => setDialog((d) => ({ ...d, open: false })), []);

  const value = useMemo(
    () => ({ status, user, available: aiConfigured, sendLink, signOut, getAccessToken, requireAccount, offer, refreshOffer }),
    [status, user, sendLink, signOut, getAccessToken, requireAccount, offer, refreshOffer],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {login.mounted && (
        <LoginDialog reason={dialog.reason} leaving={login.leaving} onSend={sendLink} onClose={closeDialog} />
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans <AuthProvider>.");
  return ctx;
}
