// Operazioni sui lavori, uguali per Firebase e modalità prova.
import { CATEGORIE_INIZIALI, OPERATORI_INIZIALI, giornoIso } from './dati.js';

const GIORNO = 86400000;
const PEZZO = 250000; // caratteri per documento (limite Firestore: 1 MB)
const chiave = (nome) => nome.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

export function creaLogica(b, chi) {
  // chi() -> { op: {id,nome}, mail }
  const voce = (cosa, il = Date.now()) => ({ il, op: chi().op?.nome || '?', mail: chi().mail, cosa });

  return {
    // ---------- primo avvio ----------
    async configura(nomeScelto) {
      const { mail } = chi();
      const id = chiave(nomeScelto);
      await b.scrivi([
        ['set', `accessi/${mail}`, { op: id, admin: true }],
        ['set', 'config/setup', { mail, il: Date.now() }],
      ]);
      await this.completaConfigurazione();
      return id;
    },
    // Separata: se la rete cade a metà, si completa all'avvio successivo.
    async completaConfigurazione() {
      if (await b.leggi('config/categorie')) return;
      await b.scrivi([
        ...OPERATORI_INIZIALI.map((nome) => ['set', `operatori/${chiave(nome)}`, { nome, attivo: true }]),
        ['set', 'config/categorie', { elenco: CATEGORIE_INIZIALI }],
      ]);
    },

    // ---------- conteggio ----------
    /** Un tocco su +: una riga nuova, che vale 1. Più persone insieme non si sovrascrivono mai. */
    segna(cat) {
      const il = Date.now(); const id = b.nuovoId();
      return { id, fine: b.scrivi([['set', `lavori/${id}`, {
        cat, qta: 1, segno: 1, apertoIl: il, creatoDa: chi().op.nome, creatoMail: chi().mail, modDa: chi().op.nome, modIl: il,
        eliminato: false, storia: [voce('Aggiunto', il)],
        // campi richiesti dalle regole del database
        stato: 'chiuso', aperto: false, numero: null,
      }]]) };
    },
    /** Nota facoltativa: dice cos'è stato fatto, la riga resta contata nella sua categoria. */
    annota(l, nota) {
      const il = Date.now();
      return b.scrivi([['upd', `lavori/${l.id}`, {
        nota, modDa: chi().op.nome, modIl: il,
        storia: { __aggiungi: voce(nota ? `Nota: ${nota}` : 'Nota tolta', il) },
      }]]);
    },
    cestina(l, eliminato) {
      const il = Date.now();
      return b.scrivi([['upd', `lavori/${l.id}`, {
        eliminato, modDa: chi().op.nome, modIl: il,
        storia: { __aggiungi: voce(eliminato ? 'Spostato nel cestino' : 'Ripreso dal cestino', il) },
      }]]);
    },
    eliminaPerSempre: (l) => b.scrivi([['del', `lavori/${l.id}`]]),

    // ---------- backup ----------
    /** Copia completa nel cloud. Senza id fa quella del giorno, se non l'ha già fatta un altro dispositivo. */
    async backup(id = giornoIso(Date.now())) {
      const io = b.nuovoId();
      const mio = await b.transazione(async (t) => {
        const x = await t.leggi(`backup/${id}`);
        if (x && (x.completo || Date.now() - x.il < 600000)) return false;
        t.scrivi('set', `backup/${id}`, { il: Date.now(), da: chi().op?.nome || chi().mail, completo: false, io, n: 0, parti: 0 });
        return true;
      });
      if (!mio) return null;
      const [lavori, operatori, categorie] = await Promise.all([
        b.elenca('lavori'), b.elenca('operatori'), b.leggi('config/categorie'),
      ]);
      const s = JSON.stringify({ app: 'labpegaso', v: 1, il: Date.now(), lavori, operatori, categorie });
      const parti = Math.ceil(s.length / PEZZO);
      for (let i = 0; i < parti; i++) {
        await b.scrivi([['set', `backup/${id}/parti/${i}`, { s: s.slice(i * PEZZO, (i + 1) * PEZZO) }]]);
      }
      await b.scrivi([['upd', `backup/${id}`, { completo: true, n: lavori.length, parti }]]);
      return id;
    },
    async leggiBackup(id) {
      const x = await b.leggi(`backup/${id}`);
      if (!x?.completo) throw new Error('Backup non completo');
      const pezzi = await Promise.all(Array.from({ length: x.parti }, (_, i) => b.leggi(`backup/${id}/parti/${i}`)));
      return pezzi.map((p) => p.s).join('');
    },
    /** Tiene gli ultimi 14 giorni e il primo di ogni mese per un anno. */
    async pulisciBackup(adesso = Date.now()) {
      const tutti = (await b.elenca('backup')).sort((a, c) => a.il - c.il);
      const primi = new Set(); const visti = new Set();
      for (const x of tutti) {
        const mese = giornoIso(x.il).slice(0, 7);
        if (x.completo && !visti.has(mese)) { visti.add(mese); primi.add(x.id); }
      }
      for (const x of tutti) {
        const eta = adesso - x.il;
        if (eta < 15 * GIORNO || (primi.has(x.id) && eta < 370 * GIORNO)) continue;
        for (const p of await b.elenca(`backup/${x.id}/parti`)) await b.scrivi([['del', `backup/${x.id}/parti/${p.id}`]]);
        await b.scrivi([['del', `backup/${x.id}`]]);
      }
    },
    /** Confronta un backup con i dati attuali: cosa manca e cosa è diverso. */
    async confronta(json) {
      const c = JSON.parse(json);
      if (c.app !== 'labpegaso' || !Array.isArray(c.lavori)) throw new Error('Il file non è un backup di Lab Pegaso');
      const ora = new Map((await b.elenca('lavori')).map((l) => [l.id, l]));
      return {
        il: c.il,
        mancanti: c.lavori.filter((l) => !ora.has(l.id)),
        diversi: c.lavori.filter((l) => ora.has(l.id) && ora.get(l.id).modIl !== l.modIl),
        ora,
      };
    },
    /** Non cancella nulla: rimette i mancanti e, se richiesto, riporta i diversi a com'erano. */
    async ripristina(cf, ancheDiversi) {
      const nota = `Ripristinato dal backup del ${giornoIso(cf.il)}`;
      for (const { id, ...l } of cf.mancanti) {
        await b.scrivi([['set', `lavori/${id}`, { ...l, storia: [...l.storia, voce(nota)] }]]);
      }
      if (ancheDiversi) {
        for (const { id, storia, numero, ...l } of cf.diversi) {
          await b.scrivi([['upd', `lavori/${id}`, { ...l, modDa: chi().op.nome, modIl: Date.now(), storia: { __aggiungi: voce(nota) } }]]);
        }
      }
    },

    // ---------- impostazioni ----------
    salvaCategorie: (elenco) => b.scrivi([['set', 'config/categorie', { elenco }]]),
    salvaOperatore: (id, dati) => b.scrivi([['set', `operatori/${id || b.nuovoId()}`, dati]]),
    salvaAccesso: (mail, dati) => b.scrivi([['set', `accessi/${mail}`, dati]]),
    togliAccesso: (mail) => b.scrivi([['del', `accessi/${mail}`]]),
  };
}
