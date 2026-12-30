# Lab Pegaso

Contatore dei lavori di laboratorio: rientri, nuovi PC, assemblati, varie, con un tocco su + o −. Webapp per PC e smartphone, aggiornata in tempo reale, con storico per operatore e backup giornaliero.

**Il repository è pubblico:** qui non vanno mai chiavi, password, backup o dati dei clienti.

## Primo avvio

1. **Firebase** > crea il progetto (nome consigliato: `labpegaso`).
2. **Authentication** > Metodo di accesso > abilita **Google**.
3. **Firestore Database** > crea, edizione Standard, modalità produzione, area **europe-west** (o eur3). In **Regole** incolla `firestore.rules` e pubblica.
4. Impostazioni progetto > Le tue app > aggiungi **app Web**, spuntando **Firebase Hosting**. La configurazione non va copiata: l'app la legge da sola.
5. Impostazioni progetto > Account di servizio > **Genera nuova chiave privata**. Il contenuto del file JSON va nel secret GitHub `FIREBASE_SERVICE_ACCOUNT`.
6. Secret `KEYSTORE_B64` e `KEYSTORE_PASSWORD` per l'APK.
7. GitHub > Actions > Pubblica > **Run workflow**.
8. Apri il sito e accedi **subito**: il primo account che entra diventa amministratore. Gli altri si abilitano da Impostazioni > Utenti.

## Android

Pacchetto `com.dvdsalviato.labpegaso`. L'APK apre il sito a schermo intero (Trusted Web Activity) e si scarica dalla release `app`. L'accesso Google passa da Chrome.

- SHA-1: `9F:1B:B8:9E:C0:F8:65:A7:8B:E0:5C:7D:FE:4C:CF:82:2D:BB:2A:EE`
- SHA-256: `C0:45:A3:FF:B8:9D:70:65:E0:25:5A:F6:9B:D0:05:EC:8A:A8:58:81:4F:5E:E0:7F:3B:5F:47:F2:A8:5E:02:81`

## Sviluppo

```
npm ci
npm run build        # crea public/
npm test             # logica
npm run test:regole  # regole Firestore (emulatore)
npm run test:e2e     # app completa, due dispositivi (emulatori)
```

Aggiungendo `?prova` all'indirizzo si usa l'app con dati finti salvati solo nel browser.
