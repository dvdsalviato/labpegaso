// Modalità prova (?prova): stessi metodi del backend Firebase, dati solo in questo browser.
// Più schede dello stesso browser si aggiornano tra loro, come farebbero più dispositivi.
const KEY = 'labpegaso-prova';

export function creaBackendLocale() {
  const leggi = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const ascolti = new Set();
  const avvisa = () => ascolti.forEach((f) => f());
  const scrivi = (db) => { localStorage.setItem(KEY, JSON.stringify(db)); queueMicrotask(avvisa); };
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) avvisa(); });

  const figli = (db, col) => Object.keys(db)
    .filter((p) => p.startsWith(`${col}/`) && !p.slice(col.length + 1).includes('/'))
    .map((p) => ({ ...db[p], id: p.slice(col.length + 1) }));
  const passa = (d, filtri) => filtri.every(([c, op, v]) => {
    if (d[c] === undefined || (op !== '==' && d[c] === null)) return false;
    return op === '==' ? d[c] === v : op === '>=' ? d[c] >= v : d[c] < v;
  });
  const elenca = (col, filtri = []) => figli(leggi(), col).filter((d) => passa(d, filtri));
  const applica = (db, path, campi) => {
    if (!db[path]) throw new Error(`Documento assente: ${path}`);
    const d = structuredClone(db[path]);
    for (const [k, v] of Object.entries(campi)) {
      if (v && v.__aggiungi) { d[k] = [...(d[k] || []), v.__aggiungi]; continue; }
      const parti = k.split('.'); let o = d;
      while (parti.length > 1) o = o[parti.shift()] ??= {};
      o[parti[0]] = v;
    }
    db[path] = d;
  };
  const esegui = (db, ops) => ops.forEach(([tipo, path, dati]) => {
    if (tipo === 'set') db[path] = structuredClone(dati);
    else if (tipo === 'upd') applica(db, path, dati);
    else delete db[path];
  });
  const ascolta = (f) => { ascolti.add(f); queueMicrotask(() => ascolti.has(f) && f()); return () => ascolti.delete(f); };
  const utente = { mail: 'prova@esempio.it', nome: 'Prova' };

  return {
    prova: true,
    onUtente(cb) { queueMicrotask(() => cb(utente)); },
    async entra() {}, async esci() {},
    nuovoId: () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36),
    guarda: (col, filtri, cb) => ascolta(() => cb(elenca(col, filtri), { inSospeso: false, daCache: false })),
    guardaDoc: (path, cb) => ascolta(() => cb(leggi()[path] ?? null)),
    async leggi(path) { return leggi()[path] ?? null; },
    async elenca(col, filtri) { return elenca(col, filtri); },
    async scrivi(ops) { const db = leggi(); esegui(db, ops); scrivi(db); },
    async transazione(f) {
      const db = leggi(); const ops = [];
      const r = await f({ leggi: async (p) => db[p] ?? null, scrivi: (...op) => ops.push(op) });
      const ora = leggi(); esegui(ora, ops); scrivi(ora);
      return r;
    },
  };
}
