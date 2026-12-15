# Funding Watch Duurzame Farmaceutische Zorg

Subsidies, beurzen en prijzen voor onderzoek naar duurzame farmaceutische zorg aan de
Universiteit Utrecht en Hogeschool Utrecht: https://robheerdink-collab.github.io/Funding-DFZ/

Zusterpagina van de [Funding Watch van Pharmacoepidemiology & Clinical Pharmacology](https://robheerdink-collab.github.io/funding-watch/).

## Hoe het werkt

- **Data** staan in `data/opportunities.json` (actief) en `data/archive.json` (gesloten). De
  toegestane waarden per veld staan in `config/profile.json`.
- **De pagina** (`index.html`, `assets/`) leest die data in de browser. Status en resterende
  dagen worden berekend op de dag zelf, dus een verlopen deadline staat nooit als open.
- **Wekelijkse update:** een geplande Claude-taak volgt [`UPDATE.md`](UPDATE.md), controleert de
  data en zet het resultaat online. Elke run laat een verslag achter in `updates/`.
- **Controle:** `scripts/build.mjs` keurt elke call. Klopt er iets niet, dan wordt er niets
  gepubliceerd. GitHub herhaalt die controle bij elke push en test wekelijks alle links.
- **Extra's uit de bouwstap:** `deadlines.ics` (agenda-abonnement) en `subsidies.csv`.

## Deelbare links

De pagina bewaart filters in de link, bijvoorbeeld:

- `…/Funding-DFZ/#van=HU`: calls waarbij de HU aanvrager of partner kan zijn
- `…/Funding-DFZ/#van=samen`: calls waar UU en HU allebei in passen
- `…/Funding-DFZ/#lijn=tra`: onderzoekslijn Transitie (`imp`, `sam`, `tra`, `tal`)

## Zelf aanpassen

Wijzig `data/opportunities.json` op GitHub (potlood) en commit. Gebruik alleen waarden uit
`config/profile.json`. Wil je de wekelijkse update anders, pas dan `UPDATE.md` aan; extra bronnen
zet je in `sources` in `config/profile.json`.

```bash
node scripts/build.mjs          # verlopen calls archiveren, controleren, bestanden maken
node scripts/build.mjs --check  # alleen controleren
python3 -m http.server          # daarna http://localhost:8000
```

Letter: Atkinson Hyperlegible Next, SIL Open Font License (`assets/fonts/OFL.txt`).
