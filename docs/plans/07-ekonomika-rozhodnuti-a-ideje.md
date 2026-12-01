# Ekonomika, rozhodnutí, rizika a ideje

**Aktualizace názvu 11. 11. 2026:** uživatel vybral **TalkWarden**. Starší návrhy názvů a otázky níže jsou historické. Výběr a předběžná kontrola jsou v [12](12-nazev-a-predbezna-kontrola.md), zadání další implementační relace v [13](13-prompt-prototyp-talkwarden.md). Samotná aplikace zatím implementovaná není.

Datum: 11. 11. 2026. Ceny vlastního produktu, rozpočty a názvy jsou hypotézy pro validaci. Žádný tarif ani dodavatel nebyl objednán.

Rozšíření zadání přidává Mastra, více sítí a plánované MIT/proprietární rozdělení. Níže uvedené kapacity a cenové tabulky zůstávají **baseline původního komentářového Pages produktu**, nikoliv schválenou cenou libovolného chatového provozu. Nové obchodní předpoklady jsou popsány v následující části.

## Dopad více platforem a otevřeného jádra

Základní měřenou jednotkou bude unikátně zpracovaná obsahová položka ve zdroji (komentář, zpráva, příspěvek), se zobrazeným typem a limity kontextu. Telegram/Discord/Twitch mohou generovat řádově jinou frekvenci než komentáře Page. Ověřit, zda se prodává společný pool položek, nebo oddělené chatové balíčky; žádnou konverzi cen neskrývat za neurčité „AI kredity“. Interní retry a duplicitní události se nadále znovu neúčtují.

Do kalkulace přidat trvalá Gateway spojení, backfill podle platformy, komerční API poplatky/smlouvy (například Reddit nebo X, konkrétní ceny zatím neověřeny) a business messaging poplatky pro případné odesílání WhatsApp zpráv. Mastra není předplatné modelu; provoz vybraných open-source částí a případné placené enterprise/hostované služby jsou odlišné položky. Vlastní API inference se měří dál.

Provozovaný SaaS prodává UI, aktualizace, hosting, onboarding, týmovou práci a podporu. MIT core může běžet samostatně bez našeho předplatného; nemá skrytou technickou povinnost platit cloudu. Publikace core přidá náklad na dokumentaci, balíčky, kompatibilitu a komunitní podporu. Detaily licencí a přijatelný komerční reuse jsou v [09](09-open-core-a-licence.md).

Self-hosted sandbox (E2B nebo microsandbox) přidává podle rozsahu použití execution host s funkční virtualizací, RAM pro souběh, image cache, případné snapshoty, monitoring a práci na aktualizacích. Žádný licenční poplatek za open-source runtime neznamená nulové provozní náklady. Původní infrastrukturní obálka níže tyto kapacity nedokládá; po S1 přepočítat variantu na job versus dávku a textovou klasifikaci bez microVM. E2B je první doporučený kandidát díky hotovému Mastra adaptéru, který může snížit integrační a údržbovou práci; to samo neprokazuje nižší celkové náklady. Má variantu vlastního hostingu nebo cloudového tarifu a usage; cenové zdroje jsou v [11](11-sandbox-microsandbox-e2b.md). Bez nového měření nepromítat konkrétní cenu sandboxu do našich tarifů.

## Nákladový model

Citovanou částku 500 Kč za asistenta a 500 Kč za server nelze považovat za celkovou cenu provozu SaaS. Pro náš návrh jsou náklady samostatně:

1. API, worker a databáze, úložiště a zálohy.
2. Modelová inference podle délky kontextu a výstupu, retry a opakovaného vyhodnocení.
3. Monitoring, e-mail pro přihlášení/obnovu účtu a další provozní služby.
4. Platební poplatky, podpora, řešení incidentů, aktualizace Meta a bezpečnostní údržba.
5. Vývoj a produktová práce, které nepatří do slibu „server za 500 Kč“.

Předplatné vývojového asistenta je nástroj vývojáře; pro produkt plánujeme modelové API. [OpenAI dokumentace](https://learn.chatgpt.com/docs/auth) rozlišuje tyto způsoby přístupu a [API ceník](https://developers.openai.com/api/docs/pricing) uvádí spotřební sazby. Finální model zatím nevybíráme podle ceny samotné.

### Výpočet inference

```text
náklad_USD = počet_klasifikací ×
  ((průměr_vstupních_tokenů × sazba_vstupu) +
   (průměr_výstupních_tokenů × sazba_výstupu)) / 1 000 000
```

Kontext zahrnuje pravidla, příspěvek i potřebnou část vlákna, nikoliv jen délku komentáře. Delší pravidla, překlady, obrázky, druhý posudek, retry a účtované reasoning tokeny mohou změnit cenu. Návrh proto sleduje skutečné usage poskytovatele a neodhaduje fakturaci pouze z délky textu.

**Ilustrační scénář, nikoliv nabídka poskytovatele ani benchmark:** 1 000 vstupních + 120 výstupních tokenů na komentář, sazby 0,10 USD / 1 mil. vstupních a 0,50 USD / 1 mil. výstupních tokenů, rezerva 20 % na dodatečné zpracování. Alternativní dražší scénář má desetkrát vyšší sazby. Plánovací kurz 24 Kč/USD není ověřený tržní kurz.

| Komentáře za měsíc | Levnější scénář včetně 20 % | Přepočet při plánovacím kurzu | Desetinásobné sazby |
|---|---:|---:|---:|
| 5 000 | 0,96 USD | cca 23 Kč | cca 230 Kč |
| 25 000 | 4,80 USD | cca 115 Kč | cca 1 152 Kč |
| 100 000 | 19,20 USD | cca 461 Kč | cca 4 608 Kč |

Tabulka nezahrnuje infrastrukturu, daně, podporu, platební poplatky ani zvláštní inference příplatky. Ukazuje citlivost modelu, ne budoucí garantovanou marži. Vyšší kvalita může vyžadovat dražší model, zejména u nejasného kontextu.

Pro první provozní rozpočet rezervovat pracovně **2 500–7 000 Kč/měsíc** na sdílenou infrastrukturu a provozní služby mimo AI, práci a daně. Jde o interní plánovací obálku, nikoliv výsledek cenové nabídky hostingu. Jeden levný VPS může stačit pro experiment, ale neprokazuje obnovitelnost, dostupnost ani ekonomiku podpory. V P1/P2 doplnit konkrétní nabídky EU hostingu a databáze, očekávanou zátěž a restore cíl.

## Hypotézy tarifů

| Pracovní tarif | Hypotetická měsíční cena bez DPH | Návrh kapacity | Zamýšlené použití |
|---|---:|---|---|
| Start | 499 Kč | 1 Page, 5 000 komentářů, 1 uživatel | Jedna menší komunita |
| Tým | 1 490 Kč | 5 Pages, 25 000 komentářů, 3 uživatelé | Aktivní značka / malý moderátorský tým |
| Organizace | 4 990 Kč | 15 Pages, 100 000 komentářů, 10 uživatelů | Více komunit; pilotní hranice, ne enterprise SLA |
| Agentura | Individuálně, později | Oddělené klientské organizace a rozpočty | Agenturní správa |

Základní audit, obnova chybného zásahu tam, kde ji platforma podporuje, a kontrola oprávnění patří do všech tarifů. Nevratné smazání nelze nákupem vyššího tarifu změnit na vratné. Vyšší úroveň může přidat kapacitu, role, exporty, retenci nebo integrace; nemá zpoplatnit základní opravu vlastní chyby služby. Návrhy je potřeba ověřit rozhovory a náklady; nejde o schválený ceník.

Srovnávací tlak: [CommentGuard](https://commentguard.io/pricing/) začíná na 29 USD za 5 000 komentářů s neomezenými stránkami a členy. Náš návrh má omezené počty Pages i lidí; samotná nižší cena v Kč neprokazuje lepší hodnotu. Důvod ke koupi musí doložit pilot.

### Jak počítat spotřebu

Pracovní návrh: každé nové unikátní ID komentáře, které služba úspěšně zpracuje, spotřebuje jednu jednotku bez ohledu na to, zda zůstane viditelné. Opakované doručení a interní retry se zákazníkovi znovu neúčtují. Editace a automatické opakování jsou interní náklad se stropem proti zneužití; uživatelem vyžádaný hromadný historický přepočet má předem zobrazený odhad a zvláštní limit. Přesnou metriku uzavřít před billingem a konzistentně ji zobrazovat v UI.

Trial: pracovní návrh 14 dní / 1 000 komentářů, zpočátku sledování. Při 80 % a 100 % kapacity upozornit. Překročení bez souhlasu nevytvoří nečekaný účet: produkt podle zveřejněných pravidel pozastaví nové AI vyhodnocování a výrazně zobrazí backlog. Příjem dat a délka dočasného bufferu mají vlastní omezení; neslibovat neomezené bezplatné ukládání. Dokončení už schválených akcí a bezpečnostní obnova musí mít jasnou samostatnou politiku.

### Podmínka udržitelnosti

```text
příspěvek zákazníka = cena bez DPH
  − inference − variabilní provoz − platební poplatky − podpora

počet zákazníků k pokrytí fixních nákladů =
  fixní náklady / průměrný kladný příspěvek zákazníka
```

U dražšího inference scénáře by tarif Organizace téměř celý padl na model. Rozhodnout proto maximální náklad na zpracování, směrování složitých případů a limit kontextu. Předplacený plán s neurčitým „neomezeným AI“ nyní nenavrhovat.

## Registr rozhodnutí

| ID | Rozhodnutí / návrh | Stav |
|---|---|---|
| D01 | Nyní pouze dokumentace v `docs/plans`, bez implementace | Zadání uživatele |
| D02 | TypeScript + Bun/Elysia + PostgreSQL/Drizzle + Zod + Vue/Pinia/Router/Vite/Tailwind 4 + Eden | Zadání uživatele |
| D03 | xsnyrch design a centrální nastavení vzhledu | Zadání uživatele |
| D04 | Paleta Signal Orange / Ink / Warm Paper | Výslovně vybráno uživatelem |
| D05 | Původní doporučení začít Facebook Pages; profil a skupiny nevydávat za dostupnou integraci | Produktové zúžení nahrazeno D11; technická omezení trvají |
| D06 | Modulární monolit, API + worker, první fronta v PostgreSQL | Architektonický návrh |
| D07 | Modelové API; oddělení klasifikace od vykonání akcí | Doporučení pro SaaS |
| D08 | Původní návrh sledování, automatizace až po ověření a Pages hide/unhide | Rozšířeno D14 o platformní akce a jejich vratnost |
| D09 | Telegram souhrny a schvalování, původní vlastní bot token volitelně | Produktový návrh |
| D10 | Vue Flow, xterm.js a grafový editor nejsou povinnosti první verze | Doporučení k omezení rozsahu |
| D11 | Telegram, WhatsApp, Instagram, Facebook, Reddit, Discord a další proveditelné platformy | Rozšířené zadání uživatele; nahrazuje produktové omezení Pages-first z D05, ne technická omezení jednotlivých sítí |
| D12 | Mastra jako agentní/workflow jádro | Výslovná volba uživatele; model/provider zatím nevybrán |
| D13 | Vlastní MIT core a proprietární frontend/SaaS, samostatně sestavitelné části | Pracovní směr uživatele, architektonicky připravit; licence projektu ještě nevydaná |
| D14 | Autonomie podle konkrétní akce a capability; nevratné akce výchozí se schválením | Aktualizace návrhu D08 pro komunitní platformy |
| D15 | Po původní preferenci microsandboxu nejprve ověřit E2B s hotovým Mastra adaptérem; microsandbox alternativa | Uživatel zdůraznil hodnotu adaptéru; pořadí je naše doporučení, finální provider a nasazení až po S1 |

## Registr rizik

| Riziko | Dopad | Co jej uzavře / zmírní |
|---|---|---|
| Neexistující API pro požadovaný typ prostoru | Nesplnitelný dílčí slib | P1 a capabilities po platformách; vydávat pouze doložené integrace |
| Meta review nebo změna oprávnění | Zpoždění nebo zastavení veřejného provozu | Zahájit ověření brzy, verze API, monitoring revokace a plán obnovy |
| Falešně skrytá kritika | Ztráta důvěry zákazníka | Český benchmark, pravidla, sledování, lidské schválení a snadná obnova |
| Prompt injection | Nesprávné hodnocení či pokus o vykonání cizí instrukce | Model bez nástrojů/secrets, validace, nezávislá oprávnění a adversariální testy |
| Chybná sandbox politika nebo únik z izolované úlohy | Přístup k hostu/datům či neomezená spotřeba | S1, execution host bez provider secrets, egress policy, limity, patchování a ověřený cleanup; microVM nenahrazuje ochranu před prompt injection |
| Únik mezi zákazníky | Závažný datový incident | Tenantové klíče a autorizace v API i workerech, testy izolace |
| Opakovaný nebo zastaralý zásah | Přepsání rozhodnutí moderátora | Revize, expirace schválení, idempotence, pořadí a kontrola stavu |
| Virální příspěvek a nečekaná cena | Vyčerpaný rozpočet nebo nefunkční služba | Limity po tenantovi, férová fronta, usage a circuit breaker |
| Telegram příjemce nebo únik citací | Neoprávněný přístup k obsahu | Párování, role, krátká platnost callbacku, stručné souhrny výchozí |
| Přehnaná retence a přenosy dat | Nesoulad s účelem a závazky vůči zákazníkům | Odborně ověřená pravidla, DPA, seznam zpracovatelů, výmaz |
| Nedostatečné odlišení | Zákazník zůstane u existujícího nástroje | Rozhovory, trial benchmark, změřený přínos a ochota platit |

## Otevřené otázky před implementací

1. Které dva různé typy zdrojů mají být první pilot (doporučení Telegram/Discord a Facebook Page)? Široký cílový katalog je již zadán.
2. Kdo bude první platící segment a jaký má měsíční objem komentářů? Jsou nezbytné reklamy už v pilotu?
3. Kdo vlastní Meta aplikaci a testovací Page, kdo zajistí review a související podklady?
4. Je důležitější ruční schvalování, nebo okamžité skrývání jasného spamu? Jaký zásah uživatel považuje za nepřijatelnou chybu?
5. Stačí společný Telegram bot, nebo je vlastní bot token podmínkou první verze?
6. Jak dlouho uchovávat plné citace a kdo má právo exportovat jejich obsah?
7. Je přijatelný komerční reuse a konkurenční hosting MIT core? Má být proprietární frontend dostupný jen jako SaaS, nebo i v placené self-hosted distribuci? Směr otevřeného jádra je již zapracovaný, zbývá uzavřít distribuční a licenční podmínky.

Tyto otázky neblokují dokončení aktuální rešerše. Odpovědi ovlivní schválení implementačního rozsahu.

## Názvy k pozdějšímu ověření

| Námět | Zamýšlený význam | Riziko |
|---|---|---|
| Moderátor / Moderator | Okamžitě srozumitelná funkce | Generické, slabá dohledatelnost a značka |
| Modera | Krátké a vyslovitelné | Nutná důkladná kontrola existujících značek |
| Klidno | Klidná diskuse, český charakter | V zahraničí nejasný význam |
| Diskuto | Vazba na diskusi | Může evokovat chatovací platformu |
| Komentio | Vazba na komentáře | Možné kolize s existujícími produkty |
| Strážce diskuse | Jasný přínos v češtině | Delší název, omezená internacionalizace |

Žádná doména, ochranná známka ani dostupnost názvu nebyla ověřena. Nic nebylo registrováno. Před výběrem provést samostatnou kontrolu domén, značek a zaměnitelnosti v cílových zemích. Prozatím používat pracovní název Moderátor.

## Ideje mimo MVP

- „Co by se změnilo“ při úpravě pravidla: porovnání nad historií bez zásahu do platformy.
- Výuková sada vlastních příkladů zákazníka, která se stává verzovanou součástí pravidel.
- Druhé posouzení sporného komentáře a kontrola neshody modelů, s viditelným nákladem.
- Časově omezený přísnější režim při náhlém nárůstu spamu; vždy s auditovaným rozsahem a expirací.
- Přehled práce ušetřené moderátorům založený na měření, nikoliv univerzálním marketingovém procentu.
- Agenturní organizace, přístup klienta pouze ke svým stránkám a oddělené reporty.
- API/webhook export do zákaznického helpdesku a později MCP klient pro oprávněné správce.
- Vlastní webové komentáře, kde má provozovatel kontrolu nad celou integrací; samostatný trh odlišný od Facebooku.
- BYOK nebo dedikované inference prostředí, pokud přínos převýší složitější podporu a compliance.
- Veřejně čitelná pravidla diskuse a vysvětlení zásahu; způsob komunikace autorovi ověřit podle možností platformy.

Automatické tvrzení, že autor je troll, politické profilování a sdílené blacklisty lidí napříč zákazníky nejsou plánovanou funkcí. Měřítkem je doložené porušení pravidel v konkrétním prostoru, s možností opravy.
