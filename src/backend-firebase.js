// Firestore in tempo reale con cache offline + accesso Google.
import { initializeApp } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, GoogleAuthProvider, onAuthStateChanged,
  signInWithPopup, signInWithRedirect, getRedirectResult, signInWithCredential, signOut,
} from 'firebase/auth';
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, query, where, onSnapshot, getDocFromServer, getDocsFromServer,
  writeBatch, runTransaction, arrayUnion,
} from 'firebase/firestore';

export function creaBackendFirebase(config, emulatore) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  auth.languageCode = 'it';
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  if (emulatore) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  const D = (path) => doc(db, path);
  const Q = (col, filtri = []) => query(collection(db, col), ...filtri.map((f) => where(...f)));
  const da = (d) => ({ ...d.data(), id: d.id });
  const campi = (o) => Object.fromEntries(Object.entries(o)
    .map(([k, v]) => [k, v && v.__aggiungi ? arrayUnion(v.__aggiungi) : v]));
  const applica = (b, [tipo, path, dati]) => {
    if (tipo === 'set') b.set(D(path), dati);
    else if (tipo === 'upd') b.update(D(path), campi(dati));
    else b.delete(D(path));
  };

  return {
    onUtente(cb, errore) {
      getRedirectResult(auth).catch(errore);
      onAuthStateChanged(auth, (u) => cb(u ? { mail: (u.email || '').toLowerCase(), nome: u.displayName || '' } : null));
    },
    async entra() {
      if (emulatore) {
        await signInWithCredential(auth, GoogleAuthProvider.credential(
          JSON.stringify({ sub: emulatore, email: emulatore, email_verified: true })));
        return;
      }
      const p = new GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      try {
        await signInWithPopup(auth, p);
      } catch (e) {
        // finestra bloccata: si passa dalla pagina intera, che però funziona solo sullo stesso dominio
        const bloccata = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code);
        if (bloccata && location.hostname === config.authDomain) await signInWithRedirect(auth, p);
        else throw e;
      }
    },
    esci: () => signOut(auth),

    nuovoId: () => doc(collection(db, 'lavori')).id,
    guarda: (col, filtri, cb, errore) => onSnapshot(Q(col, filtri), { includeMetadataChanges: true },
      (s) => cb(s.docs.map(da), { inSospeso: s.metadata.hasPendingWrites, daCache: s.metadata.fromCache }), errore),
    // null solo quando il server conferma che il documento non esiste.
    // Le scritture non ancora accettate dal server non contano: le regole non le vedono.
    guardaDoc: (path, cb, errore) => onSnapshot(D(path), { includeMetadataChanges: true }, (s) => {
      if (s.metadata.hasPendingWrites) return;
      if (s.exists()) cb(s.data()); else if (!s.metadata.fromCache) cb(null);
    }, errore),
    async leggi(path) { const s = await getDocFromServer(D(path)); return s.exists() ? s.data() : null; },
    async elenca(col, filtri) { return (await getDocsFromServer(Q(col, filtri))).docs.map(da); },
    // Le modifiche sono subito visibili e salvate nel browser; partono quando c'è rete.
    // La promessa si chiude solo alla conferma del server.
    scrivi(ops) { const b = writeBatch(db); ops.forEach((op) => applica(b, op)); return b.commit(); },
    transazione: (f) => runTransaction(db, (t) => f({
      leggi: async (p) => { const s = await t.get(D(p)); return s.exists() ? s.data() : null; },
      scrivi: (...op) => applica(t, op),
    })),
  };
}
