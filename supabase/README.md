# Supabase setup

Lokale development gebruikt de Supabase CLI en Docker. Voer migraties niet handmatig uit via de hosted SQL Editor.

1. Start Docker Desktop.
2. Voer `npm run supabase:start` uit vanuit de projectroot.
3. Zet de lokale API URL en anon/publishable key in `.env.local`. Gebruik `npm run supabase:status` alleen voor servicestatus en lokale URL's.
4. Start de Next.js-app met `npm run dev`.

De bestaande migraties `0001` tot en met `0011` worden lokaal toegepast bij `supabase start`. Wijzig die bestanden niet.

Storage:
- Migratie `0007` maakt de private bucket `company-logos` aan.
- Maak logo's of documenten niet publiek.
- Gebruik nooit een `service_role` key in browsercode.

Hosted Staging blijft ongewijzigd. Gebruik geen `supabase db push`, `supabase migration repair` of database-reset tegen hosted omgevingen.
