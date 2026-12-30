// Prova l'app vera in Chrome. Con gli emulatori Firebase (npm run test:e2e) usa due account su due
// "dispositivi"; con "node test/e2e.mjs prova" usa la modalità prova, senza Firebase.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const prova = process.argv[2] === 'prova';
const foto = process.env.FOTO;
let base = 'http://localhost:5000/';
let srv;
if (prova) {
  const tipi = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', webmanifest: 'application/manifest+json' };
  srv = createServer(async (q, r) => {
    const p = new URL(q.url, 'http://x').pathname; const f = p === '/' ? '/index.html' : p;
    try { const d = await readFile(`public${f}`); r.writeHead(200, { 'content-type': tipi[f.split('.').pop()] }); r.end(d); } catch { r.writeHead(404); r.end(); }
  }).listen(5055);
  base = 'http://localhost:5055/';
}
const url = (m) => base + (prova ? '?prova' : `?emu=${m}`);
const br = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const errori = [];
const segui = (p) => { p.on('pageerror', (e) => errori.push(String(e))); p.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('  [pagina]', m.text().slice(0, 300)); }); return p; };
const scatta = async (p, n) => { if (foto) { await mkdir(foto, { recursive: true }); await p.screenshot({ path: `${foto}/${n}.png` }); } };
const passo = (t) => console.log('•', t);

try {
  const pc = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'it-IT' });
  const A = segui(await pc.newPage());
  A.setDefaultTimeout(15000);
  await A.goto(url('capo@x.it'));
  if (!prova) await A.getByRole('button', { name: 'Accedi con Google' }).click();
  await scatta(A, '1-configurazione');
  await A.getByRole('button', { name: 'Davide' }).click();
  await A.getByRole('button', { name: 'Aggiungi in Rientri' }).waitFor();
  assert.deepEqual((await A.locator('#operatore option').allTextContents()).slice(1), ['Davide', 'Edoardo', 'Giacomo']);
  passo('prima configurazione');

  await A.getByRole('button', { name: 'Aggiungi in Rientri' }).click();
  await A.locator('#f-tipo').selectOption('Notebook');
  await A.locator('#f-cliente').fill('Bianchi Srl');
  await A.locator('#f-modello').fill('HP 250 G9');
  await A.locator('#f-descr').fill('Non si accende dopo aggiornamento');
  await scatta(A, '2-nuovo');
  await A.getByRole('button', { name: 'Salva', exact: true }).click();
  await A.getByText(/^\d\d-0001$/).waitFor();
  passo('inserimento e numero progressivo');

  await A.keyboard.press('n');
  await A.locator('#f-cat').selectOption({ label: 'Nuovi PC' });
  await A.locator('#f-qta').fill('5'); await A.locator('#f-cliente').fill('Studio Verdi');
  await A.getByRole('button', { name: 'Salva e nuovo' }).click();
  await A.locator('#f-cliente').fill('Neri'); await A.locator('#f-urgente').count();
  await A.getByLabel('Urgente').check();
  await A.locator('#f-cliente').press('Enter');
  await A.locator('dialog').waitFor({ state: 'detached' });
  await A.getByText(/^\d\d-0003$/).waitFor();
  assert.match(await A.locator('.cat', { hasText: 'Nuovi PC' }).innerText(), /\n6\n/);
  passo('quantità e inserimento in serie');

  // secondo dispositivo
  let B;
  const tel = prova ? pc : await br.newContext({ viewport: { width: 390, height: 800 }, locale: 'it-IT', isMobile: true, hasTouch: true });
  B = segui(await tel.newPage()); B.setDefaultTimeout(15000);
  await B.setViewportSize({ width: 390, height: 800 });
  await B.goto(url('giacomo@x.it'));
  if (!prova) {
    await B.getByRole('button', { name: 'Accedi con Google' }).click();
    await B.getByText('Account non abilitato').waitFor();
    await A.getByRole('button', { name: 'Impostazioni' }).click();
    await A.getByLabel('Email Google').fill('Giacomo@x.it');
    await A.getByLabel('Utente collegato').selectOption('Giacomo');
    await A.getByRole('button', { name: 'Abilita' }).click();
    await A.getByRole('button', { name: 'Lavori', exact: true }).click();
    passo('account non abilitato bloccato, poi abilitato in diretta');
  }
  await B.getByText('Bianchi Srl').waitFor();
  if (prova) await B.locator('#operatore').selectOption('Giacomo');
  else assert.equal(await B.locator('#operatore').inputValue(), 'giacomo');
  await scatta(B, '3-telefono');
  await B.locator('tr', { hasText: 'Bianchi' }).locator('select').selectOption('in_corso');
  const rigaA = A.locator('tr', { hasText: 'Bianchi' });
  await rigaA.locator('.c-mod', { hasText: 'Giacomo' }).waitFor();
  assert.equal(await rigaA.locator('select').inputValue(), 'in_corso');
  passo('modifica dal telefono visibile sul PC con il nome');

  // due schede aperte insieme su campi diversi
  await A.locator('tr', { hasText: 'Bianchi' }).click();
  await A.locator('#f-note').fill('Provato altro alimentatore');
  await B.locator('tr', { hasText: 'Bianchi' }).click();
  await B.locator('#f-seriale').fill('SN123');
  await B.getByRole('button', { name: 'Salva', exact: true }).click();
  await A.waitForFunction(() => document.querySelector('#f-seriale').value === 'SN123');
  assert.equal(await A.locator('#f-note').inputValue(), 'Provato altro alimentatore');
  await A.locator('#f-statolav').selectOption('chiuso');
  await scatta(A, '4-scheda');
  await A.getByRole('button', { name: 'Salva', exact: true }).click();
  await A.getByRole('button', { name: 'Non riparato' }).click();
  await rigaA.waitFor({ state: 'detached' });
  await A.locator('#f-stato').selectOption('chiuso');
  await A.getByText('Non riparato').waitFor();
  await A.locator('tr', { hasText: 'Bianchi' }).click();
  const storia = await A.locator('.storia').innerText();
  assert.match(storia, /Seriale: — → SN123/); assert.match(storia, /Note: — → Provato/); assert.match(storia, /Giacomo/);
  await A.getByRole('button', { name: 'Chiudi', exact: true }).click();
  passo('modifiche contemporanee unite, esito e storia');

  // senza rete
  if (!prova) {
    await tel.setOffline(true);
    await B.locator('tr', { hasText: 'Neri' }).locator('select').selectOption('attesa');
    await B.getByText('Senza rete:').waitFor();
    await B.getByRole('button', { name: 'Aggiungi in Varie' }).click();
    await B.locator('#f-cliente').fill('Offline Spa');
    await B.getByRole('button', { name: 'Salva', exact: true }).click();
    await B.getByText('senza numero').waitFor();
    await tel.setOffline(false);
    await A.locator('#f-stato').selectOption('aperti');
    await A.locator('tr', { hasText: 'Offline Spa' }).getByText(/-0004$/).waitFor({ timeout: 60000 });
    assert.equal(await A.locator('tr', { hasText: 'Neri' }).locator('select').inputValue(), 'attesa');
    passo('modifiche senza rete inviate al ritorno');
  }

  await A.locator('#f-stato').selectOption('aperti'); await scatta(A, '5-lavori');
  await A.locator('tr', { hasText: 'Studio Verdi' }).click();
  await A.getByLabel('Montaggio').count(); await A.getByLabel('Driver e BIOS').check();
  await A.locator('.storia').getByText('Fatto: Driver e BIOS').waitFor();
  await A.getByRole('button', { name: 'Elimina' }).click();
  await A.getByRole('button', { name: 'Sposta nel cestino' }).click();
  await A.locator('tr', { hasText: 'Studio Verdi' }).waitFor({ state: 'detached' });

  await A.getByRole('button', { name: 'Conteggi' }).click();
  await A.locator('.pannello tr', { hasText: 'Rientri' }).waitFor();
  assert.deepEqual(await A.locator('.pannello').first().locator('tr', { hasText: 'Rientri' }).locator('td').allTextContents(), ['Rientri', '1', '0', '1', '0', '1']);
  await scatta(A, '6-conteggi');
  passo('passaggi, cestino, conteggi');

  await A.getByRole('button', { name: 'Impostazioni' }).click();
  await A.getByRole('button', { name: 'Mostra lavori eliminati' }).click();
  await A.getByRole('button', { name: 'Riprendi' }).click();
  await A.getByText('Il cestino è vuoto').waitFor();
  await A.getByText(/Ultimo:/).waitFor({ timeout: 20000 });
  await A.getByRole('button', { name: 'Fai ora' }).click();
  await A.getByText('Backup fatto').waitFor();
  const [file] = await Promise.all([A.waitForEvent('download'), A.getByRole('button', { name: 'Scarica' }).click()]);
  const js = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(js.lavori.length, prova ? 3 : 4);
  passo('backup automatico, manuale e scaricato');
  await A.getByLabel('Nome nuovo utente').fill('Marta');
  await A.locator('section', { hasText: 'Utenti' }).first().getByRole('button', { name: 'Aggiungi' }).click();
  await A.locator('.voce', { hasText: 'Marta' }).waitFor();
  await A.getByRole('button', { name: '+ Garanzie / RMA' }).click();
  await A.locator('.voce', { hasText: 'Garanzie / RMA' }).waitFor();
  await scatta(A, '7-impostazioni');
  await A.getByRole('button', { name: 'Lavori', exact: true }).click();
  await A.locator('tr', { hasText: 'Studio Verdi' }).click();
  await A.locator('#f-cliente').fill('Studio Verdi 2'); await A.getByRole('button', { name: 'Salva', exact: true }).click();
  await A.getByText('Studio Verdi 2').waitFor();
  await A.getByRole('button', { name: 'Impostazioni' }).click();
  const scelta = A.getByLabel('Ripristina da un backup');
  await scelta.selectOption({ index: 1 });
  await A.getByRole('button', { name: /Riporta anche i modificati/ }).click();
  await A.getByText('Ripristino completato').waitFor();
  await A.getByRole('button', { name: 'Lavori', exact: true }).click();
  await A.getByText('Studio Verdi', { exact: false }).first().waitFor();
  assert.equal(await A.getByText('Studio Verdi 2').count(), 0);
  passo('utenti, categorie, ripristino');
  await scatta(B, '8-telefono-fine');
  assert.ok(await B.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'niente scorrimento laterale sul telefono');
  assert.deepEqual(errori, []);
  console.log('TUTTO OK');
} finally { await br.close(); srv?.close(); }
