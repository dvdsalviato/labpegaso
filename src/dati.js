// Costanti e funzioni pure (nessun accesso a rete o pagina).

export const STATI = [
  { v: 'da_fare', t: 'Da fare' },
  { v: 'in_corso', t: 'In lavorazione' },
  { v: 'attesa', t: 'In attesa' },
  { v: 'pronto', t: 'Pronto' },
  { v: 'chiuso', t: 'Chiuso' },
];
export const ESITI = [
  { v: 'riparato', t: 'Riparato' },
  { v: 'non_riparato', t: 'Non riparato' },
];
export const testo = (elenco, v) => elenco.find((x) => x.v === v)?.t ?? v ?? '';

export const OPERATORI_INIZIALI = ['Giacomo', 'Edoardo', 'Davide'];

const DISPOSITIVI = ['Notebook', 'PC fisso', 'Smartphone', 'Tablet', 'Stampante', 'Monitor', 'Altro'];
export const CATEGORIE_INIZIALI = [
  { id: 'rientri', nome: 'Rientri', tipi: DISPOSITIVI, esito: true, check: [] },
  {
    id: 'nuovi', nome: 'Nuovi PC', tipi: ['Notebook', 'PC fisso', 'All-in-one', 'Mini PC'], esito: false,
    check: ['Aggiornamenti Windows', 'Driver e BIOS', 'Programmi di base', 'Office / posta', 'Antivirus', 'Passaggio dati', 'Collaudo finale'],
  },
  {
    id: 'assemblati', nome: 'Assemblati', tipi: ['Ufficio', 'Gaming', 'Workstation', 'Server'], esito: false,
    check: ['Montaggio', 'BIOS', 'Windows e driver', 'Test di carico', 'Collaudo finale'],
  },
  { id: 'varie', nome: 'Varie', tipi: [], esito: false, check: [] },
];
// Proposte che si aggiungono con un tocco dalle Impostazioni.
export const CATEGORIE_SUGGERITE = [
  { id: 'garanzie', nome: 'Garanzie / RMA', tipi: DISPOSITIVI, esito: true, check: ['Aperta pratica', 'Spedito al fornitore', 'Rientrato dal fornitore'] },
  { id: 'esterni', nome: 'Interventi esterni', tipi: ['Dal cliente', 'Assistenza remota'], esito: false, check: [] },
  { id: 'dati', nome: 'Recupero dati', tipi: ['Hard disk', 'SSD', 'Chiavetta / scheda', 'Smartphone'], esito: true, check: [] },
  { id: 'server', nome: 'Server e reti', tipi: ['Server', 'NAS', 'Firewall / router', 'Switch / Wi-Fi'], esito: false, check: [] },
  { id: 'usato', nome: 'Usato e ricondizionati', tipi: DISPOSITIVI, esito: false, check: ['Cancellazione dati', 'Pulizia', 'Reinstallazione', 'Collaudo finale'] },
  { id: 'smaltimento', nome: 'Da smaltire', tipi: DISPOSITIVI, esito: false, check: ['Disco rimosso o cancellato'] },
];

// Campi modificabili dalla scheda, con il nome che compare nella storia.
export const CAMPI = {
  cat: 'Categoria', tipo: 'Tipo', qta: 'Quantità', cliente: 'Cliente', telefono: 'Telefono',
  modello: 'Modello', seriale: 'Seriale', descr: 'Descrizione', note: 'Note', stato: 'Stato',
  esito: 'Esito', assegnato: 'Assegnato a', urgente: 'Urgente', apertoIl: 'Data ingresso',
};

const due = (n) => String(n).padStart(2, '0');
export const giornoIso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`; };
export const perInput = (ms) => { const d = new Date(ms); return `${giornoIso(ms)}T${due(d.getHours())}:${due(d.getMinutes())}`; };
export const data = (ms) => { const d = new Date(ms); return `${due(d.getDate())}/${due(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`; };
export const ora = (ms) => { const d = new Date(ms); return `${due(d.getHours())}:${due(d.getMinutes())}`; };
export const dataOra = (ms) => `${data(ms)} ${ora(ms)}`;

export const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];

/** Intervallo [da, a) di un periodo; sposta = 0 corrente, -1 precedente, ... */
export function periodo(tipo, sposta = 0, adesso = Date.now()) {
  const d = new Date(adesso); d.setHours(0, 0, 0, 0);
  const [y, m, g] = [d.getFullYear(), d.getMonth(), d.getDate()];
  const lun = g - ((d.getDay() + 6) % 7);
  const [da, a] = {
    giorno: [new Date(y, m, g + sposta), new Date(y, m, g + sposta + 1)],
    settimana: [new Date(y, m, lun + 7 * sposta), new Date(y, m, lun + 7 * sposta + 7)],
    mese: [new Date(y, m + sposta, 1), new Date(y, m + sposta + 1, 1)],
    anno: [new Date(y + sposta, 0, 1), new Date(y + sposta + 1, 0, 1)],
  }[tipo];
  const titolo = {
    giorno: () => data(+da),
    settimana: () => `${data(+da)} – ${data(+a - 1)}`,
    mese: () => `${MESI[da.getMonth()]} ${da.getFullYear()}`,
    anno: () => String(da.getFullYear()),
  }[tipo]();
  return { da: +da, a: +a, titolo };
}

export const somma = (lavori) => lavori.reduce((n, l) => n + (l.qta || 1), 0);

/** Raggruppa sommando le quantità: [{ k, entrati, aperti, chiusi, ok, ko }] dal più numeroso. */
export function conta(lavori, chiave) {
  const m = new Map();
  for (const l of lavori) {
    const k = chiave(l);
    if (!m.has(k)) m.set(k, { k, entrati: 0, aperti: 0, chiusi: 0, ok: 0, ko: 0 });
    const r = m.get(k); const q = l.qta || 1;
    r.entrati += q;
    if (l.stato === 'chiuso') r.chiusi += q; else r.aperti += q;
    if (l.esito === 'riparato') r.ok += q;
    if (l.esito === 'non_riparato') r.ko += q;
  }
  return [...m.values()].sort((a, b) => b.entrati - a.entrati);
}

const piatto = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function cerca(lavori, q) {
  const parole = piatto(q).split(/\s+/).filter(Boolean);
  if (!parole.length) return lavori;
  return lavori.filter((l) => {
    const t = piatto([l.numero, l.cliente, l.telefono, l.modello, l.seriale, l.tipo, l.descr, l.note].join(' '));
    return parole.every((p) => t.includes(p));
  });
}

/** Descrive le differenze per la storia. nomi: { categorie, operatori } per tradurre gli id. */
export function descriviModifiche(prima, campi, nomi) {
  const mostra = (k, v) => {
    if (k === 'cat') return nomi.categoria(v);
    if (k === 'stato') return testo(STATI, v);
    if (k === 'esito') return v ? testo(ESITI, v) : '—';
    if (k === 'assegnato') return v ? nomi.operatore(v) : '—';
    if (k === 'urgente') return v ? 'sì' : 'no';
    if (k === 'apertoIl') return dataOra(v);
    return v === '' || v == null ? '—' : String(v);
  };
  return Object.keys(campi).filter((k) => k in CAMPI).map((k) => {
    const a = mostra(k, prima[k]); const b = mostra(k, campi[k]);
    return a.length + b.length > 160 ? `${CAMPI[k]} modificata (prima: ${a.slice(0, 300)})` : `${CAMPI[k]}: ${a} → ${b}`;
  }).join('; ');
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
