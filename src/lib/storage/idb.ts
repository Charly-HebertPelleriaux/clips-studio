/**
 * Ouverture d'une base IndexedDB à un seul magasin (clé → valeur), commune aux transcriptions
 * et aux accès aux fichiers. La connexion est ouverte une fois puis réutilisée : auparavant,
 * chaque lecture ou écriture ouvrait une nouvelle connexion qui n'était jamais refermée.
 */
const connections = new Map<string, Promise<IDBDatabase>>();

export function openStore(dbName: string, store: string): Promise<IDBDatabase> {
  let pending = connections.get(dbName);
  if (!pending) {
    pending = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(store);
      req.onsuccess = () => {
        const db = req.result;
        // Fermée par le navigateur (stockage effacé, mise à jour dans un autre onglet) : on rouvrira.
        const forget = () => {
          if (connections.get(dbName) === pending) connections.delete(dbName);
        };
        db.onclose = forget;
        db.onversionchange = () => {
          db.close();
          forget();
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error(`Base ${dbName} bloquée par un autre onglet.`));
    });
    // Échec (navigation privée…) : pas de mise en cache, on réessaiera à la prochaine demande.
    pending.catch(() => connections.delete(dbName));
    connections.set(dbName, pending);
  }
  return pending;
}
