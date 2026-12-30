// Costanti e funzioni pure (nessun accesso a rete o pagina).

export const OPERATORI_INIZIALI = ['Giacomo', 'Edoardo', 'Davide'];

const elenco = (o) => Object.entries(o).map(([id, nome]) => ({ id, nome }));
export const CATEGORIE_INIZIALI = elenco({ rientri: 'Rientri', nuovi: 'Nuovi PC', assemblati: 'Assemblati', varie: 'Varie' });
// Proposte che si aggiungono con un tocco dalle Impostazioni.
export const CATEGORIE_SUGGERITE = elenco({
  garanzie: 'Garanzie / RMA', esterni: 'Interventi esterni', dati: 'Recupero dati',
  server: 'Server e reti', usato: 'Usato e ricondizionati', smaltimento: 'Da smaltire',
});

const due = (n) => String(n).padStart(2, '0');
export const giornoIso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`; };
export const data = (ms) => { const d = new Date(ms); return `${due(d.getDate())}/${due(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`; };
export const ora = (ms) => { const d = new Date(ms); return `${due(d.getHours())}:${due(d.getMinutes())}`; };
export const dataOra = (ms) => `${data(ms)} ${ora(ms)}`;

export const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];

const INIZIO = [2026, 11]; // dicembre 2026, primo mese di utilizzo

/** Intervallo [da, a) di '' (mese in corso), 'AAAA-MM' o 'AAAA'. */
export function intervallo(v, adesso = Date.now()) {
  const [y, m] = (v || giornoIso(adesso).slice(0, 7)).split('-').map(Number);
  return m ? { da: +new Date(y, m - 1, 1), a: +new Date(y, m, 1), titolo: `${MESI[m - 1]} ${y}` }
    : { da: +new Date(y, 0, 1), a: +new Date(y + 1, 0, 1), titolo: `Anno ${y}` };
}
/** Voci del menu: mese in corso, mesi passati (ultimi 24), anni interi. */
export function periodi(adesso = Date.now()) {
  const d = new Date(adesso); const r = [{ v: '', t: intervallo('', adesso).titolo }];
  for (let i = 1; i < 24; i++) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    if (x < new Date(...INIZIO, 1)) break;
    const v = giornoIso(+x).slice(0, 7);
    r.push({ v, t: intervallo(v).titolo });
  }
  for (let y = d.getFullYear(); y >= INIZIO[0]; y--) r.push({ v: String(y), t: `Anno ${y}` });
  return r;
}

export const valore = (l) => (l.qta || 1) * (l.segno || 1);
export const somma = (righe) => righe.reduce((n, l) => n + valore(l), 0);

/** Tabella incrociata: n(riga, colonna) e n(riga) per il totale. */
export function tabella(righe, kr, kc) {
  const m = new Map(); const R = new Set(); const C = new Set();
  const piu = (k, v) => m.set(k, (m.get(k) || 0) + v);
  for (const l of righe) {
    const r = kr(l); const c = kc(l); R.add(r); C.add(c);
    piu(JSON.stringify([r, c]), valore(l)); piu(JSON.stringify([r]), valore(l));
  }
  return { righe: [...R], colonne: [...C], n: (...k) => m.get(JSON.stringify(k)) || 0 };
}

/** CSV per Excel italiano: separatore ; e BOM. Le celle che sembrano formule vengono rese testo. */
export function csv(righe) {
  const cella = (v) => {
    let s = String(v ?? '');
    if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s]+$/.test(s))) s = `'${s}`;
    return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return `\ufeff${righe.map((r) => r.map(cella).join(';')).join('\r\n')}`;
}
