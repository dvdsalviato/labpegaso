// Copia automatica su una cartella del PC (Chrome/Edge su Windows): può essere anche OneDrive o una cartella di rete.
const apri = () => new Promise((ok, no) => {
  const r = indexedDB.open('labpegaso-cartella', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('k');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function usa(modo, f) {
  const db = await apri();
  try {
    return await new Promise((ok, no) => {
      const r = f(db.transaction('k', modo).objectStore('k'));
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
  } finally { db.close(); }
}
export const cartellaPossibile = 'showDirectoryPicker' in window;
export const leggiCartella = async () => (cartellaPossibile ? usa('readonly', (s) => s.get('dir')).catch(() => null) : null);
export async function scegliCartella() {
  const dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'labpegaso' });
  await usa('readwrite', (s) => s.put(dir, 'dir'));
  return dir;
}
export const togliCartella = () => usa('readwrite', (s) => s.delete('dir'));
export const permesso = (dir) => dir.queryPermission({ mode: 'readwrite' });
export const chiediPermesso = (dir) => dir.requestPermission({ mode: 'readwrite' });
export async function esisteFile(dir, nome) {
  try { return (await (await dir.getFileHandle(nome)).getFile()).size > 0; } catch { return false; }
}
export async function scriviFile(dir, nome, testo) {
  const w = await (await dir.getFileHandle(nome, { create: true })).createWritable();
  await w.write(testo); await w.close();
}
