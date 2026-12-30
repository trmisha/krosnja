# Krošnja

Porodično stablo koje raste kao krošnja, u kojoj svaka osoba ima album: slika, tekst i sećanje snimljeno glasom ili kamerom.

Statična aplikacija bez build koraka: HTML, CSS i JavaScript moduli.

## Objavljivanje

GitHub: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.

## Gde je šta

- `js/config.js`: adresa i javni ključ Supabase projekta
- `js/auth.js`: prijava, registracija i nova lozinka
- `js/store.js`: čuvanje podataka, kopija i uvoz; bira između `js/cloud.js` (nalog) i `js/local.js` (pregledač)
- `supabase/schema.sql`: tabele, pravila pristupa i prostor za snimke
- `js/kin.js`: veze i nazivi srodstva
- `js/layout.js`: raspored krošnje po generacijama
- `js/view.js`: crtanje, pomeranje i zum
- `js/app.js`: panel i forme za osobe
- `js/album.js`: albumi: slika, tekst i sećanje (audio ili video)

Podaci o porodici ne nalaze se u ovom repozitorijumu, već u Supabase bazi, gde svaki nalog vidi samo svoju krošnju. Dok `js/config.js` nije popunjen, čuvaju se samo u pregledaču.
