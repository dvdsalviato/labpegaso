import { html, render, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import {
  STATI, ESITI, CAMPI, CATEGORIE_SUGGERITE, OPERATORI_INIZIALI, testo, conta, somma, cerca, csv, periodo,
  data, ora, dataOra, perInput, giornoIso, MESI,
} from './dati.js';
import { creaLogica } from './logica.js';
import { creaBackendLocale } from './backend-local.js';
import { creaBackendFirebase } from './backend-firebase.js';
import * as cartella from './cartella.js';

const memo = {
  get: (k) => { try { return localStorage.getItem(`lab-${k}`); } catch { return null; } },
  set: (k, v) => { try { if (v == null) localStorage.removeItem(`lab-${k}`); else localStorage.setItem(`lab-${k}`, v); } catch { /* memoria bloccata */ } },
};

// ---------- stato ----------
const S = {
  fase: 'avvio', // avvio | config | entra | attesa | setup | negato | dentro
  errore: '', utente: null, accesso: null, op: null, vista: 'lavori',
  operatori: [], accessi: [], categorie: [], backup: [],
  aperti: [], mese: [], chiusi: [], archivio: null, cestino: null,
  f: { cat: '', stato: 'aperti', ass: '', q: '' },
  conti: { tipo: 'mese', sposta: 0, lavori: null },
  inSospeso: false, linea: navigator.onLine, aggiorna: false, orologio: 0, dirStato: '',
  scheda: null, domanda: null, catAperta: null, occupato: '',
};
let b; let L; let stop = [];
const chi = () => ({ op: S.op, mail: S.utente?.mail || '' });
const nomi = {
  categoria: (id) => S.categorie.find((c) => c.id === id)?.nome || id,
  operatore: (id) => S.operatori.find((o) => o.id === id)?.nome || id,
};

let previsto = false;
const radice = document.getElementById('app');
radice.textContent = '';
function disegna() {
  if (previsto) return;
  previsto = true;
  queueMicrotask(() => {
    previsto = false;
    render(pagina(), radice);
    for (const d of document.querySelectorAll('dialog:not([open])')) d.showModal();
  });
}

let tToast;
function avviso(t) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status');
    if ('popover' in el) el.popover = 'manual';
    document.body.append(el);
  }
  el.textContent = t; el.hidden = false;
  try { el.hidePopover(); el.showPopover(); } catch { /* browser senza popover */ }
  clearTimeout(tToast);
  tToast = setTimeout(() => { try { el.hidePopover(); } catch { /* idem */ } el.hidden = true; }, 4500);
}
function spiega(e) {
  console.warn(e);
  const c = e?.code || '';
  if (c.includes('permission-denied')) return 'Operazione non permessa per questo account.';
  if (c.includes('unavailable') || c.includes('network')) return 'Non c\'è connessione, riprova.';
  if (c.includes('resource-exhausted')) return 'Raggiunto il limite giornaliero gratuito di Firebase.';
  return e?.message || 'Qualcosa non ha funzionato, riprova.';
}
const segnala = (p) => Promise.resolve(p).catch((e) => avviso(spiega(e)));

/** Finestra di scelta: restituisce il valore del tasto, o null. */
function chiedi(titolo, corpo, scelte, annulla = 'Annulla') {
  S.domanda?.fine(null);
  return new Promise((fine) => {
    S.domanda = { titolo, corpo, scelte, annulla, fine: (v) => { S.domanda = null; disegna(); fine(v); } };
    disegna();
  });
}

// ---------- avvio ----------
async function configurazione() {
  const par = new URLSearchParams(location.search);
  const locale = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (par.has('prova')) return { prova: true };
  if (locale && par.has('emu')) return { emu: par.get('emu'), config: { apiKey: 'demo', authDomain: 'localhost', projectId: 'demo-lab', appId: 'demo' } };
  // Firebase Hosting pubblica da solo la configurazione del progetto a questo indirizzo.
  try {
    const r = await fetch('/__/firebase/init.json', { cache: 'no-store' });
    if (r.ok) {
      const c = await r.json();
      if (c.apiKey && c.projectId) { memo.set('config', JSON.stringify(c)); return { config: c }; }
    }
  } catch { /* senza rete si usa l'ultima letta */ }
  const c = memo.get('config');
  return c ? { config: JSON.parse(c) } : null;
}

async function avvia() {
  disegna();
  const c = await configurazione();
  if (!c) { S.fase = 'config'; disegna(); return; }
  b = c.prova ? creaBackendLocale() : creaBackendFirebase(c.config, c.emu);
  L = creaLogica(b, chi);
  const err = (e) => { S.errore = spiega(e); disegna(); };
  b.onUtente((u) => {
    if (S.fase === 'dentro') { location.reload(); return; } // uscita: si riparte puliti
    stop.forEach((f) => f()); stop = [];
    Object.assign(S, { utente: u, accesso: null, op: null, scheda: null, errore: '', fase: u ? 'attesa' : 'entra' });
    if (u) {
      stop.push(b.guardaDoc(`accessi/${u.mail}`, async (a) => {
        if (a) {
          S.accesso = a;
          if (S.fase !== 'dentro') entraInLaboratorio();
          disegna();
          return;
        }
        // tolto dall'elenco mentre l'app è aperta: si riparte da zero
        if (S.fase === 'dentro') { location.reload(); return; }
        try { S.fase = (await b.leggi('config/setup')) ? 'negato' : 'setup'; } catch (e) { err(e); }
        disegna();
      }, err));
    }
    disegna();
  }, err);
}

function entraInLaboratorio() {
  S.fase = 'dentro';
  const err = (e) => avviso(spiega(e));
  const g = (...a) => stop.push(b.guarda(...a, err));
  const sospesi = {};
  const lavori = (k) => (l, meta) => {
    S[k] = l; sospesi[k] = meta.inSospeso; S.inSospeso = Object.values(sospesi).some(Boolean);
    disegna(); numera();
  };
  g('operatori', [], (l) => {
    S.operatori = l.sort((a, c) => a.nome.localeCompare(c.nome));
    scegliOperatoreIniziale(); disegna();
  });
  g('accessi', [], (l) => { S.accessi = l; disegna(); });
  g('backup', [], (l) => { S.backup = l.sort((a, c) => c.il - a.il); disegna(); });
  stop.push(b.guardaDoc('config/categorie', (c) => {
    if (c) S.categorie = c.elenco; else if (S.accesso.admin) segnala(L.completaConfigurazione());
    disegna();
  }, err));
  g('lavori', [['aperto', '==', true]], lavori('aperti'));
  g('lavori', [['apertoIl', '>=', periodo('mese').da]], lavori('mese'));
  g('lavori', [['chiusoIl', '>=', Date.now() - 30 * 86400000]], lavori('chiusi'));
  setTimeout(manutenzione, 8000);
}

function scegliOperatoreIniziale() {
  if (S.op) { S.op = S.operatori.find((o) => o.id === S.op.id && o.attivo) || null; if (S.op) return; }
  const id = memo.get('op') ?? S.accesso?.op;
  S.op = S.operatori.find((o) => o.id === id && o.attivo) || null;
}
function impostaOperatore(id) {
  S.op = S.operatori.find((o) => o.id === id) || null;
  memo.set('op', S.op ? S.op.id : '');
  disegna();
}

// PC condiviso: dopo 10 minuti fermi richiede chi sta lavorando.
let ultimoGesto = Date.now();
for (const e of ['pointerdown', 'keydown']) {
  addEventListener(e, () => {
    if (S.fase === 'dentro' && memo.get('condiviso') && Date.now() - ultimoGesto > 600000) impostaOperatore('');
    ultimoGesto = Date.now();
  }, true);
}

const uniti = () => [...new Map([...S.chiusi, ...S.mese, ...S.aperti].map((l) => [l.id, l])).values()].filter((l) => !l.eliminato);
const trova = (id) => [S.aperti, S.mese, S.chiusi, S.archivio?.lavori || [], S.cestino || [], S.conti.lavori || []]
  .map((x) => x.find((l) => l.id === id)).filter(Boolean).sort((a, c) => c.modIl - a.modIl)[0];

const inNumerazione = new Set();
const tentativi = {};
function numera() {
  if (!S.linea) return;
  for (const l of [...S.aperti, ...S.mese, ...S.chiusi]) {
    if (l.numero || inNumerazione.has(l.id)) continue;
    // lo fa chi l'ha inserito; gli altri solo se è rimasto indietro
    if (l.creatoMail !== S.utente.mail && Date.now() - l.apertoIl < 120000) continue;
    inNumerazione.add(l.id);
    L.assegnaNumero(l.id).catch((e) => console.warn('numero', e))
      // un lavoro appena inserito può non essere ancora arrivato al server: si riprova, sempre più di rado
      .finally(() => {
        tentativi[l.id] = (tentativi[l.id] || 0) + 1;
        setTimeout(() => { inNumerazione.delete(l.id); numera(); }, Math.min(60000, 1000 * 2 ** tentativi[l.id]));
      });
  }
}

// ---------- manutenzione: versione, orologio, backup ----------
let controllata = 0; // ultimo controllo versione
async function controllaVersione() {
  if (Date.now() - controllata < 60000) return;
  controllata = Date.now();
  try {
    const t0 = Date.now();
    const r = await fetch('versione.json', { cache: 'no-store' });
    const server = Date.parse(r.headers.get('date') || '');
    if (server) S.orologio = Math.round((t0 + (Date.now() - t0) / 2 - server) / 60000);
    if (r.ok) S.aggiorna = (await r.json()).v !== __BUILD__;
    disegna();
    // se nessuno sta usando la pagina si aggiorna da sola
    if (S.aggiorna && !S.scheda && !S.domanda && !S.inSospeso && !S.occupato && (document.hidden || Date.now() - ultimoGesto > 60000)) location.reload();
  } catch { /* senza rete */ }
}
let inManutenzione = false;
async function manutenzione() {
  if (inManutenzione || S.fase !== 'dentro' || !S.linea) return;
  inManutenzione = true;
  try {
    if (!S.backup.some((x) => x.id === giornoIso(Date.now()) && x.completo)) {
      if (await L.backup()) await L.pulisciBackup();
    }
    await copiaSuCartella();
  } catch (e) { console.warn('backup', e); } finally { inManutenzione = false; disegna(); }
}
async function copiaSuCartella(conGesto) {
  const dir = await cartella.leggiCartella();
  S.dir = dir;
  if (!dir) { S.dirStato = ''; return; }
  const p = conGesto ? await cartella.chiediPermesso(dir) : await cartella.permesso(dir);
  S.dirStato = p === 'granted' ? 'ok' : 'permesso';
  if (p !== 'granted') return;
  const ultimo = (await b.elenca('backup')).filter((x) => x.completo).sort((a, c) => c.il - a.il)[0];
  if (!ultimo) return;
  const nome = `labpegaso-${ultimo.id}.json`;
  try {
    if (!(await cartella.esisteFile(dir, nome))) await cartella.scriviFile(dir, nome, await L.leggiBackup(ultimo.id));
    memo.set('cartella-il', String(Date.now()));
  } catch (e) { S.dirStato = 'errore'; console.warn('cartella', e); }
}
setInterval(() => { manutenzione(); numera(); controllaVersione(); }, 10 * 60000);
document.addEventListener('visibilitychange', () => { controllaVersione(); if (!document.hidden) manutenzione(); });
addEventListener('online', () => { S.linea = true; disegna(); numera(); });
addEventListener('offline', () => { S.linea = false; disegna(); });

function scarica(nome, contenuto, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenuto], { type: tipo }));
  a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// ---------- azioni sui lavori ----------
async function conOperatore() {
  if (S.op) return true;
  const id = await chiedi('Chi sta lavorando?', '', S.operatori.filter((o) => o.attivo).map((o) => ({ v: o.id, t: o.nome })));
  if (id) impostaOperatore(id);
  return !!id;
}
async function cambiaStato(l, stato) {
  if (!(await conOperatore())) { disegna(); return; }
  const campi = { stato };
  if (stato === 'chiuso' && S.categorie.find((c) => c.id === l.cat)?.esito && !l.esito) {
    const e = await chiedi('Com\'è andata?', nomeLavoro(l), ESITI);
    if (!e) { disegna(); return; }
    campi.esito = e;
  }
  segnala(L.modifica(trova(l.id) || l, campi, nomi));
}
const nomeLavoro = (l) => [l.numero, l.tipo || nomi.categoria(l.cat), l.modello, l.cliente].filter(Boolean).join(' · ');

function apriNuovo(cat) {
  const c = S.categorie.find((x) => x.id === (cat || S.f.cat)) || S.categorie[0];
  if (!c) return;
  S.scheda = { id: null, campi: { cat: c.id, tipo: '', qta: 1, stato: 'da_fare', apertoIl: Date.now(), assegnato: S.op?.id || '' }, toccati: false };
  disegna();
}
function apriScheda(l) { S.scheda = { id: l.id, campi: {}, toccati: false }; disegna(); }
async function chiudiScheda() {
  if (S.scheda?.toccati && !(await chiedi('Ci sono modifiche non salvate', '', [{ v: 1, t: 'Chiudi senza salvare', rosso: true }], 'Continua a scrivere'))) return;
  S.scheda = null; disegna();
}
async function salvaScheda(ancora) {
  const s = S.scheda;
  if (!s || s.salvando) return;
  s.salvando = true;
  try {
    if (!(await conOperatore())) return;
    const campi = { ...s.campi };
    for (const k of Object.keys(campi)) if (typeof campi[k] === 'string') campi[k] = campi[k].trim();
    if ('qta' in campi) campi.qta = Math.min(999, Math.max(1, Math.round(campi.qta) || 1));
    if (s.id) {
      const l = trova(s.id);
      if (!l) throw new Error('Questo lavoro non è più disponibile.');
      if (campi.stato === 'chiuso' && l.stato !== 'chiuso' && S.categorie.find((c) => c.id === (campi.cat || l.cat))?.esito && !(campi.esito ?? l.esito)) {
        campi.esito = await chiedi('Com\'è andata?', nomeLavoro(l), ESITI);
        if (!campi.esito) return;
      }
      segnala(L.modifica(l, campi, nomi));
    } else {
      const cat = S.categorie.find((c) => c.id === campi.cat);
      if (campi.stato === 'chiuso' && cat.esito && !campi.esito) {
        campi.esito = await chiedi('Com\'è andata?', '', ESITI);
        if (!campi.esito) return;
      }
      segnala(L.crea(campi, cat).fine);
      avviso(`Inserito in ${cat.nome}`);
    }
    if (ancora) { apriNuovo(campi.cat); S.scheda.campi.tipo = campi.tipo; requestAnimationFrame(() => document.querySelector('#f-cliente')?.focus()); } else S.scheda = null;
  } catch (e) { avviso(spiega(e)); } finally { s.salvando = false; disegna(); }
}

// ---------- pezzi di pagina ----------
const scelta = (voci, valore, cambia, extra = {}) => html`
  <select id=${extra.id || nothing} aria-label=${extra.label || nothing} ?disabled=${extra.fermo}
    @change=${(e) => cambia(e.target.value)} @click=${(e) => e.stopPropagation()}>
    ${voci.map((o) => html`<option value=${o.v} .selected=${live(o.v === (valore ?? ''))}>${o.t}</option>`)}
  </select>`;

function pagina() {
  if (S.fase !== 'dentro') return html`${ingresso()}${domanda()}`;
  return html`
    ${testata()}${avvisi()}
    <main>${{ lavori: vistaLavori, conteggi: vistaConteggi, impostazioni: vistaImpostazioni }[S.vista]()}</main>
    ${S.scheda ? scheda() : nothing}${domanda()}`;
}

function ingresso() {
  const err = S.errore ? html`<p class="rosso" role="alert">${S.errore}</p>` : nothing;
  const esci = html`<button @click=${() => segnala(b.esci())}>Usa un altro account</button>`;
  switch (S.fase) {
    case 'config': return html`<div class="centro"><h2>Configurazione mancante</h2>
      <p>Il progetto Firebase non ha ancora un'app Web collegata a questo sito, oppure manca la connessione.</p>
      <button @click=${() => location.reload()}>Riprova</button></div>`;
    case 'entra': return html`<div class="centro"><h2>Lab</h2>
      <button class="forte" @click=${async () => {
        S.errore = ''; disegna();
        try { await b.entra(); } catch (e) {
          if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) S.errore = spiega(e);
          disegna();
        }
      }}>Accedi con Google</button>${err}</div>`;
    case 'setup': return html`<div class="centro"><h2>Prima configurazione</h2>
      <p>Questo account (${S.utente.mail}) diventa l'amministratore. Chi sei?</p>
      <div class="scelte">${OPERATORI_INIZIALI.map((n) => html`<button ?disabled=${S.occupato} @click=${async () => {
        S.occupato = 'setup'; S.errore = ''; disegna();
        try { await L.configura(n); } catch (e) { S.errore = spiega(e); } finally { S.occupato = ''; disegna(); }
      }}>${n}</button>`)}</div>${err}${esci}</div>`;
    case 'negato': return html`<div class="centro"><h2>Account non abilitato</h2>
      <p>${S.utente.mail} non è nell'elenco. Chiedi all'amministratore di aggiungerlo: la pagina si sblocca da sola.</p>${esci}</div>`;
    default: return html`<div class="centro"><p>${S.linea ? 'Collegamento…' : 'Non c\'è connessione. Al primo accesso serve la rete.'}</p>${err}</div>`;
  }
}

function testata() {
  const vai = (v, t) => html`<button aria-current=${S.vista === v ? 'page' : nothing} @click=${() => { S.vista = v; if (v === 'conteggi') caricaConteggi(); disegna(); }}>${t}</button>`;
  const rete = b.prova ? 'Prova: dati solo in questo browser' : !S.linea ? 'Senza rete' : S.inSospeso ? 'Salvataggio…' : 'Aggiornato';
  return html`<header>
    <nav aria-label="Sezioni">${vai('lavori', 'Lavori')}${vai('conteggi', 'Conteggi')}${vai('impostazioni', 'Impostazioni')}</nav>
    <span class="rete" role="status">${rete}</span>
    <span class="op">${scelta([{ v: '', t: 'Operatore…' }, ...S.operatori.filter((o) => o.attivo).map((o) => ({ v: o.id, t: o.nome }))],
    S.op?.id, impostaOperatore, { label: 'Operatore', id: 'operatore' })}</span>
  </header>`;
}

function avvisi() {
  const r = [];
  if (S.aggiorna) r.push(html`<div class="avviso">È disponibile una nuova versione. <button @click=${() => location.reload()}>Aggiorna</button></div>`);
  if (!S.linea) r.push(html`<div class="avviso">Senza rete: puoi continuare, le modifiche partono appena torna.</div>`);
  if (Math.abs(S.orologio) >= 5) r.push(html`<div class="avviso rosso">L'orologio di questo dispositivo è ${S.orologio > 0 ? 'avanti' : 'indietro'} di ${Math.abs(S.orologio)} minuti: gli orari registrati saranno sbagliati.</div>`);
  if (S.dirStato === 'permesso') r.push(html`<div class="avviso">La copia sul PC è in pausa. <button @click=${() => segnala(copiaSuCartella(true).then(disegna))}>Riattiva</button></div>`);
  if (S.dirStato === 'errore') r.push(html`<div class="avviso rosso">Non riesco a scrivere nella cartella di backup del PC: controlla che esista ancora.</div>`);
  return r;
}

// ---------- vista Lavori ----------
const categorieVisibili = () => S.categorie.filter((c) => !c.nascosta);
let stopArchivio;
function filtraStato(v) {
  S.f.stato = v;
  stopArchivio?.(); stopArchivio = null; S.archivio = null;
  if (/^\d{4}$/.test(v)) {
    const y = Number(v);
    S.archivio = { lavori: null };
    stopArchivio = b.guarda('lavori', [['apertoIl', '>=', +new Date(y, 0, 1)], ['apertoIl', '<', +new Date(y + 1, 0, 1)]],
      (l) => { S.archivio = { lavori: l }; disegna(); }, (e) => avviso(spiega(e)));
  }
  disegna();
}

function vistaLavori() {
  const tutti = uniti();
  const { cat, stato, ass, q } = S.f;
  const inizioMese = periodo('mese').da;
  const anno = new Date().getFullYear();
  let l = S.archivio ? (S.archivio.lavori || []).filter((x) => !x.eliminato) : tutti;
  if (stato === 'aperti') l = l.filter((x) => x.stato !== 'chiuso');
  else if (!S.archivio) l = l.filter((x) => x.stato === stato);
  if (cat) l = l.filter((x) => x.cat === cat);
  if (ass) l = l.filter((x) => x.assegnato === ass);
  l = cerca(l, q).sort((a, c) => (stato === 'chiuso' ? c.chiusoIl - a.chiusoIl : ((c.urgente && c.stato !== 'chiuso') - (a.urgente && a.stato !== 'chiuso')) || c.apertoIl - a.apertoIl));
  return html`
    <div class="categorie">${categorieVisibili().map((c) => {
    const suoi = tutti.filter((x) => x.cat === c.id);
    return html`<div class="cat ${cat === c.id ? 'scelta' : ''}">
      <button class="vedi" aria-pressed=${cat === c.id} @click=${() => { S.f.cat = cat === c.id ? '' : c.id; disegna(); }}>
        ${c.nome}<b class="num">${somma(suoi.filter((x) => x.stato !== 'chiuso'))}</b>
        <span class="tenue num">${somma(suoi.filter((x) => x.apertoIl >= inizioMese))} questo mese</span></button>
      <button class="piu" aria-label="Aggiungi in ${c.nome}" title="Aggiungi" @click=${() => apriNuovo(c.id)}>+</button></div>`;
  })}</div>
    <div class="filtri">
      <button class="forte" title="Tasto N" @click=${() => apriNuovo()}>Nuovo</button>
      <input type="search" id="cerca" placeholder="Cerca cliente, seriale, numero…" aria-label="Cerca" .value=${live(q)} @input=${(e) => { S.f.q = e.target.value; disegna(); }}>
      ${scelta([{ v: 'aperti', t: 'Tutti gli aperti' }, ...STATI.slice(0, 4), { v: 'chiuso', t: 'Chiusi (30 giorni)' },
    ...Array.from({ length: Math.max(1, anno - 2025) }, (_, i) => ({ v: String(anno - i), t: `Archivio ${anno - i}` }))], stato, filtraStato, { label: 'Stato', id: 'f-stato' })}
      ${scelta([{ v: '', t: 'Assegnati a tutti' }, ...S.operatori.map((o) => ({ v: o.id, t: o.nome }))], ass, (v) => { S.f.ass = v; disegna(); }, { label: 'Assegnato a' })}
    </div>
    ${tabellaLavori(l, S.archivio && !S.archivio.lavori ? 'Caricamento…' : q || cat || ass || stato !== 'aperti' ? 'Nessun lavoro con questi filtri.' : 'Nessun lavoro aperto. Usa "Nuovo" per inserire il primo.')}`;
}

function tabellaLavori(l, vuoto) {
  if (!l.length) return html`<div class="tabella vuoto">${vuoto}</div>`;
  const mostra = l.slice(0, 400);
  return html`<div class="tabella"><table class="lavori">
    <thead><tr><th>Ingresso</th><th>Dispositivo</th><th>Descrizione</th><th>Assegnato</th><th>Stato</th><th>Ultima modifica</th></tr></thead>
    <tbody>${mostra.map((x) => html`<tr @click=${() => apriScheda(x)}>
      <td class="c-num num">${data(x.apertoIl)}<small>${x.numero || 'senza numero'}</small></td>
      <td class="c-chi"><button class="nudo" style="padding:0;min-height:0;white-space:normal;text-align:left">${[x.tipo || nomi.categoria(x.cat), x.modello].filter(Boolean).join(' ')}${x.qta > 1 ? ` × ${x.qta}` : ''}</button>
        ${x.urgente ? html` <span class="urg">urgente</span>` : nothing}<small>${[S.f.cat || !x.tipo ? '' : nomi.categoria(x.cat), x.cliente].filter(Boolean).join(' · ')}</small></td>
      <td class="c-descr"><div class="descr">${x.descr}</div>${avanzamento(x)}</td>
      <td class="c-ass">${x.assegnato ? nomi.operatore(x.assegnato) : html`<span class="tenue">—</span>`}</td>
      <td class="c-stato">${x.eliminato ? 'Nel cestino' : scelta(STATI, x.stato, (v) => cambiaStato(x, v), { label: `Stato ${x.numero || ''}` })}
        ${x.esito ? html`<small>${testo(ESITI, x.esito)}</small>` : nothing}</td>
      <td class="c-mod">${x.modDa}<small class="num">${dataOra(x.modIl)}</small></td></tr>`)}</tbody></table></div>
    ${l.length > mostra.length ? html`<p class="tenue">Mostrati i primi ${mostra.length} di ${l.length}: usa la ricerca per restringere.</p>` : nothing}`;
}
function avanzamento(x) {
  const c = Object.values(x.check || {});
  return c.length && x.stato !== 'chiuso' ? html`<small class="num">${c.filter((k) => k.f).length} di ${c.length} passaggi</small>` : nothing;
}

// ---------- scheda ----------
function scheda() {
  const s = S.scheda;
  const l = s.id ? trova(s.id) : null;
  if (s.id && !l) return html`<dialog class="piccolo" @cancel=${(e) => e.preventDefault()}><div class="corpo"><p>Questo lavoro è stato eliminato.</p>
    <button @click=${() => { S.scheda = null; disegna(); }}>Chiudi</button></div></dialog>`;
  const v = (k) => s.campi[k] ?? l?.[k] ?? '';
  const metti = (k, x) => { s.campi[k] = x; s.toccati = true; disegna(); };
  const cat = S.categorie.find((c) => c.id === v('cat'));
  const testoCampo = (k, extra = {}) => html`<label class=${extra.classe || ''}>${CAMPI[k] && (extra.nome || CAMPI[k])}
    <input id="f-${k}" type=${extra.tipo || 'text'} list=${extra.lista || nothing} inputmode=${extra.im || nothing} min=${extra.min || nothing}
      maxlength="200" autocomplete="off" .value=${live(String(v(k)))} @input=${(e) => metti(k, e.target.value)}></label>`;
  const area = (k, nome) => html`<label class="largo">${nome}<textarea id="f-${k}" rows="3" maxlength="4000" .value=${live(v(k))} @input=${(e) => metti(k, e.target.value)}></textarea></label>`;
  const clienti = [...new Set(uniti().map((x) => x.cliente).filter(Boolean))].slice(0, 300);
  const sceltaCat = S.categorie.filter((c) => !c.nascosta || c.id === v('cat')).map((c) => ({ v: c.id, t: c.nome }));
  return html`<dialog aria-labelledby="titolo-scheda" @cancel=${(e) => { e.preventDefault(); chiudiScheda(); }}>
    <form @submit=${(e) => { e.preventDefault(); salvaScheda(); }}>
    <div class="testa"><h2 id="titolo-scheda">${l ? nomeLavoro(l) : 'Nuovo lavoro'}</h2><button type="button" class="nudo" @click=${chiudiScheda}>Chiudi</button></div>
    <div class="corpo">
      <div class="campi">
        <label>Categoria${scelta(sceltaCat, v('cat'), (x) => metti('cat', x), { id: 'f-cat' })}</label>
        ${cat?.tipi?.length ? html`<label>Tipo${scelta([{ v: '', t: '—' }, ...new Set([...cat.tipi, v('tipo')].filter(Boolean))].map((t) => (t.v === undefined ? { v: t, t } : t)), v('tipo'), (x) => metti('tipo', x), { id: 'f-tipo' })}</label>` : testoCampo('tipo')}
        <label>Quantità<input id="f-qta" type="number" min="1" max="999" .value=${live(String(v('qta')))} @input=${(e) => metti('qta', Number(e.target.value))}></label>
        ${testoCampo('cliente', { lista: 'clienti', classe: 'meta' })}${testoCampo('telefono', { tipo: 'tel', classe: 'meta' })}
        ${testoCampo('modello', { nome: 'Marca e modello', classe: 'meta' })}${testoCampo('seriale', { classe: 'meta' })}
        ${area('descr', cat?.esito ? 'Difetto segnalato' : 'Lavoro da fare')}
        ${area('note', 'Note interne')}
        <label>Stato${scelta(STATI, v('stato'), (x) => metti('stato', x), { id: 'f-statolav' })}</label>
        <label>Assegnato a${scelta([{ v: '', t: '—' }, ...S.operatori.filter((o) => o.attivo || o.id === v('assegnato')).map((o) => ({ v: o.id, t: o.nome }))], v('assegnato'), (x) => metti('assegnato', x), { id: 'f-assegnato' })}</label>
        <label>Ingresso<input type="datetime-local" .value=${live(perInput(v('apertoIl')))} @change=${(e) => { const t = +new Date(e.target.value); if (t) metti('apertoIl', t); }}></label>
        ${cat?.esito && v('stato') === 'chiuso' ? html`<label>Esito${scelta([{ v: '', t: '—' }, ...ESITI], v('esito'), (x) => metti('esito', x), { id: 'f-esito' })}</label>` : nothing}
        <label class="spunta"><input type="checkbox" .checked=${live(!!v('urgente'))} @change=${(e) => metti('urgente', e.target.checked)}>Urgente</label>
      </div>
      <datalist id="clienti">${clienti.map((c) => html`<option value=${c}></option>`)}</datalist>
      ${l && Object.keys(l.check || {}).length ? html`<div><h3>Passaggi</h3>${Object.keys(l.check).sort((a, c) => a.slice(1) - c.slice(1)).map((k) => html`
        <label class="spunta"><input type="checkbox" .checked=${live(l.check[k].f)} ?disabled=${l.eliminato} @change=${async (e) => {
          const f = e.target.checked;
          if (await conOperatore()) segnala(L.spunta(l, k, f)); else disegna();
        }}>${l.check[k].t}</label>`)}</div>` : nothing}
      ${l ? html`<div><h3>Storia</h3><ul class="storia">${[...l.storia].reverse().map((x) => html`<li><b>${x.op}</b> <span class="tenue num" title=${x.mail}>${dataOra(x.il)}</span><br>${x.cosa}</li>`)}</ul></div>` : nothing}
    </div>
    <div class="piede">
      ${l && !l.eliminato ? html`<button type="button" class="sx nudo rosso" @click=${async () => {
        if (!(await chiedi('Spostare nel cestino?', nomeLavoro(l), [{ v: 1, t: 'Sposta nel cestino', rosso: true }])) || !(await conOperatore())) return;
        segnala(L.cestina(l, true)); S.scheda = null; disegna();
      }}>Elimina</button>` : nothing}
      ${l?.eliminato ? html`<button type="button" class="forte" @click=${async () => { if (await conOperatore()) { segnala(L.cestina(l, false)); S.cestino = null; S.scheda = null; disegna(); } }}>Riprendi dal cestino</button>`
    : html`${l ? nothing : html`<button type="button" @click=${() => salvaScheda(true)}>Salva e nuovo</button>`}<button class="forte">Salva</button>`}
    </div></form></dialog>`;
}

function domanda() {
  const d = S.domanda;
  if (!d) return nothing;
  return html`<dialog class="piccolo" aria-labelledby="titolo-domanda" @cancel=${(e) => { e.preventDefault(); d.fine(null); }}>
    <div class="corpo"><h2 id="titolo-domanda">${d.titolo}</h2>${d.corpo ? html`<p>${d.corpo}</p>` : nothing}
    <div class="scelte">${d.scelte.map((x) => html`<button type="button" class=${x.rosso ? 'rosso' : ''} @click=${() => d.fine(x.v)}>${x.t}</button>`)}
      ${d.annulla ? html`<button type="button" class="nudo" @click=${() => d.fine(null)}>${d.annulla}</button>` : nothing}</div></div></dialog>`;
}

// ---------- vista Conteggi ----------
let stopConti;
function caricaConteggi() {
  const { da, a } = periodo(S.conti.tipo, S.conti.sposta);
  stopConti?.(); S.conti.lavori = null;
  stopConti = b.guarda('lavori', [['apertoIl', '>=', da], ['apertoIl', '<', a]],
    (l) => { S.conti.lavori = l.filter((x) => !x.eliminato); disegna(); }, (e) => avviso(spiega(e)));
  disegna();
}
const tabConta = (titolo, righe, intest, esito) => html`<section class="pannello"><h2>${titolo}</h2>
  ${righe.length ? html`<div style="overflow-x:auto"><table><thead><tr><th>${intest}</th><th class="d">Entrati</th><th class="d">Aperti</th><th class="d">Chiusi</th>${esito ? html`<th class="d">Riparati</th><th class="d">Non riparati</th>` : nothing}</tr></thead>
  <tbody>${righe.map((r) => html`<tr><td>${r.k}</td><td class="d num"><b>${r.entrati}</b></td><td class="d num">${r.aperti}</td><td class="d num">${r.chiusi}</td>${esito ? html`<td class="d num">${r.ok}</td><td class="d num">${r.ko}</td>` : nothing}</tr>`)}</tbody></table></div>`
    : html`<p class="tenue">Niente in questo periodo.</p>`}</section>`;

function vistaConteggi() {
  const c = S.conti; const p = periodo(c.tipo, c.sposta);
  const l = c.lavori;
  const vai = (x) => { Object.assign(c, x); caricaConteggi(); };
  const usate = l ? S.categorie.filter((k) => l.some((x) => x.cat === k.id)) : [];
  return html`
    <div class="filtri">
      ${scelta([{ v: 'giorno', t: 'Giorno' }, { v: 'settimana', t: 'Settimana' }, { v: 'mese', t: 'Mese' }, { v: 'anno', t: 'Anno' }], c.tipo, (v) => vai({ tipo: v, sposta: 0 }), { label: 'Periodo', id: 'periodo' })}
      <button aria-label="Periodo precedente" @click=${() => vai({ sposta: c.sposta - 1 })}>‹</button>
      <b class="num">${p.titolo}</b>
      <button aria-label="Periodo successivo" ?disabled=${c.sposta >= 0} @click=${() => vai({ sposta: c.sposta + 1 })}>›</button>
      <button style="margin-left:auto" ?disabled=${!l?.length} @click=${() => esportaCsv(l, p.titolo)}>Esporta per Excel</button>
    </div>
    ${!l ? html`<p class="tenue">Caricamento…</p>` : html`
    ${tabConta('Per categoria', [...conta(l, (x) => nomi.categoria(x.cat)), ...(l.length ? [{ ...conta(l, () => 'Totale')[0] }] : [])], 'Categoria', true)}
    <div class="due">
      ${usate.map((k) => { const suoi = l.filter((x) => x.cat === k.id); return suoi.some((x) => x.tipo) ? tabConta(k.nome, conta(suoi, (x) => x.tipo || 'Senza tipo'), 'Tipo', k.esito) : nothing; })}
      ${tabConta('Per operatore assegnato', conta(l, (x) => (x.assegnato ? nomi.operatore(x.assegnato) : 'Nessuno')), 'Operatore')}
      ${c.tipo === 'anno' ? tabConta('Per mese', conta(l, (x) => new Date(x.apertoIl).getMonth()).sort((a, z) => a.k - z.k).map((r) => ({ ...r, k: MESI[r.k] })), 'Mese') : nothing}
    </div>
    <p class="tenue">Si contano le quantità in base alla data di ingresso, qualunque sia lo stato o l'esito.</p>`}`;
}
function esportaCsv(l, titolo) {
  const righe = [['Numero', 'Ingresso', 'Ora', 'Categoria', 'Tipo', 'Quantità', 'Cliente', 'Telefono', 'Marca e modello', 'Seriale', 'Descrizione', 'Note', 'Stato', 'Esito', 'Assegnato a', 'Inserito da', 'Chiuso il', 'Chiuso da', 'Modificato da', 'Modificato il'],
    ...[...l].sort((a, c) => a.apertoIl - c.apertoIl).map((x) => [x.numero, data(x.apertoIl), ora(x.apertoIl), nomi.categoria(x.cat), x.tipo, x.qta, x.cliente, x.telefono, x.modello, x.seriale, x.descr, x.note,
      testo(STATI, x.stato), testo(ESITI, x.esito), x.assegnato ? nomi.operatore(x.assegnato) : '', x.creatoDa, x.chiusoIl ? dataOra(x.chiusoIl) : '', x.chiusoDa, x.modDa, dataOra(x.modIl)])];
  scarica(`lab ${titolo.replaceAll('/', '-')}.csv`, csv(righe), 'text/csv;charset=utf-8');
}

// ---------- vista Impostazioni ----------
const mailValida = (m) => /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(m);
function vistaImpostazioni() {
  const ad = S.accesso.admin;
  return html`<div class="due imp">${pUtenti(ad)}${pDispositivo()}${pBackup(ad)}${pCategorie(ad)}${pCestino(ad)}</div>`;
}
function pUtenti(ad) {
  const aggiungi = (e) => {
    e.preventDefault();
    const f = e.target; const nome = f.nome.value.trim();
    if (!nome) return;
    if (S.operatori.some((o) => o.nome.toLowerCase() === nome.toLowerCase())) { avviso('Questo nome c\'è già.'); return; }
    segnala(L.salvaOperatore(null, { nome, attivo: true })); f.reset();
  };
  const abilita = (e) => {
    e.preventDefault();
    const f = e.target; const m = f.mail.value.trim().toLowerCase();
    if (!mailValida(m)) { avviso('Controlla l\'email.'); return; }
    if (S.accessi.some((a) => a.id === m)) { avviso('Questa email è già abilitata.'); return; }
    segnala(L.salvaAccesso(m, { op: f.op.value, admin: false })); f.reset();
  };
  return html`<section class="pannello"><h2>Utenti</h2>
    <div>${S.operatori.map((o) => html`<div class="voce"><span class=${o.attivo ? '' : 'tenue'}>${o.nome}${o.attivo ? '' : ' (non attivo)'}</span>
      ${ad ? html`<button @click=${() => segnala(L.salvaOperatore(o.id, { nome: o.nome, attivo: !o.attivo }))}>${o.attivo ? 'Disattiva' : 'Riattiva'}</button>` : nothing}</div>`)}</div>
    ${ad ? html`<form class="riga" @submit=${aggiungi}><input name="nome" maxlength="40" placeholder="Nome nuovo utente" aria-label="Nome nuovo utente"><button>Aggiungi</button></form>` : nothing}
    <h3>Account Google abilitati</h3>
    <div>${S.accessi.map((a) => html`<div class="voce"><span>${a.id}<br><span class="tenue">${a.op ? nomi.operatore(a.op) : 'PC condiviso'}${a.admin ? ', amministratore' : ''}</span></span>
      ${ad && a.id !== S.utente.mail ? html`<button @click=${() => segnala(L.salvaAccesso(a.id, { op: a.op, admin: !a.admin }))}>${a.admin ? 'Togli admin' : 'Rendi admin'}</button>
        <button class="rosso" @click=${async () => { if (await chiedi('Togliere l\'accesso?', a.id, [{ v: 1, t: 'Togli accesso', rosso: true }])) segnala(L.togliAccesso(a.id)); }}>Togli</button>` : nothing}</div>`)}</div>
    ${ad ? html`<form class="riga" @submit=${abilita}><input name="mail" type="email" placeholder="Email Google" aria-label="Email Google">
      <select name="op" aria-label="Utente collegato" style="width:auto"><option value="">PC condiviso</option>${S.operatori.filter((o) => o.attivo).map((o) => html`<option value=${o.id}>${o.nome}</option>`)}</select><button>Abilita</button></form>` : html`<p class="tenue">Utenti e accessi li gestisce un amministratore.</p>`}
  </section>`;
}
function pDispositivo() {
  return html`<section class="pannello"><h2>Questo dispositivo</h2>
    <p>Collegato come ${S.utente.mail}</p>
    <label class="spunta"><input type="checkbox" .checked=${live(!!memo.get('condiviso'))} @change=${(e) => { memo.set('condiviso', e.target.checked ? '1' : null); disegna(); }}>
      PC condiviso: dopo 10 minuti fermi, richiedi l'operatore</label>
    ${installa ? html`<button @click=${() => { installa.prompt(); installa = null; disegna(); }}>Installa come app</button>` : nothing}
    <button @click=${async () => { if (!S.inSospeso || await chiedi('Ci sono modifiche non ancora inviate', 'Se esci adesso potrebbero restare indietro.', [{ v: 1, t: 'Esci lo stesso', rosso: true }])) { memo.set('op', null); segnala(b.esci()); } }}>Esci</button>
    <p class="tenue">Versione ${__BUILD__}</p></section>`;
}
function pBackup(ad) {
  const ultimo = S.backup.find((x) => x.completo);
  const fai = async (nome, f) => { S.occupato = nome; disegna(); try { await f(); } catch (e) { if (e.name !== 'AbortError') avviso(spiega(e)); } finally { S.occupato = ''; disegna(); } };
  const adesso = () => fai('backup', async () => {
    const id = await L.backup(`${giornoIso(Date.now())}-${ora(Date.now()).replace(':', '')}`);
    await copiaSuCartella(); avviso(id ? 'Backup fatto' : 'C\'è già un backup di questo minuto');
  });
  const scaricaUltimo = () => fai('scarica', async () => scarica(`labpegaso-${ultimo.id}.json`, await L.leggiBackup(ultimo.id), 'application/json'));
  const ripristina = (json) => fai('ripristino', async () => {
    const cf = await L.confronta(json);
    if (!cf.mancanti.length && !cf.diversi.length) { avviso('Il backup è uguale ai dati attuali'); return; }
    const scelte = [];
    if (cf.mancanti.length) scelte.push({ v: 'm', t: `Rimetti solo i mancanti (${cf.mancanti.length})` });
    if (cf.diversi.length) scelte.push({ v: 't', t: `Riporta anche i modificati (${cf.diversi.length})`, rosso: true });
    const s = await chiedi(`Ripristino dal ${dataOra(cf.il)}`, 'I lavori inseriti dopo il backup restano come sono.', scelte);
    if (!s || !(await conOperatore())) return;
    await L.ripristina(cf, s === 't'); avviso('Ripristino completato');
  });
  const dir = S.dir;
  return html`<section class="pannello"><h2>Backup</h2>
    <p>${ultimo ? html`Ultimo: <span class="num">${dataOra(ultimo.il)}</span>, ${ultimo.n} lavori` : 'Ancora nessun backup: il primo parte da solo tra poco.'}</p>
    <p class="tenue">Automatico ogni giorno, alla prima apertura. Restano gli ultimi 14 giorni e uno al mese per un anno.</p>
    <div class="riga"><button ?disabled=${S.occupato || !S.linea} @click=${adesso}>${S.occupato === 'backup' ? 'In corso…' : 'Fai ora'}</button>
      <button ?disabled=${S.occupato || !ultimo} @click=${scaricaUltimo}>Scarica</button></div>
    <h3>Copia automatica su questo PC</h3>
    ${!cartella.cartellaPossibile ? html`<p class="tenue">Disponibile da PC con Chrome o Edge.</p>` : dir
    ? html`<div class="voce"><span>Cartella: ${dir.name}</span><button @click=${() => fai('cartella', async () => { await cartella.togliCartella(); S.dir = null; S.dirStato = ''; })}>Smetti</button></div>`
    : html`<div class="riga"><button @click=${() => fai('cartella', async () => { await cartella.scegliCartella(); await copiaSuCartella(true); avviso('Cartella collegata'); })}>Scegli cartella</button></div>
      <p class="tenue">Va bene anche una cartella OneDrive o di rete.</p>`}
    ${ad ? html`<h3>Ripristino</h3><div class="riga">
      ${scelta([{ v: '', t: 'Da un backup…' }, ...S.backup.filter((x) => x.completo).map((x) => ({ v: x.id, t: `${dataOra(x.il)} (${x.n})` }))], '', (id) => id && fai('ripristino', async () => { const j = await L.leggiBackup(id); await ripristina(j); }), { label: 'Ripristina da un backup' })}
      <button @click=${(e) => e.target.nextElementSibling.click()}>Da file</button>
      <input type="file" accept=".json,application/json" hidden @change=${async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) ripristina(await f.text()); }}></div>` : nothing}
  </section>`;
}
function pCategorie(ad) {
  const salva = (elenco) => segnala(L.salvaCategorie(elenco));
  const cambia = (id, x) => salva(S.categorie.map((c) => (c.id === id ? { ...c, ...x } : c)));
  const righe = (t) => [...new Set(t.split('\n').map((x) => x.trim()).filter(Boolean))].slice(0, 40);
  const nuove = CATEGORIE_SUGGERITE.filter((c) => !S.categorie.some((x) => x.id === c.id));
  const sposta = (i) => { const e = [...S.categorie]; [e[i - 1], e[i]] = [e[i], e[i - 1]]; salva(e); };
  return html`<section class="pannello"><h2>Categorie</h2>
    <div>${S.categorie.map((c, i) => html`<div class="voce"><span class=${c.nascosta ? 'tenue' : ''}>${c.nome}${c.nascosta ? ' (nascosta)' : ''}</span>
      ${ad ? html`${i ? html`<button aria-label="Sposta su ${c.nome}" @click=${() => sposta(i)}>↑</button>` : nothing}
        <button @click=${() => { S.catAperta = S.catAperta === c.id ? null : c.id; disegna(); }}>${S.catAperta === c.id ? 'Chiudi' : 'Modifica'}</button>
        <button @click=${() => cambia(c.id, { nascosta: !c.nascosta })}>${c.nascosta ? 'Mostra' : 'Nascondi'}</button>` : nothing}
      ${ad && S.catAperta === c.id ? html`<form style="flex-basis:100%" class="campi" @submit=${(e) => {
        e.preventDefault(); const f = e.target; const nome = f.nome.value.trim();
        if (!nome) return;
        cambia(c.id, { nome, tipi: righe(f.tipi.value), check: righe(f.check.value), esito: f.esito.checked }); S.catAperta = null; disegna();
      }}>
        <label class="largo">Nome<input name="nome" maxlength="40" value=${c.nome}></label>
        <label class="meta">Tipi, uno per riga<textarea name="tipi" rows="6">${c.tipi.join('\n')}</textarea></label>
        <label class="meta">Passaggi, uno per riga<textarea name="check" rows="6">${c.check.join('\n')}</textarea></label>
        <label class="spunta largo"><input type="checkbox" name="esito" ?checked=${c.esito}>Alla chiusura chiedi se è riparato</label>
        <div class="largo"><button class="forte">Salva</button> <span class="tenue">I passaggi nuovi valgono per i prossimi lavori.</span></div></form>` : nothing}</div>`)}</div>
    ${ad ? html`<form class="riga" @submit=${(e) => {
      e.preventDefault(); const f = e.target; const nome = f.nome.value.trim(); if (!nome) return;
      salva([...S.categorie, { id: b.nuovoId(), nome, tipi: [], esito: false, check: [] }]); f.reset();
    }}><input name="nome" maxlength="40" placeholder="Nuova categoria" aria-label="Nuova categoria"><button>Aggiungi</button></form>
    ${nuove.length ? html`<h3>Suggerite</h3><div class="riga">${nuove.map((c) => html`<button @click=${() => salva([...S.categorie, c])}>+ ${c.nome}</button>`)}</div>` : nothing}` : nothing}
  </section>`;
}
let stopCestino;
function pCestino(ad) {
  return html`<section class="pannello"><h2>Cestino</h2>
    ${!S.cestino ? html`<div class="riga"><button @click=${() => { stopCestino?.(); stopCestino = b.guarda('lavori', [['eliminato', '==', true]], (l) => { S.cestino = l.sort((a, c) => c.modIl - a.modIl); disegna(); }, (e) => avviso(spiega(e))); }}>Mostra lavori eliminati</button></div>`
    : S.cestino.length ? html`<div>${S.cestino.map((l) => html`<div class="voce"><span>${nomeLavoro(l)}<br><span class="tenue num">${l.modDa}, ${dataOra(l.modIl)}</span></span>
      <button @click=${async () => { if (await conOperatore()) segnala(L.cestina(l, false)); }}>Riprendi</button>
      ${ad ? html`<button class="rosso" @click=${async () => { if (await chiedi('Eliminare per sempre?', `${nomeLavoro(l)}. Resta solo nei backup già fatti.`, [{ v: 1, t: 'Elimina per sempre', rosso: true }])) segnala(L.eliminaPerSempre(l)); }}>Elimina</button>` : nothing}</div>`)}</div>` : html`<p class="tenue">Il cestino è vuoto.</p>`}
  </section>`;
}

// ---------- varie ----------
let installa = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installa = e; disegna(); });
addEventListener('keydown', (e) => {
  if (S.fase !== 'dentro' || S.vista !== 'lavori' || S.scheda || S.domanda || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.closest?.('input,select,textarea')) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); apriNuovo(); }
  if (e.key === '/') { e.preventDefault(); document.getElementById('cerca')?.focus(); }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
navigator.storage?.persist?.().catch(() => {});
controllaVersione();
avvia().catch((e) => { S.errore = spiega(e); disegna(); });
