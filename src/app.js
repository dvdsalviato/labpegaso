import { html, render, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { repeat } from 'lit-html/directives/repeat.js';
import {
  CATEGORIE_SUGGERITE, OPERATORI_INIZIALI, valore, somma, tabella, periodi, intervallo, csv,
  data, ora, dataOra, giornoIso, MESI,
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
  errore: '', utente: null, accesso: null, op: null, vista: 'conta',
  operatori: [], accessi: [], categorie: [], backup: [],
  mese: null, altro: null, cestino: null, quanti: 100,
  f: { periodo: '', cat: '', op: '', ordine: 'recenti' }, // periodo '' = mese in corso
  inSospeso: false, linea: navigator.onLine, aggiorna: false, orologio: 0, dirStato: '',
  domanda: null, catAperta: null, occupato: '',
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

/** Avviso in basso: resta fermo, poi sfuma e sparisce (tempi in style.css). Con il mouse sopra aspetta. */
function avviso(t, tasto, azione) {
  let el = document.getElementById('toast');
  const chiudi = () => { try { el.hidePopover(); } catch { /* browser senza popover */ } el.hidden = true; };
  if (!el) {
    el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status');
    if ('popover' in el) el.popover = 'manual';
    el.addEventListener('animationend', chiudi);
    document.body.append(el);
  }
  chiudi();
  el.textContent = t; el.className = tasto ? 'breve' : '';
  if (tasto) {
    const k = document.createElement('button');
    k.type = 'button'; k.textContent = tasto;
    k.onclick = () => { chiudi(); azione(); };
    el.append(k);
  }
  void el.offsetWidth; // fa ripartire la dissolvenza da capo a ogni avviso
  el.hidden = false;
  try { el.showPopover(); } catch { /* browser senza popover */ }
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
function chiedi(titolo, corpo, scelte, annulla = 'Annulla', campo = null) {
  S.domanda?.fine(null);
  return new Promise((fine) => {
    S.domanda = { titolo, corpo, scelte, annulla, campo, fine: (v) => { S.domanda = null; disegna(); fine(v); } };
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
    Object.assign(S, { utente: u, accesso: null, op: null, errore: '', fase: u ? 'attesa' : 'entra' });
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
  g('lavori', [['apertoIl', '>=', intervallo('').da]], (l, meta) => {
    S.mese = l.filter((x) => !x.eliminato); S.inSospeso = meta.inSospeso; disegna();
  });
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
    if (S.aggiorna && !S.domanda && !trascina && !S.inSospeso && !S.occupato && (document.hidden || Date.now() - ultimoGesto > 60000)) location.reload();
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
setInterval(() => { manutenzione(); controllaVersione(); disegna(); }, 10 * 60000);
document.addEventListener('visibilitychange', () => { controllaVersione(); if (!document.hidden) manutenzione(); });
addEventListener('online', () => { S.linea = true; disegna(); });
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
async function aggiungi(cat) {
  if (!(await conOperatore())) return;
  const { id, fine } = L.segna(cat);
  segnala(fine);
  avviso(`+1 ${nomi.categoria(cat)}`, 'Aggiungi nota', () => {
    const l = S.mese.find((x) => x.id === id);
    if (l) annota(l);
  });
}
async function annota(l) {
  // le note già usate nella categoria vengono suggerite mentre si scrive
  const usate = [...new Set([...S.mese, ...(S.altro || [])].filter((x) => x.cat === l.cat && x.nota).map((x) => x.nota))].slice(0, 100);
  const t = await chiedi('Cos\'è stato fatto?', `${nomi.categoria(l.cat)}, ${dataOra(l.apertoIl)}`, [], 'Annulla', { valore: l.nota || '', usate });
  if (t === null || !mia(l)) return;
  const nota = t.trim().replace(/\s+/g, ' ');
  if (nota !== (l.nota || '')) segnala(L.annota(l, nota));
}
// Ognuno toglie solo le proprie righe: quelle dell'operatore scelto in alto.
const mia = (l) => !!S.op && nomeOp(l) === S.op.nome;
const ultimaMia = (cat) => S.mese.filter((l) => l.cat === cat && l.apertoIl >= intervallo('').da && mia(l) && valore(l) > 0)
  .sort((a, c) => c.apertoIl - a.apertoIl)[0];
async function togli(cat) {
  if (!(await conOperatore())) return;
  const x = ultimaMia(cat);
  if (x) await cancella(x); else avviso(`${S.op.nome} non ha righe in ${nomi.categoria(cat)} questo mese`);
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
    <main>${S.vista === 'conta' ? vistaConta() : vistaImpostazioni()}</main>${domanda()}`;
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

const ingranaggio = html`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.1"/><path d="M10.3 3h3.4l.5 2.6 1.7.9 2.5-.9 1.7 2.9-2 1.7v1.9l2 1.7-1.7 2.9-2.5-.9-1.7 1-.5 2.6h-3.4l-.5-2.6-1.7-1-2.5.9-1.7-2.9 2-1.7v-1.9l-2-1.7 1.7-2.9 2.5.9 1.7-.9z"/></svg>`;
function testata() {
  const casa = S.vista === 'conta';
  const vai = (v) => { S.vista = v; scrollTo(0, 0); disegna(); };
  const rete = !S.linea ? 'Senza rete' : S.inSospeso ? 'Salvataggio in corso' : 'Tutto salvato';
  return html`<header>
    <button class="casa" aria-current=${casa ? 'page' : nothing} @click=${() => vai('conta')}>${casa ? '' : html`<span aria-hidden="true">‹ </span>`}Conteggio</button>
    ${b.prova ? html`<span class="tenue">Prova</span>` : nothing}
    <span class="rete ${!S.linea ? 'ferma' : S.inSospeso ? 'invia' : ''}" role="status" title=${rete}><span class="solo-voce">${rete}</span></span>
    <span class="op">${scelta([{ v: '', t: 'Operatore…' }, ...S.operatori.filter((o) => o.attivo).map((o) => ({ v: o.id, t: o.nome }))],
    S.op?.id, impostaOperatore, { label: 'Operatore', id: 'operatore' })}</span>
    <button class="nudo ingr" aria-label="Impostazioni" title="Impostazioni" aria-current=${casa ? nothing : 'page'} @click=${() => vai(casa ? 'impostazioni' : 'conta')}>${ingranaggio}</button>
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

// ---------- pagina unica: contatori, riepilogo, storico ----------
let stopAltro;
function scegliPeriodo(v) {
  S.f.periodo = v; S.quanti = 100;
  stopAltro?.(); stopAltro = null; S.altro = null;
  if (v) {
    const { da, a } = intervallo(v);
    stopAltro = b.guarda('lavori', [['apertoIl', '>=', da], ['apertoIl', '<', a]],
      (l) => { S.altro = l.filter((x) => !x.eliminato); disegna(); }, (e) => avviso(spiega(e)));
  }
  disegna();
}
// ---------- ordine delle categorie, proprio di ogni dispositivo ----------
let ordine = []; try { ordine = JSON.parse(memo.get('ordine')) || []; } catch { /* ordine di partenza */ }
let trascina = null; // { id, x, y, attivo, ids }
const posto = (elenco, id) => { const i = elenco.indexOf(id); return i < 0 ? 999 : i; };
const visibili = () => S.categorie.filter((c) => !c.nascosta).sort((a, c) => posto(ordine, a.id) - posto(ordine, c.id));
function salvaOrdine(ids) { ordine = ids; memo.set('ordine', JSON.stringify(ids)); disegna(); }
function sposta(ids, id, dove) {
  const r = ids.filter((x) => x !== id); r.splice(Math.max(0, dove), 0, id); return r;
}
function prendi(e, id) {
  const maniglia = e.target.closest('.maniglia');
  if (e.button || trascina || (!maniglia && (e.pointerType !== 'mouse' || e.target.closest('button')))) return;
  trascina = { id, x: e.clientX, y: e.clientY, attivo: false, ids: visibili().map((c) => c.id), punt: e.pointerId };
}
addEventListener('pointermove', (e) => {
  const t = trascina;
  if (!t || e.pointerId !== t.punt) return;
  if (!t.attivo) {
    if (Math.hypot(e.clientX - t.x, e.clientY - t.y) < 6) return;
    t.attivo = true; getSelection()?.removeAllRanges();
  }
  const sotto = document.elementFromPoint(e.clientX, e.clientY)?.closest('.conta')?.dataset.id;
  if (sotto && sotto !== t.id) t.ids = sposta(t.ids, t.id, t.ids.indexOf(sotto));
  disegna();
});
const lascia = (salva) => (e) => {
  const t = trascina;
  if (!t || (e.pointerId !== undefined && e.pointerId !== t.punt)) return;
  trascina = null;
  if (t.attivo && salva) salvaOrdine(t.ids); else disegna();
};
addEventListener('pointerup', lascia(true));
addEventListener('pointercancel', lascia(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape') lascia(false)(e); });
function frecce(e, id) {
  const passo = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  if (!passo) return;
  e.preventDefault();
  const ids = visibili().map((c) => c.id);
  salvaOrdine(sposta(ids, id, ids.indexOf(id) + passo));
  setTimeout(() => document.querySelector(`.conta[data-id="${CSS.escape(id)}"] .maniglia`)?.focus());
}

const GIORNI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const nomeOp = (l) => l.creatoDa || '?';
const segnato = (n) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

function vistaConta() {
  if (!S.mese) return html`<p class="tenue">Caricamento…</p>`;
  const meseOra = intervallo('');
  const delMese = S.mese.filter((l) => l.apertoIl >= meseOra.da);
  const oggi = giornoIso(Date.now());
  return html`
    <h1>${meseOra.titolo}</h1>
    <div class="contatori ${trascina?.attivo ? 'sposta' : ''}">${repeat(visibili(), (c) => c.id, (c) => {
    const suoi = delMese.filter((l) => l.cat === c.id);
    const n = somma(suoi);
    return html`<section class="conta ${trascina?.attivo && trascina.id === c.id ? 'presa' : ''}" aria-label=${c.nome} data-id=${c.id}
      style=${trascina?.attivo ? `order:${trascina.ids.indexOf(c.id)}` : ''} @pointerdown=${(e) => prendi(e, c.id)}>
      <h2>${c.nome}</h2>
      <button class="nudo maniglia" aria-label="Sposta ${c.nome}" title="Trascina per spostare" @keydown=${(e) => frecce(e, c.id)}></button>
      <b class="num">${n}</b>
      <span class="tenue num">${somma(suoi.filter((l) => giornoIso(l.apertoIl) === oggi))} oggi</span>
      <div class="tasti">
        <button aria-label="Togli 1 da ${c.nome}" title="Cancella la tua ultima riga" ?disabled=${S.op ? !ultimaMia(c.id) : !suoi.length} @click=${() => togli(c.id)}>−</button>
        <button class="forte" aria-label="Aggiungi 1 a ${c.nome}" @click=${() => aggiungi(c.id)}>+</button>
      </div></section>`;
  })}</div>
    ${riepilogo(S.f.periodo ? S.altro : delMese)}`;
}

function riepilogo(tutti) {
  const { periodo, cat, op, ordine } = S.f;
  const elenco = periodi();
  const titolo = intervallo(periodo).titolo;
  const nomiOp = [...new Set([...S.operatori.map((o) => o.nome), ...(tutti || []).map(nomeOp)])];
  const filtra = (x) => { Object.assign(S.f, x); S.quanti = 100; disegna(); };
  const l = (tutti || []).filter((x) => (!cat || x.cat === cat) && (!op || nomeOp(x) === op)).sort((a, c) => c.apertoIl - a.apertoIl);
  return html`
    <div class="filtri" role="group" aria-label="Filtri">
      ${scelta(elenco, periodo, scegliPeriodo, { label: 'Periodo', id: 'f-periodo' })}
      ${scelta([{ v: '', t: 'Tutte le categorie' }, ...S.categorie.map((c) => ({ v: c.id, t: c.nome }))], cat, (v) => filtra({ cat: v }), { label: 'Categoria', id: 'f-cat' })}
      ${scelta([{ v: '', t: 'Tutti gli operatori' }, ...nomiOp.map((n) => ({ v: n, t: n }))], op, (v) => filtra({ op: v }), { label: 'Filtra per operatore', id: 'f-op' })}
      ${scelta([{ v: 'recenti', t: 'Ordina: più recenti' }, { v: 'mese', t: 'Ordina: mese' }, { v: 'categoria', t: 'Ordina: categoria' }, { v: 'operatore', t: 'Ordina: operatore' }], ordine, (v) => filtra({ ordine: v }), { label: 'Ordina per', id: 'f-ordine' })}
    </div>
    ${!tutti ? html`<p class="tenue">Caricamento…</p>` : html`
    <div class="sotto">
      <section class="pannello"><h2>Storico</h2>${storico(l, titolo, elenco)}</section>
      <section class="pannello riep"><p id="totale"><b class="num">${somma(l)}</b> ${cat ? nomi.categoria(cat) : 'in totale'}${op ? `, ${op}` : ''}<br><span class="tenue">${titolo}</span></p>
        ${incrocio(l)}
        <button ?disabled=${!l.length} @click=${() => esportaCsv(l, titolo)}>Esporta per Excel</button></section>
    </div>`}`;
}

function incrocio(l) {
  if (!l.length) return nothing;
  const perMese = /^\d{4}$/.test(S.f.periodo);
  const t = tabella(l, (x) => x.cat, nomeOp);
  const griglia = (g, righe, prima) => html`<div class="scorri"><table>
    <thead><tr><th>${prima}</th>${g.colonne.map((c) => html`<th class="d">${c.t}</th>`)}<th class="d">Totale</th></tr></thead>
    <tbody>${righe.map((r) => html`<tr><td>${r.t}</td>${g.colonne.map((c) => html`<td class="d num">${g.n(r.k, c.k) || '–'}</td>`)}<td class="d num"><b>${g.n(r.k)}</b></td></tr>`)}</tbody></table></div>`;
  const ordCat = S.categorie.filter((c) => t.righe.includes(c.id)).map((c) => ({ k: c.id, t: c.nome }));
  const m = perMese && tabella(l, (x) => new Date(x.apertoIl).getMonth(), (x) => x.cat);
  return html`${griglia({ n: t.n, colonne: [...t.colonne].sort().map((k) => ({ k, t: k })) }, ordCat, 'Categoria')}
    ${m ? griglia({ n: m.n, colonne: ordCat }, [...m.righe].sort((a, c) => a - c).map((k) => ({ k, t: MESI[k] })), 'Mese') : nothing}`;
}

function giorno(ms) {
  const d = new Date(ms); const ieri = new Date(); ieri.setDate(ieri.getDate() - 1);
  if (giornoIso(ms) === giornoIso(Date.now())) return 'Oggi';
  if (giornoIso(ms) === giornoIso(+ieri)) return 'Ieri';
  return `${GIORNI[d.getDay()]} ${d.getDate()} ${MESI[d.getMonth()].toLowerCase()}`;
}

function storico(l, titolo, elenco) {
  if (!l.length) {
    const prima = !S.f.periodo && !S.f.cat && !S.f.op && elenco.find((x) => x.v && x.v.length > 4);
    return html`<p class="tenue">Niente in ${titolo}${S.f.cat || S.f.op ? ' con questi filtri' : ''}.</p>
      ${prima ? html`<div><button @click=${() => scegliPeriodo(prima.v)}>Vedi ${prima.t}</button></div>` : nothing}`;
  }
  const chiave = {
    recenti: (x) => giorno(x.apertoIl),
    mese: (x) => intervallo(giornoIso(x.apertoIl).slice(0, 7)).titolo,
    categoria: (x) => nomi.categoria(x.cat),
    operatore: nomeOp,
  }[S.f.ordine];
  const gruppi = new Map();
  for (const x of l) { const k = chiave(x); if (!gruppi.has(k)) gruppi.set(k, []); gruppi.get(k).push(x); }
  const ordinati = [...gruppi];
  if (S.f.ordine === 'categoria' || S.f.ordine === 'operatore') ordinati.sort((a, c) => a[0].localeCompare(c[0]));
  const perGiorno = S.f.ordine === 'recenti';
  let posto = S.quanti;
  return html`<div class="storico">${ordinati.map(([k, v]) => {
    const mostra = v.slice(0, Math.max(0, posto)); posto -= mostra.length;
    return html`${k ? html`<h3>${k} <span class="num">${somma(v)}</span></h3>` : nothing}
      ${mostra.length ? html`<ul>${repeat(mostra, (x) => x.id, (x) => html`<li class=${Date.now() - x.apertoIl < 3000 ? 'nuova' : ''}><span><b>${nomeOp(x)}</b> <span class="num ${valore(x) < 0 ? 'rosso' : ''}">${segnato(valore(x))}</span> ${x.nota ? html`<i title=${nomi.categoria(x.cat)}>${x.nota}</i>` : nomi.categoria(x.cat)}</span>
        <time class="tenue num">${perGiorno ? '' : `${data(x.apertoIl)} `}${ora(x.apertoIl)}</time>
        <button class="nudo" style=${mia(x) ? '' : 'visibility:hidden'} aria-label=${x.nota ? 'Modifica nota' : 'Aggiungi nota'} title=${x.nota ? 'Modifica nota' : 'Aggiungi nota'} @click=${() => annota(x)}>${matita}</button>
        <button class="nudo" style=${mia(x) ? '' : 'visibility:hidden'} aria-label="Cancella riga" title="Cancella riga" @click=${() => cancella(x)}>×</button></li>`)}</ul>` : nothing}`;
  })}</div>
  ${l.length > S.quanti ? html`<button @click=${() => { S.quanti += 200; disegna(); }}>Mostra altri</button>` : nothing}`;
}
const matita = html`<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 13.5l.7-3L10.8 2.900l2.300 2.300-7.600 7.600z"/></svg>`;
async function cancella(x) {
  if (!(await chiedi('Sei sicuro di voler cancellare?', rigaTesto(x), [{ v: 1, t: 'Cancella', rosso: true }])) || !mia(x)) return;
  segnala(L.cestina(x, true));
}
function esportaCsv(l, titolo) {
  scarica(`lab ${titolo}.csv`, csv([['Data', 'Ora', 'Categoria', 'Operatore', 'Quantità', 'Nota'],
    ...[...l].reverse().map((x) => [data(x.apertoIl), ora(x.apertoIl), nomi.categoria(x.cat), nomeOp(x), valore(x), x.nota || ''])]), 'text/csv;charset=utf-8');
}

function domanda() {
  const d = S.domanda;
  if (!d) return nothing;
  return html`<dialog class="piccolo" aria-labelledby="titolo-domanda" @cancel=${(e) => { e.preventDefault(); d.fine(null); }}>
    <div class="corpo"><h2 id="titolo-domanda">${d.titolo}</h2>${d.corpo ? html`<p>${d.corpo}</p>` : nothing}
    ${d.campo ? html`<form class="riga" @submit=${(e) => { e.preventDefault(); d.fine(e.target.testo.value); }}>
      <input name="testo" maxlength="120" autocomplete="off" autofocus list="note-usate" aria-label="Nota" placeholder="Es. sostituito SSD" value=${d.campo.valore}>
      <datalist id="note-usate">${d.campo.usate.map((x) => html`<option value=${x}></option>`)}</datalist>
      <button class="forte">Salva</button></form>` : nothing}
    <div class="scelte">${d.scelte.map((x) => html`<button type="button" class=${x.rosso ? 'rosso' : ''} @click=${() => d.fine(x.v)}>${x.t}</button>`)}
      ${d.annulla ? html`<button type="button" class="nudo" @click=${() => d.fine(null)}>${d.annulla}</button>` : nothing}</div></div></dialog>`;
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
    if (cf.mancanti.length) scelte.push({ v: 'm', t: `Rimetti solo le mancanti (${cf.mancanti.length})` });
    if (cf.diversi.length) scelte.push({ v: 't', t: `Riporta anche le modificate (${cf.diversi.length})`, rosso: true });
    const s = await chiedi(`Ripristino dal ${dataOra(cf.il)}`, 'Le righe inserite dopo il backup restano come sono.', scelte);
    if (!s || !(await conOperatore())) return;
    await L.ripristina(cf, s === 't'); avviso('Ripristino completato');
  });
  const dir = S.dir;
  return html`<section class="pannello"><h2>Backup</h2>
    <p>${ultimo ? html`Ultimo: <span class="num">${dataOra(ultimo.il)}</span>, ${ultimo.n} righe` : 'Ancora nessun backup: il primo parte da solo tra poco.'}</p>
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
  const nuove = CATEGORIE_SUGGERITE.filter((c) => !S.categorie.some((x) => x.id === c.id));
  return html`<section class="pannello"><h2>Categorie</h2>
    <div>${S.categorie.map((c) => html`<div class="voce"><span class=${c.nascosta ? 'tenue' : ''}>${c.nome}${c.nascosta ? ' (nascosta)' : ''}</span>
      ${ad ? html`<button @click=${() => { S.catAperta = S.catAperta === c.id ? null : c.id; disegna(); }}>${S.catAperta === c.id ? 'Annulla' : 'Rinomina'}</button>
        <button @click=${() => cambia(c.id, { nascosta: !c.nascosta })}>${c.nascosta ? 'Mostra' : 'Nascondi'}</button>` : nothing}
      ${ad && S.catAperta === c.id ? html`<form style="flex-basis:100%" class="riga" @submit=${(e) => {
        e.preventDefault(); const nome = e.target.nome.value.trim();
        if (!nome) return;
        cambia(c.id, { nome }); S.catAperta = null; disegna();
      }}><input name="nome" maxlength="40" aria-label="Nuovo nome" value=${c.nome}><button class="forte">Salva</button></form>` : nothing}</div>`)}</div>
    ${ad ? html`<form class="riga" @submit=${(e) => {
      e.preventDefault(); const f = e.target; const nome = f.nome.value.trim(); if (!nome) return;
      salva([...S.categorie, { id: b.nuovoId(), nome }]); f.reset();
    }}><input name="nome" maxlength="40" placeholder="Nuova categoria" aria-label="Nuova categoria"><button>Aggiungi</button></form>
    ${nuove.length ? html`<h3>Suggerite</h3><div class="riga">${nuove.map((c) => html`<button @click=${() => salva([...S.categorie, c])}>+ ${c.nome}</button>`)}</div>` : nothing}` : nothing}
  </section>`;
}
let stopCestino;
const rigaTesto = (l) => `${nomeOp(l)} ${segnato(valore(l))} ${nomi.categoria(l.cat)}${l.nota ? ` (${l.nota})` : ''}, ${dataOra(l.apertoIl)}`;
function pCestino(ad) {
  return html`<section class="pannello"><h2>Cestino</h2>
    ${!S.cestino ? html`<div class="riga"><button @click=${() => { stopCestino?.(); stopCestino = b.guarda('lavori', [['eliminato', '==', true]], (l) => { S.cestino = l.sort((a, c) => c.modIl - a.modIl); disegna(); }, (e) => avviso(spiega(e))); }}>Mostra righe cancellate</button></div>`
    : S.cestino.length ? html`<div>${S.cestino.map((l) => html`<div class="voce"><span>${rigaTesto(l)}<br><span class="tenue num">cancellata da ${l.modDa}, ${dataOra(l.modIl)}</span></span>
      ${mia(l) || ad ? html`<button @click=${async () => { if (await conOperatore()) segnala(L.cestina(l, false)); }}>Riprendi</button>` : nothing}
      ${ad ? html`<button class="rosso" @click=${async () => { if (await chiedi('Eliminare per sempre?', `${rigaTesto(l)}. Resta solo nei backup già fatti.`, [{ v: 1, t: 'Elimina per sempre', rosso: true }])) segnala(L.eliminaPerSempre(l)); }}>Elimina</button>` : nothing}</div>`)}</div>` : html`<p class="tenue">Il cestino è vuoto.</p>`}
  </section>`;
}

// ---------- varie ----------
let installa = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installa = e; disegna(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
navigator.storage?.persist?.().catch(() => {});
controllaVersione();
avvia().catch((e) => { S.errore = spiega(e); disegna(); });
