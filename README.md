# Krošnja

Porodično stablo koje raste kao krošnja, u kojoj svaka osoba ima album: slika, tekst i sećanje snimljeno glasom ili kamerom.

Statična aplikacija bez build koraka: HTML, CSS i JavaScript moduli.

## Objavljivanje

GitHub: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.

## Gde je šta

- `js/config.js`: adresa i javni ključ Supabase projekta
- `js/auth.js`: prijava, registracija i nova lozinka
- `js/cloud.js`: podaci na nalogu, pozivnice i uloge (vlasnik, urednik, član)
- `js/store.js`: čuvanje podataka, kopija i uvoz; bira između `js/cloud.js` (nalog) i `js/local.js` (pregledač)
- `supabase/schema.sql`: tabele, pravila pristupa i prostor za snimke
- `js/kin.js`: veze i nazivi srodstva
- `js/layout.js`: raspored krošnje po generacijama
- `js/view.js`: crtanje, pomeranje i zum
- `js/app.js`: panel i forme za osobe
- `secanje.html`, `js/invite.js`: strana za onoga ko je dobio link za sećanje, bez naloga
- `js/family.js`: nova porodica od dela postojeće
- `uputstvo.html`: uputstvo za korišćenje, slike su u `uputstvo/` (izmišljena porodica)
- `js/photo.js`: smanjivanje slika, isečak za krug i prikaz cele slike
- `js/recorder.js`: snimanje glasa i videa
- `js/album.js`: albumi: slika, tekst i sećanje (audio ili video)
- `js/dates.js`: datum sećanja (godina, po želji mesec i dan) i hronološki red u albumu
- `js/tags.js`: označavanje osoba na strani, da se vidi i u njihovim albumima

Podaci o porodici ne nalaze se u ovom repozitorijumu, već u Supabase bazi, gde krošnju vide samo njen vlasnik i članovi koje je pozvao. Dok `js/config.js` nije popunjen, čuvaju se samo u pregledaču.
