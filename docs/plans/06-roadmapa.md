# Roadmapa a akceptační podmínky

Datum: 11. 11. 2026. Žádná vývojová fáze ještě nezačala. Odhady níže jsou pracovní rozsahy pro jednoho zkušeného full-stack vývojáře, nikoliv slíbené termíny; externí Meta review nemá v tomto plánu odhad dokončení.

**Rozšířený rozsah:** více platforem, Mastra a hranice MIT/proprietární vrstvy. Původní číselné odhady u fází jsou pouze baseline úzkého Pages pilotu; **nejsou aktuálním odhadem celého rozšířeného produktu**. Nový odhad vznikne po platformních a Mastra spikech a výběru prvních konektorů. Telegram moderace a Telegram oznámení jsou dvě samostatné práce.

## Přehled závislostí

```mermaid
flowchart LR
  P0[P0 Rozsah a licenční hranice] --> P1[P1 Konektory / Mastra / benchmark]
  P1 --> P2[P2 Základ a režim sledování]
  P2 --> P3[P3 Schvalování a podporované akce]
  P3 --> P4[P4 Automatizace podle akcí a oznámení]
  P4 --> P5[P5 Placená beta]
  P5 --> P6[P6 Další platformy a pravidla]
  R[Produkční a komerční přístupy vydávaných konektorů] --> P5
```

Facebook skupiny a osobní profily mají vlastní blokovanou větev výzkumu. Ostatní konektory se mohou posouvat podle své dostupnosti; Reddit/WhatsApp ani Meta review nemusí blokovat release již ověřených zdrojů. Aplikace nesmí neověřenou platformu označit jako podporovanou. Doporučené vlny jsou v [08](08-platformy-a-konektory.md).

## P0 — Produktová příprava

Stav: **dokumentace připravena**, produktové hypotézy zůstávají otevřené.

- [x] Zapsat nápad, stack, návrh MVP a odložené funkce.
- [x] Provést veřejnou rešerši konkurence s cenami a mírou jistoty.
- [x] Zaznamenat omezení skupin a odlišit osobní profil od Page.
- [x] Zapsat centrální design a výslovně zvolenou paletu Signal Orange.
- [x] Doplnit více platforem, Mastra jako zvolenou vrstvu a návrh MIT/proprietárního rozdělení.
- [x] Porovnat sandboxy a po zdůraznění hotového Mastra adaptéru doporučit první experiment s E2B; microsandbox ponechat jako alternativu.
- [ ] Potvrdit první segment, první dva odlišné typy zdrojů a přijatelnost komerčního reuse MIT core.
- [ ] Vybrat 3–5 zájemců o pilot a zjistit jejich reálný objem a moderátorské náklady.
- [ ] Získat oprávněný přístup k testovací Page a zvolit správce Meta aplikace.

Výstup: zúžený pilotní use case a seznam předpokladů. Bez něj nedávat termín finálního SaaS.

## P1 — Platformní, Mastra a klasifikační experiment

Odhad: **4–8 pracovních dní** interní práce; čekání na Meta nezahrnuto.

- [ ] Splnit experiment M0 z [integrací](02-proveditelnost-integraci.md).
- [ ] Splnit Mastra M1 podle [10](10-mastra-agentni-jadro.md), včetně restartu, izolace a PostgresStore.
- [ ] Sandbox S1 podle [11](11-sandbox-microsandbox-e2b.md): nejprve ověřit E2B + `@mastra/e2b` pod Bun, izolaci, egress, lifecycle a náklady. U self-hostingu doložit Linux/KVM a funkčnost adaptéru s vlastním endpointem; u cloudu region a datové podmínky. Je podmínkou sandboxovaných funkcí, nikoliv automaticky blokací textového režimu bez tools.
- [ ] Pro Telegram a Discord ověřit příjem, oprávnění, nevratné akce na vlastním testovacím obsahu a jejich pravdivé zobrazení.
- [ ] Reddit: před komerčním konektorem ověřit schválení, Devvit cestu a externí inference; WhatsApp: aktuální Business/Groups dostupnost a rozsah akcí.
- [ ] Sepsat capability manifest pro první konektory; vybrat minimálně dva s odlišným typem obsahu/akce pro pilot.
- [ ] Ověřit čistý build MIT core bez proprietárního importu; návrh závislostí a licencí podle [09](09-open-core-a-licence.md).
- [ ] Zapsat scope, assety, API verzi, rate limits a checklist produkčního review.
- [ ] Ověřit získání odpovědí ve vláknech, editací a nových komentářů pod starými příspěvky.
- [ ] Připravit přibližně 300–500 anotovaných českých příkladů pro první orientaci; reprezentativní produkční vzorek řešit zvlášť.
- [ ] Porovnat alespoň dva vhodné klasifikační přístupy podle kvality, ceny a latence. Nemusí jít o dva poskytovatele.
- [ ] Otestovat instrukce v komentáři, citace, slang, chybějící kontext a nekonfliktní negativní hodnocení.
- [ ] Ověřit základní kompatibilitu konkrétních verzí Bun/Elysia/Zod/Eden/Drizzle, než vznikne rozsáhlý skeleton.

Akceptace: sanitizovaný důkaz čtení a podporované akce pro každý vybraný typ zdroje, včetně obnovy pouze tam, kde je možná; popsaná cesta k produkčním a komerčním právům; naměřená klasifikace a náklad. Pro Pages zůstává read → hide → unhide. Neprokázaný ban blokuje příslib banu, nikoliv vydání jiných ověřených funkcí. Mastra M1 musí doložit trvalé výsledky i po restartu.

## P2 — SaaS základ a sledování bez zásahů

Odhad: **7–12 pracovních dní**, po technickém go z P1.

- [ ] Monorepo, CI, migrace a oddělené konfigurace prostředí.
- [ ] MIT balíčky a community runner oddělené od proprietární SaaS vrstvy; samostatné buildy.
- [ ] Obecný ContentItem, capabilities a konektorový kontrakt; první schválený konektor, následně druhý odlišný typ.
- [ ] Účet, organizace, role, session a bezpečné propojení zdroje podle jeho OAuth/bot flow.
- [ ] Centrální theme provider a základní UI podle [designu](04-design-a-ux.md).
- [ ] Ingestion, checkpointy, trvalá fronta, deduplikace a dohledání po výpadku.
- [ ] Jednoduchá pravidla a Mastra klasifikace, archiv a detail obsahové položky.
- [ ] Zdraví připojení a transparentní stav nevyhodnoceného obsahu.
- [ ] Měření spotřeby bez zpoplatnění pilotu.

Akceptace: dva tenanty nevidí ani neovládají data druhého; replay události nevytvoří duplicitní účtovanou evaluaci; restart workeru neztratí potvrzeně přijaté komentáře; žádná cesta režimu sledování nezmění obsah na platformě.

## P3 — Lidské schvalování a platformní akce

Odhad: **5–8 pracovních dní**.

- [ ] Návrh akce, schválení/odmítnutí a aktuální autorizace na backendu.
- [ ] Ověřené platformní akce a výsledek; hide/unhide jen pro podporované zdroje, zvláštní souhlas pro delete/reject/redact.
- [ ] Oddělený vykonavatel akcí, idempotence a řešení souběhu.
- [ ] Zneplatnění návrhu po změně komentáře či pravidla.
- [ ] Audit verze obsahu, pravidel, modelu, schvalujícího a výsledku.
- [ ] Export oprávněným uživatelem a základní retenční/výmazový proces.

Akceptace: po timeoutu se ověří stav před opakováním; staré schválení neplatí pro nový obsah; odebraná role nepovolí schválení; ruční obnovení nepřebije dobíhající stará úloha. API úspěch a prohlédnutí živého výsledku evidovat odděleně.

## P4 — Automatizace podle akcí a Telegram oznámení

Odhad: **5–8 pracovních dní**, až po vyhodnocení sledování/schvalování.

- [ ] Vědomé zapnutí automatického režimu po zdrojích a typech akcí; povolení hide nikdy neopravňuje delete.
- [ ] Denní a průběžné limity, tenantové pause tlačítko a detekce neobvyklého množství zásahů.
- [ ] Telegram párování, souhrny, individuální oprávnění a expirující schvalovací callbacky.
- [ ] Denní kandidáti k blokaci, výchozí ruční rozhodnutí a jasná informace o dostupnosti API akce.
- [ ] Nedoručené zprávy a čekající schválení viditelné v dashboardu.
- [ ] Kontrola obnovy po odpojení stránky a výpadku modelu.

Akceptace: podvržený/duplicitní callback neprovede zásah; zpráva do cizího chatu neodhalí tenantová data; pause zastaví i čekající automatické úlohy; digest se nezašle dvakrát při restartu plánovače nebo změně času. Pro zbytkovou nejistotu doručení vést stav a nepředstírat přesně-jednou garanci Telegramu.

## P5 — Placená beta

Odhad: **7–12 pracovních dní** přípravy plus **2–4 týdny pilotního pozorování**; část práce může překrývat pilot, ne však nahrazovat důkaz kvality.

- [ ] Ověřená zákaznická instalace a komerční přístup každého vydávaného konektoru; u Meta také uživatel mimo vývojářské role.
- [ ] Nevratné akce mají zobrazené následky, nepodporované funkce se nevykonávají a výpadky historie jsou přiznané.
- [ ] Licence veřejného core, notices/SBOM, kontrola distribučních artefaktů a pravidla kontribucí podle [09](09-open-core-a-licence.md).
- [ ] Pokud release používá sandbox: úspěšný S1, aktualizace runtime/obrazů, cleanup opuštěných úloh, retence snapshotů a ověřené oddělení execution hostu od provider secrets.
- [ ] Finalizované tarify podle naměřených nákladů, billing a idempotentní billing webhooky.
- [ ] Jednoznačný limit komentářů, upozornění na spotřebu a pravidlo po vyčerpání.
- [ ] DPA, obchodní podmínky, privacy informace, seznam zpracovatelů a retenční pravidla s odbornou kontrolou.
- [ ] Zálohy mimo primární stroj, vyzkoušené obnovení a výmaz po obnově.
- [ ] Monitoring skutečné fronty, tokenů, doručení, nákladů a chyb platformy.
- [ ] Postup podpory, řešení chybných zásahů a pozastavení účtu/služby.
- [ ] Veřejný web s pravdivým seznamem podporovaných typů účtů.

Akceptace: úspěšné obnovovací cvičení, známé skutečné náklady podle objemu, doložené metriky kvality a schválené provozní hranice. Počáteční nasazení neslibuje 24/7 lidskou podporu ani enterprise SLA.

## P6 — Rozvoj podle poptávky

Produktově požadovaný katalog zahrnuje Telegram, Discord, Facebook, Instagram, WhatsApp, Reddit a další proveditelné sítě. Doporučená vlna A: Telegram/Discord/Pages; B: Instagram, YouTube, Twitch a podmíněně Reddit/WhatsApp; C: Matrix, Slack a další ověřené kandidáty. Neznamená to odsunout všechny nefacebookové zdroje až po betě: nejméně dva odlišné typy mají ověřit společný model již v P2–P4. Zbytek se vydává průběžně podle poptávky a přístupů.

Možné samostatné iniciativy: historie verzí s porovnáním pravidel, druhé posouzení sporné klasifikace, zákaznický API klíč, MCP klient, webhook export, delší audit, SSO, dedikovaný hosting, multimodální moderace. Vizuální workflow editor až po důkazu, že formulář nedostačuje. Osobní profily a skupiny zůstávají výzkumný backlog závislý na oficiálním API.

## Metriky pilotu a podmínky automatizace

| Metrika | Jak ji měřit | Pracovní cíl, nikoliv hotové SLA |
|---|---|---|
| Přesnost návrhů skrytí | Správné zásahy / všechny navržené zásahy na lidsky posouzeném vzorku | Usilovat o ≥98 % před plošnější automatizací |
| Záchyt porušení | Správně zachycená porušení / všechna lidsky označená porušení | Zveřejnit po kategoriích, ne pouze jedno číslo |
| Falešné zásahy do legitimního obsahu | Chybně skryté / všechny legitimní komentáře ve vzorku | Navržený cíl ≤1 %, potvrdit dostatečným vzorkem |
| Latence | Čas detekce zvlášť od času rozhodnutí a vykonání | Pro webhook cestu cílit p95 do 2 minut po přijetí; polling přičítá interval |
| Úplnost | Porovnat s kontrolním seznamem testovací Page v definovaném okně | Žádná známá ztráta ve zkoušeném scénáři; nepřisuzovat 100% platformní garanci |
| Náklad | Model + infrastruktura + podpora / zpracovaný objem | Rozhodnout tarif až z reálných dat |

Malá sada 300–500 příkladů je start, ne statistický důkaz cílové chybovosti. Zvlášť vyhodnocovat vzácné závažné kategorie a uvádět velikost vzorku i nejistotu. Sporné anotace mají druhého posuzovatele. Počet vrácených zásahů sám podhodnocuje chyby, protože ne každý zákazník vše kontroluje.

Historický odhad původního úzkého Pages P1–P5 byl **28–48 vývojových dní** plus pilot a externí čekání. Rozšíření o více sítí, Mastra spike a samostatně distribuovatelné jádro vyžaduje nový odhad po P1; uvedený součet na něj nelze vztahovat. Předmětem aktuálního zadání je stále pouze dokumentace a rešerše.
