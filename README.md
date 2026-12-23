# Project Invoice — Starter 0.1

Nederlandstalige responsive facturatie-webapp voor Belgische zelfstandigen en kleine ondernemingen.

## 1. Vereisten
- Node.js LTS (bij voorkeur Node 22)
- npm
- Git
- Docker Desktop
- Supabase CLI via `npx supabase` (geen globale installatie vereist)

## 2. Omgevingen
- **Development:** lokale Supabase via Docker. Gebruik alleen deze omgeving voor dagelijkse ontwikkeling.
- **Staging:** hosted project `depbrdzbrrbciulfeyyh`. Niet gebruiken als lokale database.
- **Production:** bestaat nog niet. Maak nu geen Production-project aan.

Koppel lokale development nooit aan Staging. Zet in `.env.local` alleen de lokale URL. `npm run env:check` controleert dat zonder sleutels te tonen.

## 2.1 Werkwijze
**Normale development**
1. Start Docker Desktop.
2. `npm run supabase:start`
3. `npm run supabase:status`
4. `npm run env:check`
5. `npm run dev`

**Nieuwe migratie**
1. Maak het bestand lokaal met `npx supabase migration new <naam>`.
2. Review de SQL.
3. Pas ze lokaal toe met `npx supabase migration up`. Wijzig `0001` tot en met `0011` niet.
4. Draai `npm test`, `npm run typecheck` en de relevante lokale controles.

**Staging**
1. Review de migratie.
2. Bevestig project ref `depbrdzbrrbciulfeyyh`.
3. `npm run supabase:staging:status`
4. `npm run supabase:staging:dry-run`
5. Voer een echte Staging-deploy alleen uit na expliciete menselijke goedkeuring.
6. Gebruik geen `--yes` in scripts en koppel de lokale checkout niet aan Staging.

**Production**
Production blijft gescheiden van Staging. Deze sprint maakt geen Production-project aan.

## 3. Installeren
```bash
npm install
cp .env.example .env.local
```

Start daarna de lokale Supabase-stack. Zet in `.env.local` de lokale URL `http://127.0.0.1:54321` en de lokale anon/publishable key. `npm run supabase:status` toont alleen servicestatus en lokale URL's, geen sleutels.

## 4. Lokale Supabase
Docker Desktop moet draaien.

```bash
npm run supabase:start
npm run supabase:status
```

De lokale API luistert standaard op `http://127.0.0.1:54321`. Studio staat op `http://127.0.0.1:54323`. Mailpit staat op `http://127.0.0.1:54324`. Lokale analytics/Vector staan uit, omdat de applicatie die logpipeline niet gebruikt.

Bij de eerste start past de CLI de bestaande migraties `0001` tot en met `0011` toe op de lokale database. Wijzig die migraties niet.

Stop de lokale stack met:

```bash
npm run supabase:stop
```

## 5. Applicatie starten
Zet in `.env.local` alleen de lokale Supabase-URL en de lokale anon/publishable key. Gebruik nooit een `service_role` key in de browser of in `NEXT_PUBLIC_` variabelen. `npm run env:check` weigert een hosted URL.

```bash
npm run dev
```

Open http://localhost:3000.

## 6. Database
Na registratie en login kan een gebruiker via de beveiligde RPC `create_company_for_current_user` een onderneming aanmaken. De functie voegt de gebruiker toe als owner.

De private storage-bucket `company-logos` wordt aangemaakt door migratie `0007`.

## 7. Huidige scope
- Werkende navigatie en responsive schermen
- Dashboard, inkomend, uitgaand, klanten, uploadcentrum, instellingen
- Supabase Auth, bedrijfs-onboarding en tenantisolatie via RLS
- Uitgaande conceptfacturen, bewerken en annuleren
- Nog geen echte Peppol-API, OCR of factuurverzending

## 8. Belangrijke waarschuwing
Dit is een ontwikkelstarter, geen boekhoudkundig of fiscaal gecertificeerd product. Laat factuurregels, btw-behandeling, bewaartermijnen, privacy en Peppol-conformiteit valideren vóór productiegebruik.