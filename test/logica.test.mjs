import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
globalThis.addEventListener = () => {};
const { creaBackendLocale } = await import('../src/backend-local.js');
const { creaLogica } = await import('../src/logica.js');
const { intervallo, periodi, somma, tabella, csv } = await import('../src/dati.js');

const chi = { op: { id: 'davide', nome: 'Davide' }, mail: 'd@x.it' };
const nuovo = async () => { mem.clear(); const b = creaBackendLocale(); const L = creaLogica(b, () => chi); await L.configura('Davide'); return { b, L }; };
const leggi = async (b, id) => ({ ...(await b.leggi(`lavori/${id}`)), id });

test('periodi: mese in corso, mesi passati, anni', () => {
  const t = +new Date(2027, 1, 3);
  assert.deepEqual(periodi(t).map((x) => x.t), ['Febbraio 2027', 'Gennaio 2027', 'Dicembre 2026', 'Anno 2027', 'Anno 2026']);
  assert.equal(intervallo('2026-12').a, +new Date(2027, 0, 1));
  assert.equal(intervallo('', +new Date(2027, 0, 1)).titolo, 'Gennaio 2027');
  assert.equal(intervallo('2026').a, +new Date(2027, 0, 1));
});
test('configurazione iniziale', async () => {
  const { b } = await nuovo();
  assert.deepEqual((await b.elenca('operatori')).map((o) => o.nome).sort(), ['Davide', 'Edoardo', 'Giacomo']);
  assert.equal((await b.leggi('accessi/d@x.it')).admin, true);
});
test('più, cestino, tabella e vecchie righe senza segno', async () => {
  const { b, L } = await nuovo();
  await L.segna('rientri'); await L.segna('nuovi'); await L.segna('varie');
  const v = (await b.elenca('lavori', [['cat', '==', 'varie']]))[0];
  await L.cestina(v, true); assert.equal((await leggi(b, v.id)).storia[1].cosa, 'Spostato nel cestino');
  await b.scrivi([['set', 'lavori/vecchia', { cat: 'nuovi', qta: 5, eliminato: false, creatoDa: 'Giacomo', apertoIl: 1 }]]);
  const l = await b.elenca('lavori', [['eliminato', '==', false]]);
  assert.equal(somma(l), 7);
  const t = tabella(l, (x) => x.cat, (x) => x.creatoDa);
  assert.equal(t.n('rientri'), 1); assert.equal(t.n('nuovi', 'Giacomo'), 5); assert.equal(t.n('nuovi', 'Davide'), 1); assert.equal(t.n('x'), 0);
});
test('CSV', () => {
  assert.equal(csv([['=1+1', -1, 'a;"b"']]), '\ufeff\'=1+1;-1;"a;""b"""');
});
test('backup: completo, uno al giorno, a pezzi; ripristino', async () => {
  const { b, L } = await nuovo();
  for (let i = 0; i < 1500; i++) b.scrivi([['set', `lavori/r${i}`, { cat: 'rientri', qta: 1, segno: 1, apertoIl: i, modIl: i, creatoDa: 'è'.repeat(200), eliminato: false, storia: [] }]]);
  const nome = await L.backup();
  assert.ok(nome); assert.equal(await L.backup(), null, 'il secondo dispositivo non lo rifà');
  assert.ok((await b.leggi(`backup/${nome}`)).parti > 1);
  const json = await L.leggiBackup(nome);
  assert.equal(JSON.parse(json).lavori.length, 1500);
  await L.eliminaPerSempre({ id: 'r0' }); await L.cestina(await leggi(b, 'r1'), true); await L.segna('varie', 1);
  const cf = await L.confronta(json);
  assert.equal(cf.mancanti.length, 1); assert.equal(cf.diversi.length, 1);
  await L.ripristina(cf, true);
  assert.equal((await leggi(b, 'r1')).eliminato, false); assert.equal((await b.elenca('lavori')).length, 1501);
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
