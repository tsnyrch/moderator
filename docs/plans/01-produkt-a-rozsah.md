# Produkt a rozsah

Datum: 11. 11. 2026. Stav: návrh k diskusi, bez implementace.

## Hodnota pro zákazníka

„Udržujte diskusi ve svých komunitách podle vlastních pravidel. U každého zásahu víte proč nastal, kdo ho povolil a zda ho lze vrátit.“

První zákazníci: menší značky, tvůrci spravující Facebook Page, média, spolky a malé moderátorské týmy. Agenturní správa více klientů později. Pilotní segment doporučuji zúžit na české stránky s přibližně 1–50 tisíci komentářů měsíčně; jde o pracovní hypotézu, ne doloženou poptávku.

Počet sledujících není kapacitní ani cenová jednotka. Potřebujeme počet nových komentářů, délku textů, špičkovou rychlost, podíl odpovědí ve vláknech a čas moderátorů.

Citovaný příběh je inspirací pro workflow. Jeho tvrzení o hotovém kódu, provozu na konkrétních profilech, nákladech a kvalitě nejsou důkazem pro náš produkt. Konkrétní původní projekt ani jeho licenci jsme z poskytnutého textu jednoznačně neidentifikovali.

## Co se moderuje

Rozšířené zadání zahrnuje **textové komentáře, zprávy a příspěvky** v podporovaných spravovaných prostorech. Společný model proto bude obecný již od začátku. První release použije vybrané konektory z [matice platforem](08-platformy-a-konektory.md), nikoliv všechny současně. Pro Facebook jde nejprve o komentáře Page, pro Telegram/Discord o komunitní zprávy. Soukromé business konverzace například ve WhatsAppu mají vlastní přístupová a datová pravidla. Obrázky, video a hlas zůstávají mimo první textovou verzi; příloha bude označená jako nevyhodnocená.

Uživatel v zadání požaduje i skupiny a vlastní zeď. Tento záměr zachováváme v roadmapě, ale technickou dostupnost řeší [samostatná matice](02-proveditelnost-integraci.md). Podpora nesmí být v marketingu slíbena před ověřením.

## Základní cesta uživatele

1. Založí účet a organizaci.
2. Vybere platformu, připojí účet/bota podle jejího flow, vybere zdroj a dostane výsledek kontroly oprávnění a podporovaných akcí.
3. Vybere šablonu pravidel a zobrazí ukázky „ponechat / zkontrolovat / skrýt“.
4. Spustí režim sledování bez zásahů. Historický import je samostatná volba s limitem; výchozí start je od připojení.
5. Opraví návrhy a ověří, že pravidla odpovídají jeho komunitě.
6. Volitelně zapne schvalování nebo automatické skrývání.
7. Připojí Telegram, nastaví četnost souhrnů a výchozí časové pásmo Europe/Prague.
8. Průběžně kontroluje frontu, vrací chybné zásahy a sleduje zdraví připojení i spotřebu.

## Režimy moderace

| Režim | Co systém udělá | Co zůstává člověku |
|---|---|---|
| Sledování | Načte obsah, navrhne rozhodnutí, nic nemění na platformě | Vyhodnotit návrhy, upravit pravidla |
| Schvalování | Připraví návrh akce s odůvodněním | Potvrdit nebo odmítnout konkrétní zásah |
| Automatizace podle akce | Provede pouze výslovně povolené akce splňující pravidla a capabilities zdroje | Kontrola souhrnu, obnova tam, kde je možná, sporné případy |

Autonomie se nastavuje zvlášť pro hide, remove, delete, timeout a ban. Povolení hide se nikdy nepřeloží na smazání na jiné síti. Nevratné akce výchozí vyžadují schválení; případné automatické mazání je pozdější vědomá volba konkrétního zdroje. Sledování a schvalování fungují i tam, kde vratné skrývání neexistuje.

Výchozí režim je sledování. Přepnutí do automatického režimu je vědomá změna nastavení s přehledem dopadů a auditním záznamem. Na úrovni organizace i stránky existuje okamžité pozastavení automatických zásahů. Pouhé zobrazení tlačítka v UI nenahrazuje kontrolu režimu na backendu v okamžiku vykonání.

## Pravidla od jednoduchých po pokročilá

První verze: šablona + přepínače kategorií + vlastní výrazy + výjimky + náhled chování. Příklady kategorií: spam a podvodné odkazy, přímé urážky, výhrůžky, obtěžování, diskriminační útoky, zveřejňování osobních údajů. Nejasné případy směřují ke kontrole.

Kritika, nesouhlas, negativní zkušenost, citace urážky a samotná zmínka politického tématu nejsou ve výchozí šabloně porušením. Systém hodnotí pravidlo a kontext, nikoliv domnělou příslušnost autora. Názorový nesouhlas nesmí být skryt pod obecným štítkem „toxicita“.

Pokročilá pravidla později: podmínky AND/OR, výjimky podle příspěvku, omezená časová platnost pravidla, priority, pravidla pro reklamy, ochrana před hromadným spamem a simulace nové verze na historii. Nezačínat grafovým editorem. Vue Flow může přijít až po ověření potřeby.

## Skóre a odůvodnění

U každého vyhodnocení uložit kategorii, závažnost 1–10, odkaz na verzi pravidla, krátké odůvodnění a výsledek. Neukládat interní řetězec uvažování modelu. Skóre je pomůcka podle pravidel zákazníka, nikoliv objektivní hodnocení člověka.

| Rozsah | Pracovní interpretace |
|---|---|
| 1–2 | Bez porušení nebo zanedbatelný problém |
| 3–4 | Možné porušení závislé na kontextu |
| 5–6 | Zjevná urážka nebo opakované obtěžování |
| 7–8 | Závažný útok, diskriminační projev nebo doxxing |
| 9–10 | Konkrétní závažná výhrůžka či obdobně naléhavý případ k lidské kontrole |

Toto rozdělení je návrh k otestování na anotovaných datech. Výstup „confidence“ od LLM sám o sobě není kalibrovaná pravděpodobnost. Akci řídí kombinace pravidla, kvality ověřené na datech a režimu autonomie, nikoliv prosté `score >= 7`. Spam může vyžadovat skrýt i bez vysoké závažnosti; závažná výhrůžka může vyžadovat současně eskalaci člověku.

## Denní kandidáti k blokaci

Souhrn zohlední opakování doložených porušení v nastaveném období. Obsahuje citace, odkazy, důvody, předchozí opravy moderátorem a navrhovaný rozsah zásahu. Neoznačuje automaticky autora za bota nebo člena trollí farmy.

MVP umí připravit seznam a umožnit ruční rozhodnutí. Samotné blokování přes API se odemkne až po ověření podpory daného objektu a oprávnění. Je-li nedostupné, UI nabídne přechod do nativní správy; aplikace nesmí ruční krok vykázat jako potvrzený API zásah. Plně autonomní blokování je pozdější výslovně zapínaná funkce, podmíněná stejným ověřením a limity počtu zásahů.

## Audit a obnova

- Přesná citace dostupného textu v době rozhodnutí, identifikátor komentáře, stránky, příspěvku a autora, je-li platforma poskytne; čas a odkaz.
- Odděleně původní text a normalizovaná varianta pro vyhodnocení, verze editovaného komentáře.
- Verze pravidel a promptu, poskytovatel a identifikace modelu, výsledek validace, odůvodnění, skóre, spotřeba.
- Kdo navrhl, schválil a provedl akci; rozdíl mezi požadavkem, odpovědí API a ověřeným stavem.
- Zamítnutí návrhu, vrácení skrytí, změna nastavení, export a přístupy k citlivému auditu.
- Oprava vytváří novou událost. Citace však podléhá době uchování a případnému výmazu; „audit“ neznamená neomezené ukládání osobních dat.

Obnova je samostatná podporovaná operace, například `unhide` nebo `approve`, nikoliv smazání historie. U nevratného delete/redact/reject ji nenabízíme. Pokud autor obsah mezitím odstranil nebo platforma obnovu odmítne, uživatel dostane skutečný výsledek. Archivovaná citace není obnovená původní zpráva.

## Hranice MVP

Zahrnuto: účty a organizace, rozšiřitelné konektory, společný obsahový model, Mastra klasifikátor, jednoduchá pravidla, tři režimy, schvalovací fronta, podporované akce, audit, souhrny, měření spotřeby a provozní stavy. První pilot doloží minimálně dva různé typy zdrojů, pokud projdou přístupovými podmínkami; doporučení Telegram/Discord a Facebook Pages. Konkrétní pořadí je návrh. Telegram moderace a Telegram notifikace jsou oddělené funkce.

Odloženo: publikování příspěvků, automatické odpovědi, CRM, marketingové plánování, obrázková moderace, vizuální editor workflow, mobilní aplikace, terminál v dashboardu, globální seznam „špatných autorů“, automatické mazání a neověřené integrace profilů/skupin.
