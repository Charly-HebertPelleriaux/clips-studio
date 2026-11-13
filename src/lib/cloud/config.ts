/**
 * Import depuis un drive : services proposés et réglages publics.
 *
 * Les identifiants viennent de .env.local (et des variables de Cloudflare Pages pour le site
 * publié). Ils sont visibles dans le site, c'est normal : ils présentent l'application à Google,
 * Microsoft et Dropbox, et ne donnent accès à rien sans l'accord de l'utilisateur.
 * MEGA n'en demande aucun : on colle simplement le lien du fichier.
 */

export type CloudProviderId = "google" | "onedrive" | "dropbox" | "mega";

export interface CloudProviderInfo {
  id: CloudProviderId;
  /** Nom du service, tel qu'il s'écrit (pas traduit). */
  label: string;
  /** picker : fenêtre de choix du service ; link : on colle un lien. */
  kind: "picker" | "link";
}

export const CLOUD_PROVIDERS: readonly CloudProviderInfo[] = [
  { id: "google", label: "Google Drive", kind: "picker" },
  { id: "onedrive", label: "OneDrive", kind: "picker" },
  { id: "dropbox", label: "Dropbox", kind: "picker" },
  { id: "mega", label: "MEGA", kind: "link" },
];

export const providerLabel = (id: CloudProviderId) => CLOUD_PROVIDERS.find((p) => p.id === id)?.label ?? id;

// Next.js ne remplace les variables NEXT_PUBLIC_… que si elles sont écrites en entier.
export const CLOUD_ENV = {
  googleClientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "",
  googleApiKey: process.env.NEXT_PUBLIC_GOOGLE_API_KEY ?? "",
  googleAppId: process.env.NEXT_PUBLIC_GOOGLE_APP_ID ?? "",
  microsoftClientId: process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID ?? "",
  dropboxAppKey: process.env.NEXT_PUBLIC_DROPBOX_APP_KEY ?? "",
};

/** Variables manquantes pour un service (vide : le service est prêt). */
export function missingSettings(id: CloudProviderId, env = CLOUD_ENV): string[] {
  const need: [string, string][] =
    id === "google"
      ? [
          ["NEXT_PUBLIC_GOOGLE_CLIENT_ID", env.googleClientId],
          ["NEXT_PUBLIC_GOOGLE_API_KEY", env.googleApiKey],
          ["NEXT_PUBLIC_GOOGLE_APP_ID", env.googleAppId],
        ]
      : id === "onedrive"
        ? [["NEXT_PUBLIC_MICROSOFT_CLIENT_ID", env.microsoftClientId]]
        : id === "dropbox"
          ? [["NEXT_PUBLIC_DROPBOX_APP_KEY", env.dropboxAppKey]]
          : [];
  return need.filter(([, value]) => !value.trim()).map(([name]) => name);
}

export const isCloudReady = (id: CloudProviderId) => missingSettings(id).length === 0;
