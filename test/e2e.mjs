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
  const tipi = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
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
  const piu = (p, c) => p.getByRole('button', { name: `Aggiungi 1 a ${c}` });
  const meno = (p, c) => p.getByRole('button', { name: `Togli 1 da ${c}` });
  const vale = async (p, c, n) => p.waitForFunction(([x, y]) => document.querySelector(`.conta[aria-label="${x}"] > b`)?.textContent === y, [c, String(n)]);
  const righe = (p) => p.locator('.storico li > span').allTextContents();
  await piu(A, 'Rientri').waitFor();
  assert.deepEqual((await A.locator('#operatore option').allTextContents()).slice(1), ['Davide', 'Edoardo', 'Giacomo']);
  assert.ok(await meno(A, 'Rientri').isDisabled());
  passo('prima configurazione');
  for (let i = 0; i < 3; i++) await piu(A, 'Rientri').click();
  const conferma = (p, t = 'Cancella') => p.getByRole('dialog').getByRole('button', { name: t, exact: true }).click();
  await meno(A, 'Rientri').click(); await A.getByText('Sei sicuro di voler cancellare?').waitFor(); await scatta(A, '1-conferma');
  await conferma(A, 'Annulla'); await vale(A, 'Rientri', 3);
  await meno(A, 'Rientri').click(); await conferma(A); await vale(A, 'Rientri', 2);
  await A.waitForTimeout(20); await piu(A, 'Assemblati').click(); await vale(A, 'Assemblati', 1);
  assert.deepEqual((await righe(A)).map((x) => x.trim()), ['Davide +1 Assemblati', 'Davide +1 Rientri', 'Davide +1 Rientri']);
  passo('più, meno e storico');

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
    await A.getByRole('button', { name: 'Conteggio' }).click();
    passo('account non abilitato bloccato, poi abilitato in diretta');
  }
  await vale(B, 'Rientri', 2);
  if (prova) await B.locator('#operatore').selectOption('Giacomo');
  else assert.equal(await B.locator('#operatore').inputValue(), 'giacomo');
  assert.ok(await meno(B, 'Rientri').isDisabled(), 'Giacomo non toglie le righe di Davide');
  assert.equal(await B.locator('.storico li button:visible').count(), 0);
  await piu(B, 'Nuovi PC').click();
  await A.locator('.storico li', { hasText: 'Giacomo +1 Nuovi PC' }).waitFor();
  assert.ok(await meno(A, 'Nuovi PC').isDisabled());
  passo('ognuno solo le proprie righe; tocco dal telefono visibile sul PC con il nome');
  // la memoria del browser non regge due schede nello stesso istante: in prova si va in sequenza
  if (prova) for (let i = 0; i < 5; i++) { await piu(A, 'Varie').click(); await vale(B, 'Varie', 2 * i + 1); await piu(B, 'Varie').click(); await vale(A, 'Varie', 2 * i + 2); }
  else await Promise.all([...Array(5)].flatMap(() => [piu(A, 'Varie').click(), piu(B, 'Varie').click()]));
  await vale(A, 'Varie', 10); await vale(B, 'Varie', 10);
  passo('tocchi contemporanei: nessuno perso');
  if (!prova) {
    await tel.setOffline(true);
    await B.getByText('Senza rete:').waitFor();
    await piu(B, 'Assemblati').click(); await vale(B, 'Assemblati', 2);
    await A.waitForTimeout(1500); await vale(A, 'Assemblati', 1);
    await tel.setOffline(false);
    await A.waitForFunction(() => document.querySelector('.conta[aria-label="Assemblati"] > b').textContent === '2', null, { timeout: 60000 });
    passo('tocchi senza rete inviati al ritorno');
  }
  // note: subito dopo il +, oppure dalla matita; la riga resta nella sua categoria
  await piu(A, 'Varie').click(); await vale(A, 'Varie', 11);
  await A.bringToFront(); // una scheda dietro viene rallentata da Chrome
  const freno = await A.context().newCDPSession(A); await freno.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.FRENO || 1) });
  await A.evaluate(() => document.getElementById('toast').getAnimations()[0].currentTime = 0);
  // l'avviso resta fermo 2 secondi, sfuma in 1 e sparisce; con il mouse sopra aspetta
  const sfuma = await A.evaluate(() => new Promise((ok) => {
    const el = document.getElementById('toast'); const r = [];
    const t0 = el.getAnimations()[0].currentTime; const p0 = performance.now();
    const f = () => { const t = performance.now() - p0 + t0; if (el.hidden || t > 6000) ok({ r, fine: t }); else { r.push([t, Number(getComputedStyle(el).opacity)]); requestAnimationFrame(f); } };
    f();
  }));
  const calo = sfuma.r.filter(([t]) => t > 2050).map((x) => x[1]);
  console.log('  sparito dopo', Math.round(sfuma.fine), 'ms; fotogrammi della dissolvenza', calo.length, '; salto massimo', Math.max(...calo.slice(1).map((v, i) => calo[i] - v)).toFixed(3));
  assert.ok(sfuma.r.filter(([t]) => t < 1900).every((x) => x[1] === 1)); assert.ok(sfuma.fine > 2900 && sfuma.fine < 4500);
  await freno.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  assert.ok(calo.every((v, i) => !i || v <= calo[i - 1]));
  await meno(A, 'Varie').click(); await conferma(A); await vale(A, 'Varie', 10);
  await piu(A, 'Varie').click(); await vale(A, 'Varie', 11);
  await A.locator('#toast button').hover(); await A.waitForTimeout(3500);
  assert.equal(await A.locator('#toast').evaluate((e) => getComputedStyle(e).opacity), '1');
  await A.locator('#toast').getByRole('button', { name: 'Aggiungi nota' }).click();
  await scatta(A, '2-nota');
  await A.getByLabel('Nota', { exact: true }).fill('  Sostituito  toner '); await A.keyboard.press('Enter');
  const conNota = (p, t) => p.locator('.storico li', { hasText: t });
  await conNota(B, 'Davide +1 Sostituito toner').waitFor(); await vale(B, 'Varie', 11);
  assert.equal(await conNota(B, 'Sostituito toner').locator('i').evaluate((e) => getComputedStyle(e).fontStyle), 'italic');
  assert.equal(await conNota(B, 'Sostituito toner').getByRole('button').count(), 0, 'le note degli altri non si toccano');
  await conNota(A, 'Sostituito toner').getByRole('button', { name: 'Modifica nota' }).click();
  await A.getByLabel('Nota', { exact: true }).fill('Sostituito tamburo'); await A.getByRole('button', { name: 'Salva' }).click();
  await conNota(B, 'Sostituito tamburo').waitFor();
  await A.locator('.storico li', { hasText: 'Davide +1 Rientri' }).first().getByRole('button', { name: 'Aggiungi nota' }).click();
  await A.getByLabel('Nota', { exact: true }).fill('Schermo rotto'); await A.keyboard.press('Enter');
  await conNota(B, 'Davide +1 Schermo rotto').waitFor(); await vale(B, 'Rientri', 2);
  await scatta(A, '2-note'); await scatta(B, '3-note');
  await conNota(A, 'Sostituito tamburo').getByRole('button', { name: 'Cancella riga' }).click(); await conferma(A); await vale(B, 'Varie', 10);
  passo('note');
  // ordine delle categorie: mouse sul PC, dito sul telefono, ognuno il suo
  const ordine = (p) => p.locator('.conta').evaluateAll((x) => x.map((e) => [Number(getComputedStyle(e).order), e.ariaLabel]).sort((a, c) => a[0] - c[0]).map((e) => e[1]).join());
  const centro = async (p, c, f = 'h2') => { const r = await p.locator(`.conta[aria-label="${c}"] ${f}`).boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  await A.evaluate(() => scrollTo(0, 0)); await B.evaluate(() => scrollTo(0, 0));
  let [da, a] = [await centro(A, 'Varie'), await centro(A, 'Rientri')];
  await A.mouse.move(da.x, da.y); await A.mouse.down(); await A.mouse.move(a.x, a.y, { steps: 12 }); await scatta(A, '2-trascina'); await A.mouse.up();
  assert.equal(await ordine(A), 'Varie,Rientri,Nuovi PC,Assemblati');
  assert.equal(await ordine(B), 'Rientri,Nuovi PC,Assemblati,Varie');
  await vale(A, 'Varie', 10);
  const cdp = await B.context().newCDPSession(B);
  [da, a] = [await centro(B, 'Rientri', '.maniglia'), await centro(B, 'Assemblati')];
  const dito = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await dito('touchStart', da);
  for (let i = 1; i <= 10; i++) await dito('touchMove', { x: da.x + (a.x - da.x) * i / 10, y: da.y + (a.y - da.y) * i / 10 });
  await dito('touchEnd'); await B.waitForTimeout(100);
  assert.equal(await ordine(B), 'Nuovi PC,Assemblati,Rientri,Varie');
  await A.locator('.conta[aria-label="Varie"] .maniglia').press('ArrowRight'); await A.waitForTimeout(50);
  assert.equal(await ordine(A), 'Rientri,Varie,Nuovi PC,Assemblati');
  if (!prova) { await A.reload(); await vale(A, 'Varie', 10); assert.equal(await ordine(A), 'Rientri,Varie,Nuovi PC,Assemblati'); }
  passo('ordine delle categorie con mouse, dito e tastiera');
  await scatta(A, '2-conteggio'); if (foto) { await A.emulateMedia({ colorScheme: 'dark' }); await scatta(A, '2-scuro'); await A.emulateMedia({ colorScheme: 'light' }); } await scatta(B, '3-telefono'); if (foto) { await B.evaluate(() => scrollTo(0, 560)); await scatta(B, '3-telefono-giu'); }
  const totale = () => A.locator('#totale').innerText();
  await A.locator('#f-cat').selectOption('varie'); await A.locator('#f-op').selectOption('Giacomo');
  assert.match(await totale(), /^5 Varie, Giacomo/);
  await A.locator('#f-op').selectOption(''); await A.locator('#f-cat').selectOption('');
  await A.locator('#f-ordine').selectOption('categoria');
  assert.match((await A.locator('.storico h3').allTextContents()).join('|'), /Assemblati \d\|Nuovi PC 1\|Rientri 2\|Varie 10/);
  await A.locator('#f-periodo').selectOption(String(new Date().getFullYear()));
  await A.getByText(/^Anno \d+$/).last().waitFor(); await A.locator('.riep table').nth(1).waitFor();
  await scatta(A, '4-anno');
  await A.locator('#f-periodo').selectOption(''); await A.locator('#f-ordine').selectOption('recenti');
  const [foglio] = await Promise.all([A.waitForEvent('download'), A.getByRole('button', { name: 'Esporta per Excel' }).click()]);
  assert.match(await readFile(await foglio.path(), 'utf8'), /Rientri;Davide;1;Schermo rotto/);
  passo('filtri, ordinamento, riepilogo, Excel');
  await B.locator('.storico li', { hasText: 'Giacomo +1 Nuovi PC' }).getByRole('button', { name: 'Cancella riga' }).click();
  await conferma(B); await vale(A, 'Nuovi PC', 0);
  // Davide toglie la sua ultima Varie anche se dopo c'è quella di Giacomo
  const varie = async (n) => (await righe(A)).filter((x) => x.trim() === `${n} +1 Varie`).length;
  await meno(A, 'Varie').click(); await conferma(A); await vale(B, 'Varie', 9);
  assert.deepEqual([await varie('Davide'), await varie('Giacomo')], [4, 5]);

  await A.getByRole('button', { name: 'Impostazioni' }).click();
  await A.getByRole('button', { name: 'Mostra righe cancellate' }).click();
  const voce = A.locator('.voce', { hasText: 'Giacomo +1 Nuovi PC' });
  await voce.getByText('cancellata da Giacomo').waitFor(); await voce.getByRole('button', { name: 'Riprendi' }).click();
  await voce.waitFor({ state: 'detached' }); await vale(B, 'Nuovi PC', 1);
  passo('cancella e riprendi una riga');
  await A.getByText(/Ultimo:/).waitFor({ timeout: 20000 });
  await A.getByRole('button', { name: 'Fai ora' }).click();
  await A.getByText('Backup fatto').waitFor();
  const [file] = await Promise.all([A.waitForEvent('download'), A.getByRole('button', { name: 'Scarica' }).click()]);
  assert.ok(JSON.parse(await readFile(await file.path(), 'utf8')).lavori.length >= 15);
  await A.getByLabel('Nome nuovo utente').fill('Marta');
  await A.locator('section', { hasText: 'Utenti' }).first().getByRole('button', { name: 'Aggiungi' }).click();
  await A.locator('.voce', { hasText: 'Marta' }).waitFor();
  await A.getByRole('button', { name: '+ Garanzie / RMA' }).click();
  await A.locator('.voce', { hasText: 'Garanzie / RMA' }).waitFor();
  await A.locator('.voce', { hasText: 'Garanzie / RMA' }).getByRole('button', { name: 'Rinomina' }).click();
  await A.getByLabel('Nuovo nome').fill('Garanzie'); await A.getByRole('button', { name: 'Salva' }).click();
  await piu(B, 'Garanzie').waitFor(); await scatta(A, '7-impostazioni');
  await A.getByRole('button', { name: 'Conteggio' }).click();
  await A.locator('.storico li', { hasText: 'Davide +1 Rientri' }).first().getByRole('button', { name: 'Cancella riga' }).click();
  await conferma(A); await vale(A, 'Rientri', 1);
  await A.getByRole('button', { name: 'Impostazioni' }).click();
  await A.getByLabel('Ripristina da un backup').selectOption({ index: 1 });
  await A.getByRole('button', { name: /Riporta anche le modificate/ }).click();
  await A.getByText('Ripristino completato').waitFor(); await vale(B, 'Rientri', 2);
  passo('backup, utenti, categorie, ripristino');
  await scatta(B, '8-telefono-fine');
  assert.ok(await B.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'niente scorrimento laterale sul telefono');
  assert.deepEqual(errori, []);
  console.log('TUTTO OK');
} finally { await br.close(); srv?.close(); }
