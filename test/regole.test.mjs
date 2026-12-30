import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails as no, assertSucceeds as si } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, writeBatch, arrayUnion, setLogLevel } from 'firebase/firestore';

let env;
const come = (email, verificata = true) => env.authenticatedContext(email, { email, email_verified: verificata }).firestore();
let n = 0;
const V = (mail) => ({ il: ++n, op: 'X', mail, cosa: 'c' });
const lavoro = (mail, x = {}) => ({ cat: 'rientri', stato: 'da_fare', apertoIl: 1, qta: 1, aperto: true, eliminato: false, numero: null, storia: [V(mail)], ...x });

before(async () => { setLogLevel('error'); env = await initializeTestEnvironment({ projectId: 'demo-lab', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await setDoc(doc(d, 'config/setup'), { mail: 'capo@x.it' });
    await setDoc(doc(d, 'accessi/capo@x.it'), { op: 'davide', admin: true });
    await setDoc(doc(d, 'accessi/uno@x.it'), { op: 'giacomo', admin: false });
    await setDoc(doc(d, 'lavori/a'), lavoro('capo@x.it'));
    await setDoc(doc(d, 'backup/vecchio'), { il: 1, completo: true });
    await setDoc(doc(d, 'backup/oggi'), { il: Date.now(), completo: true });
  });
});
test('prima configurazione: una volta sola', async () => {
  const conf = (d, m) => { const b = writeBatch(d); b.set(doc(d, `accessi/${m}`), { op: 'davide', admin: true }); b.set(doc(d, 'config/setup'), { mail: m, il: 1 }); return b.commit(); };
  await no(conf(come('ladro@x.it'), 'ladro@x.it'));
  await env.clearFirestore();
  await no(setDoc(doc(come('ladro@x.it'), 'accessi/ladro@x.it'), { admin: true }));
  await no(conf(come('ladro@x.it', false), 'ladro@x.it'));
  await si(conf(come('capo@x.it'), 'capo@x.it'));
  await no(conf(come('ladro@x.it'), 'ladro@x.it'));
});
test('estranei fuori', async () => {
  const d = come('ladro@x.it');
  await no(getDocs(collection(d, 'lavori'))); await no(getDoc(doc(d, 'accessi/capo@x.it')));
  await no(setDoc(doc(d, 'lavori/z'), lavoro('ladro@x.it'))); await no(getDocs(collection(d, 'backup')));
  await si(getDoc(doc(d, 'accessi/ladro@x.it')));
  await no(getDocs(collection(env.unauthenticatedContext().firestore(), 'lavori')));
});
test('lavori: firma vera, storia che non si riscrive', async () => {
  const d = come('uno@x.it'); const r = doc(d, 'lavori/a');
  await si(getDocs(collection(d, 'lavori')));
  await si(setDoc(doc(d, 'lavori/b'), lavoro('uno@x.it')));
  await no(setDoc(doc(d, 'lavori/c'), lavoro('capo@x.it')));
  await no(setDoc(doc(d, 'lavori/c'), lavoro('uno@x.it', { stato: 'boh' })));
  await si(updateDoc(r, { stato: 'pronto', storia: arrayUnion(V('uno@x.it')) }));
  await no(updateDoc(r, { stato: 'attesa' }));
  await no(updateDoc(r, { stato: 'attesa', storia: arrayUnion(V('capo@x.it')) }));
  await no(updateDoc(r, { storia: [V('uno@x.it'), V('uno@x.it'), V('uno@x.it')] }));
  await si(updateDoc(r, { numero: '26-0001' }));
  await no(updateDoc(r, { numero: '26-0002' }));
});
test('eliminazione definitiva: solo admin e solo dal cestino', async () => {
  const a = come('capo@x.it');
  await no(deleteDoc(doc(a, 'lavori/a')));
  await si(updateDoc(doc(a, 'lavori/a'), { eliminato: true, aperto: false, storia: arrayUnion(V('capo@x.it')) }));
  await no(deleteDoc(doc(come('uno@x.it'), 'lavori/a')));
  await si(deleteDoc(doc(a, 'lavori/a')));
});
test('utenti e categorie: solo admin', async () => {
  const u = come('uno@x.it'); const a = come('capo@x.it');
  await no(setDoc(doc(u, 'operatori/z'), { nome: 'Z' })); await si(setDoc(doc(a, 'operatori/z'), { nome: 'Z' }));
  await no(setDoc(doc(u, 'accessi/uno@x.it'), { admin: true })); await si(setDoc(doc(a, 'accessi/due@x.it'), { op: '', admin: false }));
  await no(setDoc(doc(u, 'config/categorie'), { elenco: [] }));
  await no(deleteDoc(doc(a, 'accessi/capo@x.it'))); await si(deleteDoc(doc(a, 'accessi/due@x.it')));
});
test('backup: non si altera e non si cancella prima del tempo', async () => {
  const u = come('uno@x.it');
  await si(setDoc(doc(u, 'backup/n'), { il: Date.now(), completo: false }));
  await si(setDoc(doc(u, 'backup/n/parti/0'), { s: 'x' }));
  await si(updateDoc(doc(u, 'backup/n'), { completo: true }));
  await no(setDoc(doc(u, 'backup/n/parti/0'), { s: 'y' })); await no(updateDoc(doc(u, 'backup/n'), { n: 0 }));
  await no(deleteDoc(doc(u, 'backup/oggi'))); await si(deleteDoc(doc(u, 'backup/vecchio')));
});
