# Design a UX

Datum: 11. 11. 2026. **Uživatel výslovně zvolil Signal Orange / Ink / Warm Paper.** Tato volba platí pro další návrhy; není potřeba ji znovu vybírat.

Rozšíření na více sítí nemění zvolený vzhled. Obrazovky níže generalizovat na zdroje a obsahové položky (komentář/zpráva/příspěvek). Každý zdroj zobrazuje platformu a skutečné capabilities podle [08](08-platformy-a-konektory.md). `packages/ui` a theme provider jsou součástí plánované proprietární vrstvy podle [09](09-open-core-a-licence.md).

Použitý zdroj: skill `xsnyrch-design-system`, zejména `references/palette-selection.md` a `references/rules.md`. Následující parametry jsou přeneseny do projektu, aby plán nezávisel pouze na lokální dostupnosti skillu. Jeho kompletní komponentové specifikace znovu použít při implementaci.

## Centrální vzhled

Požadavek na jedno místo pro globální nastavení realizovat veřejnou komponentou **`AppThemeProvider.vue`** a jedinou konfigurací tématu v balíčku `packages/ui`. Provider aplikuje CSS proměnné a zpřístupní zvolený režim. Dashboard i pozdější veřejný web jej použijí u kořene aplikace.

Nejde o jednu obří komponentu obsahující všechny obrazovky. Všechny komponenty čerpají jednotný vzhled z jednoho zdroje. Pro zákazníky v MVP nevytvářet volný editor libovolného CSS; globální nastavení je nejprve správa produktu.

Návrh budoucích souborů:

```text
packages/ui/src/theme/theme.config.ts   centrální hodnoty a sémantické role
packages/ui/src/theme/AppThemeProvider.vue
packages/ui/src/theme/theme.css         mapování do CSS a Tailwind 4
packages/ui/src/components/             sdílená primitiva
```

Konfigurace je jediný zdroj hodnot. `theme.css` pouze propojí proměnné s Tailwind tokeny, nebude druhou ručně udržovanou kopií barev. Lokální komponenty nepoužijí natvrdo zadané akcenty a náhodné odstíny. Výjimku je nutné pojmenovat a zdůvodnit.

## Paleta a typografie

| Původní role | Hodnota | Použití v návrhu |
|---|---|---|
| Signal Orange | `#FF4D00` | Značkový akcent; nikoliv automaticky drobný text nebo pozadí s bílým textem |
| Ink | `#0B0C0E` | Hlavní text a silný kontrast |
| Warm Paper | `#F5F4F0` | Klidná základní plocha |
| Tmavší oranžová | `#C83700` | Kandidát pro přístupnější drobný akcentový text a některé aktivní stavy |

Jde o původní hodnoty palety ze skillu, nikoliv již otestované kompletní téma. Barvy povrchů, hranic, sekundárního textu, hover/focus a stavů budou odvozené a takto označené. Před vydáním proměřit kontrasty každé kombinace. Barva značky není barva všech varování.

- Roboto pro UI, váhy 300/400/500; běžný text 400, důraz 500.
- Typografická stupnice velikost/řádek: 28/36, 22/30, 18/24, 16/24, 14/22, 13/20 a 12/18 px.
- Mezery: 4, 8, 12, 16, 24, 32, 48, 64 px. Rádiusy: 5, 8, 12 px.
- Jemná 1px dělení, Lucide ikony typicky 16 px.
- Ovládání běžně 36 px, kompaktně 32 px; na dotykových plochách zajistit alespoň 44 × 44 px cíl.
- Klidné světlé rozhraní, střídmý akcent a jedna dominantní akce v rozhodovací skupině.

Tmavý režim, nové logo a white-label jsou další návrhové úkoly. Nepřebírat automaticky značku ani logo ToSpec.build. Identita Moderátoru bude vlastní.

## Sémantické tokeny a primitiva

Role: `background`, `surface`, `surface-muted`, `text`, `text-muted`, `border`, `accent`, `accent-hover`, `focus-ring`, `success`, `warning`, `danger`, `info`. Doplnit tokeny hustoty, šířek obsahu, písma, rádiusů a stavů disabled/loading. Konkrétní názvy API tématu jsou návrh.

První primitiva: Button, IconButton, Input, Select, Checkbox/Switch, Badge, Card, Table/List, Tabs, Dialog, Drawer, Toast, EmptyState, LoadingState, Pagination. Doménové komponenty: CommentCard, SeverityBadge, RulePreview, ActionTimeline, ConnectionStatus a UsageMeter. Doménové komponenty skládají primitiva a nepřepisují základní styl.

Závažnost vždy zobrazit číslem a slovním významem. „Čeká na schválení“, „Skrývání probíhá“, „Skryto“ a „Výsledek neověřen“ jsou odlišné stavy, ne společná zelená fajfka.

## Obrazovky první verze

| Obrazovka | Hlavní obsah a akce |
|---|---|
| Přehled | Stav propojení, režim, nezpracované komentáře, skutečně provedené zásahy, spotřeba |
| Komentáře | Fronta nových/sporných/skrytých, filtry podle stránky, pravidla, skóre a času |
| Detail komentáře | Citace a dostupný kontext, důvod, verze pravidla, historie, schválit/odmítnout/obnovit |
| Pravidla | Šablona, přepínače, výjimky, testovací komentář, náhled dopadu změny |
| Připojené stránky | OAuth, scopes a capabilities, poslední synchronizace, znovupřipojení a odpojení |
| Telegram a souhrny | Párování, příjemci, čas, rozsah citací a testovací zpráva po akci uživatele |
| Audit | Hledání událostí, filtry, časová osa a oprávněný export |
| Tým a tarif | Členové a role, spotřeba, limity, fakturační stav |

Detail na desktopu může být pravý drawer vedle seznamu, na mobilu samostatná stránka. Dlouhé citace musí jít rozbalit bez ztráty kontextu. Seznamy serverově stránkovat; automatické načítání nemá posouvat položku pod kurzorem při rozhodování.

## Ochrana před omyly v UX

Uživatel před schválením vidí přesný obsah, platformu, zdroj a konkrétní akci. Obnovení je dostupné jen u doložené vratné operace. Smazání zprávy a jiné nevratné zásahy mají výslovný popis následku a výchozí lidské schválení; nejsou maskované obecným tlačítkem „Skrýt“. Hromadné akce zobrazí počet, rozsah i nepodporované položky a aplikují stejné kontroly jako jednotlivé zásahy. Při smíšených platformách nelze jednu akci potichu nahradit jinou.

Po změně obsahu nebo pravidla zobrazit „Návrh je zastaralý, je potřeba nové vyhodnocení“. Po odpojení Meta „Moderace je pozastavena, připojte stránku znovu“. Po překročení kapacity „Část komentářů čeká na zpracování“; nikdy ne „Vše v pořádku“, pokud pouze neběží worker.

Ruční oprava nesmí být interpretována jako automatický trénink modelu. Umožníme ji zaznamenat a nabídnout návrh úpravy pravidla, který uživatel uvidí před aktivací.

## Přijetí designu při implementaci

Změna akcentu či hustoty v centrální konfiguraci se projeví v reprezentativních obrazovkách bez úprav lokálního CSS. Ověřit klávesnici, viditelný fokus, čtečky, kontrast, dlouhé české texty, loading/empty/error stavy a mobilní rozložení. Stav nesmí záviset jen na barvě. V tuto chvíli neexistuje renderovaný návrh ani důkaz vizuálního testu.
