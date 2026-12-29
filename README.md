# Krošnja

Porodično stablo koje raste kao krošnja, sa uspomenama (glas i tekst) uz svaku osobu.

Statična aplikacija bez build koraka: HTML, CSS i JavaScript moduli.

## Objavljivanje

GitHub: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.

## Gde je šta

- `js/store.js`: čuvanje podataka (za sada IndexedDB u pregledaču)
- `js/kin.js`: veze i nazivi srodstva
- `js/layout.js`: raspored krošnje po generacijama
- `js/view.js`: crtanje, pomeranje i zum
- `js/app.js`: panel, forme, uspomene

Podaci o porodici ne nalaze se u ovom repozitorijumu, već samo u pregledaču korisnika.
