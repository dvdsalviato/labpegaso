import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
globalThis.addEventListener = () => {};
const { creaBackendLocale } = await import('../src/backend-local.js');
const { creaLogica } = await import('../src/logica.js');
const { periodo, conta, cerca, csv, CATEGORIE_INIZIALI } = await import('../src/dati.js');

const nomi = { categoria: (x) => x, operatore: (x) => x };
const chi = { op: { id: 'davide', nome: 'Davide' }, mail: 'd@x.it' };
const nuovo = async () => { mem.clear(); const b = creaBackendLocale(); const L = creaLogica(b, () => chi); await L.configura('Davide'); return { b, L }; };
const leggi = async (b, id) => ({ ...(await b.leggi(`lavori/${id}`)), id });

test('periodi: settimana da lunedì, cambio anno, mese precedente', () => {
  const t = +new Date(2026, 11, 30, 9, 52);
  assert.equal(new Date(periodo('settimana', 0, t).da).getDate(), 28);
  assert.equal(periodo('mese', 1, t).titolo, 'Gennaio 2027');
  assert.equal(periodo('mese', -1, +new Date(2026, 2, 31)).titolo, 'Febbraio 2026');
  assert.equal(periodo('anno', 0, t).a, +new Date(2027, 0, 1));
});
test('configurazione iniziale', async () => {
  const { b } = await nuovo();
  assert.deepEqual((await b.elenca('operatori')).map((o) => o.nome).sort(), ['Davide', 'Edoardo', 'Giacomo']);
  assert.equal((await b.leggi('accessi/d@x.it')).admin, true);
});
test('numeri progressivi senza doppioni, per anno', async () => {
  const { b, L } = await nuovo();
  const ids = [];
  for (let i = 0; i < 3; i++) { const { id, fine } = L.crea({ apertoIl: +new Date(2026, 5, i + 1) }, CATEGORIE_INIZIALI[0]); await fine; ids.push(id); }
  const altro = L.crea({ apertoIl: +new Date(2027, 0, 1) }, CATEGORIE_INIZIALI[0]); await altro.fine;
  for (const id of [...ids, altro.id, ids[0]]) await L.assegnaNumero(id);
  assert.deepEqual(await Promise.all(ids.map(async (i) => (await leggi(b, i)).numero)), ['26-0001', '26-0002', '26-0003']);
  assert.equal((await leggi(b, altro.id)).numero, '27-0001');
});
test('modifiche: storia con operatore, chiusura e riapertura', async () => {
  const { b, L } = await nuovo();
  const { id, fine } = L.crea({ cliente: 'Rossi' }, CATEGORIE_INIZIALI[0]); await fine;
  await L.modifica(await leggi(b, id), { stato: 'chiuso', esito: 'non_riparato', cliente: 'Rossi' }, nomi);
  let l = await leggi(b, id);
  assert.equal(l.aperto, false); assert.ok(l.chiusoIl); assert.equal(l.chiusoDa, 'Davide');
  assert.equal(l.storia.length, 2);
  assert.equal(l.storia[1].op, 'Davide');
  assert.equal(l.storia[1].cosa, 'Stato: Da fare → Chiuso; Esito: — → Non riparato');
  await L.modifica(l, { stato: 'in_corso' }, nomi);
  l = await leggi(b, id);
  assert.equal(l.aperto, true); assert.equal(l.chiusoIl, null); assert.equal(l.esito, '');
  await L.modifica(l, { stato: 'in_corso' }, nomi);
  assert.equal((await leggi(b, id)).storia.length, 3, 'nessuna voce se non cambia niente');
});
test('due persone modificano campi diversi della stessa scheda', async () => {
  const { b, L } = await nuovo();
  const { id, fine } = L.crea({}, CATEGORIE_INIZIALI[0]); await fine;
  const visto = await leggi(b, id);
  await L.modifica(visto, { note: 'A' }, nomi); await L.modifica(visto, { modello: 'B' }, nomi);
  const l = await leggi(b, id);
  assert.equal(l.note, 'A'); assert.equal(l.modello, 'B'); assert.equal(l.storia.length, 3);
});
test('cestino e ripresa', async () => {
  const { b, L } = await nuovo();
  const { id, fine } = L.crea({}, CATEGORIE_INIZIALI[1]); await fine;
  await L.cestina(await leggi(b, id), true);
  assert.equal((await b.elenca('lavori', [['aperto', '==', true]])).length, 0);
  await L.cestina(await leggi(b, id), false);
  assert.equal((await b.elenca('lavori', [['aperto', '==', true]])).length, 1);
});
test('conteggi: quantità, a prescindere dall\'esito', () => {
  const l = [{ c: 'r', qta: 1, stato: 'chiuso', esito: 'riparato' }, { c: 'r', qta: 1, stato: 'chiuso', esito: 'non_riparato' }, { c: 'r', qta: 1, stato: 'attesa' }, { c: 'n', qta: 5, stato: 'pronto' }];
  assert.deepEqual(conta(l, (x) => x.c), [{ k: 'n', entrati: 5, aperti: 5, chiusi: 0, ok: 0, ko: 0 }, { k: 'r', entrati: 3, aperti: 1, chiusi: 2, ok: 1, ko: 1 }]);
});
test('ricerca e CSV', () => {
  assert.equal(cerca([{ cliente: 'Niccolò Però', modello: 'HP 250' }, { cliente: 'x' }], 'pero hp').length, 1);
  assert.equal(csv([['=1+1', '+39 049', 'a;"b"']]), '\ufeff\'=1+1;+39 049;"a;""b"""');
});
test('backup: completo, uno al giorno, a pezzi; ripristino', async () => {
  const { b, L } = await nuovo();
  const ids = [];
  for (let i = 0; i < 3; i++) { const { id, fine } = L.crea({ descr: 'è'.repeat(200000), cliente: `c${i}` }, CATEGORIE_INIZIALI[0]); await fine; await L.assegnaNumero(id); ids.push(id); }
  const nome = await L.backup();
  assert.ok(nome); assert.equal(await L.backup(), null, 'il secondo dispositivo non lo rifà');
  assert.ok((await b.leggi(`backup/${nome}`)).parti > 1);
  const json = await L.leggiBackup(nome);
  assert.equal(JSON.parse(json).lavori.length, 3);
  await new Promise((r) => setTimeout(r, 5));
  await L.cestina(await leggi(b, ids[0]), true); await L.eliminaPerSempre({ id: ids[0] });
  await L.modifica(await leggi(b, ids[1]), { cliente: 'sbagliato' }, nomi);
  const dopo = L.crea({ cliente: 'nuovo' }, CATEGORIE_INIZIALI[0]); await dopo.fine;
  const cf = await L.confronta(json);
  assert.equal(cf.mancanti.length, 1); assert.equal(cf.diversi.length, 1);
  await L.ripristina(cf, true);
  assert.equal((await leggi(b, ids[0])).cliente, 'c0');
  const l1 = await leggi(b, ids[1]);
  assert.equal(l1.cliente, 'c1'); assert.equal(l1.storia.length, 3); assert.equal(l1.numero, '26-0002'.replace('26', l1.numero.slice(0, 2)));
  assert.equal((await b.elenca('lavori')).length, 4);
  await assert.rejects(L.confronta('{"a":1}'));
});
test('pulizia backup: 14 giorni più il primo del mese', async () => {
  const { b, L } = await nuovo();
  const oggi = +new Date(2027, 5, 30);
  for (let g = 0; g < 500; g++) await b.scrivi([['set', `backup/g${g}`, { il: oggi - g * 86400000, completo: true, parti: 1 }], ['set', `backup/g${g}/parti/0`, { s: '' }]]);
  await L.pulisciBackup(oggi);
  const r = await b.elenca('backup');
  assert.ok(r.length >= 25 && r.length <= 29, String(r.length));
  assert.equal((await b.elenca('backup/g400/parti')).length, 0);
});
