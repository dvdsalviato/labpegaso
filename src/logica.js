// Operazioni sui lavori, uguali per Firebase e modalità prova.
import { CATEGORIE_INIZIALI, OPERATORI_INIZIALI, descriviModifiche, giornoIso } from './dati.js';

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

    // ---------- lavori ----------
    crea(dati, categoria) {
      const il = Date.now();
      const id = b.nuovoId();
      const check = Object.fromEntries((categoria.check || []).map((t, i) => [`v${i}`, { t, f: false }]));
      const chiuso = dati.stato === 'chiuso';
      const l = {
        numero: null, cat: categoria.id, tipo: '', qta: 1, cliente: '', telefono: '', modello: '', seriale: '',
        descr: '', note: '', stato: 'da_fare', esito: '', assegnato: '', urgente: false, apertoIl: il,
        ...dati, check, aperto: !chiuso, chiusoIl: chiuso ? il : null, chiusoDa: chiuso ? chi().op.nome : '',
        eliminato: false, creatoDa: chi().op.nome, creatoMail: chi().mail, modDa: chi().op.nome, modIl: il,
        storia: [voce('Inserito', il)],
      };
      return { id, fine: b.scrivi([['set', `lavori/${id}`, l]]) };
    },

    /** Salva solo i campi cambiati: due persone sulla stessa scheda non si sovrascrivono. */
    modifica(l, campi, nomi) {
      const veri = Object.fromEntries(Object.entries(campi).filter(([k, v]) => l[k] !== v));
      if (!Object.keys(veri).length) return Promise.resolve();
      const il = Date.now();
      const extra = {};
      if ('stato' in veri) {
        const chiuso = veri.stato === 'chiuso';
        Object.assign(extra, { aperto: !chiuso, chiusoIl: chiuso ? il : null, chiusoDa: chiuso ? chi().op.nome : '' });
        if (!chiuso && l.esito && !('esito' in veri)) veri.esito = '';
      }
      return b.scrivi([['upd', `lavori/${l.id}`, {
        ...veri, ...extra, modDa: chi().op.nome, modIl: il,
        storia: { __aggiungi: voce(descriviModifiche(l, veri, nomi), il) },
      }]]);
    },
    spunta(l, k, f) {
      const il = Date.now();
      return b.scrivi([['upd', `lavori/${l.id}`, {
        [`check.${k}.f`]: f, modDa: chi().op.nome, modIl: il,
        storia: { __aggiungi: voce(`${f ? 'Fatto' : 'Da rifare'}: ${l.check[k].t}`, il) },
      }]]);
    },
    cestina(l, eliminato) {
      const il = Date.now();
      return b.scrivi([['upd', `lavori/${l.id}`, {
        eliminato, aperto: !eliminato && l.stato !== 'chiuso', modDa: chi().op.nome, modIl: il,
        storia: { __aggiungi: voce(eliminato ? 'Spostato nel cestino' : 'Ripreso dal cestino', il) },
      }]]);
    },
    eliminaPerSempre: (l) => b.scrivi([['del', `lavori/${l.id}`]]),

    /** Numero progressivo per anno (26-0001). Serve la rete: senza, arriva appena torna. */
    assegnaNumero: (id) => b.transazione(async (t) => {
      const l = await t.leggi(`lavori/${id}`);
      if (!l || l.numero) return;
      const anno = new Date(l.apertoIl).getFullYear();
      const cont = (await t.leggi('config/contatori')) || {};
      const n = (cont[`a${anno}`] || 0) + 1;
      t.scrivi('set', 'config/contatori', { ...cont, [`a${anno}`]: n });
      t.scrivi('upd', `lavori/${id}`, { numero: `${String(anno).slice(2)}-${String(n).padStart(4, '0')}` });
    }),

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
      const [lavori, operatori, categorie, contatori] = await Promise.all([
        b.elenca('lavori'), b.elenca('operatori'), b.leggi('config/categorie'), b.leggi('config/contatori'),
      ]);
      const s = JSON.stringify({ app: 'labpegaso', v: 1, il: Date.now(), lavori, operatori, categorie, contatori });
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
        contatori: c.contatori || {},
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
      // i numeri nuovi non devono ripetere quelli ripristinati
      await b.transazione(async (t) => {
        const c = (await t.leggi('config/contatori')) || {};
        const n = { ...c };
        for (const [k, v] of Object.entries(cf.contatori)) n[k] = Math.max(n[k] || 0, v);
        t.scrivi('set', 'config/contatori', n);
      });
    },

    // ---------- impostazioni ----------
    salvaCategorie: (elenco) => b.scrivi([['set', 'config/categorie', { elenco }]]),
    salvaOperatore: (id, dati) => b.scrivi([['set', `operatori/${id || b.nuovoId()}`, dati]]),
    salvaAccesso: (mail, dati) => b.scrivi([['set', `accessi/${mail}`, dati]]),
    togliAccesso: (mail) => b.scrivi([['del', `accessi/${mail}`]]),
  };
}
