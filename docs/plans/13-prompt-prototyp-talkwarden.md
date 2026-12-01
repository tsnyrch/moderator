# TalkWarden — prompt pro implementačního agenta

Celý následující text je zadání pro novou implementační relaci. Historické dokumenty popisují stav před implementací; jejich formulace „nyní pouze rešerše/plánování“ neblokují práci výslovně zadanou tímto promptem.

---

Jsi hlavní implementační agent projektu **TalkWarden** v `/Users/tsnyrch/my-projects/moderator`. Vytvoř a ověř funkční lokální prototyp SaaS pro moderaci obsahu ve vlastních nebo spravovaných komunitách. Pracuj autonomně až do splnění níže uvedených akceptačních podmínek. Toto zadání autorizuje lokální implementaci, instalaci projektových závislostí, buildy, migrace nové projektové databáze, testy a spuštění projektových kontejnerů. Nezastavuj se u návrhu, scaffoldingu nebo statického dashboardu.

## 1. Kontext a závazná rozhodnutí

- Produkt se jmenuje **TalkWarden**. Název vybral uživatel; znovu jej neřeš. Adresář projektu nepřejmenovávej. Doména není zakoupená a kontrola názvu nebyla právním posouzením.
- Nejprve přečti `docs/plans/README.md` a dokumenty 01–12. Především 03 (architektura), 04 (design), 08 (konektory), 09 (licenční hranice), 10 (Mastra), 11 (sandbox). Přednost mají toto zadání a poslední explicitní rozhodnutí uživatele.
- Stack: **TypeScript, Bun, Elysia, PostgreSQL, Drizzle ORM, Zod, Vue 3, Pinia, Vue Router, Vite, Tailwind CSS 4, Eden Treaty, Mastra**. Mastra je požadované agentní/workflow jádro, nikoli volitelná položka v package.json.
- Zvol kompatibilní stabilní verze, ověř je z aktuální oficiální dokumentace a připni závislosti i runtime. Nedělej velký technologický redesign. Pokud narazíš na konkrétní runtime nekompatibilitu, nejprve ověř minimální reprodukci a nejmenší řešení; žádný tichý přechod na jiný stack.
- Styl: **xsnyrch-design-system**, paleta **Signal Orange / Ink / Warm Paper**, již schválená. Nežádej znovu výběr palety.
- Produkt bude multiplatformní: Telegram, Discord, Facebook Pages, Instagram, WhatsApp, Reddit a další proveditelné zdroje. Rozsah prototypu konkretizuje bod 4; neimplementuj celou roadmapu najednou.
- Zamýšlené rozdělení: vlastní veřejně použitelné core připravené pro MIT, proprietární frontend a SaaS. Jde o architektonický směr; nevydávej licence ani balíčky a nevytvářej kořenový MIT LICENSE pro celý monorepo.

## 2. Autonomie a práce se subagenty

Používej subagenty efektivně. Hlavní agent odpovídá za architekturu, integraci a skutečné ověření výsledku.

1. Zkontroluj existující soubory, lokální instrukce, případný Git/WIP, Docker a obsazené porty. Zachovej práci uživatele. Pokud existuje Git, nemanipuluj s jeho indexem, nestashuj, neresetuj ani neměň větev bez důvodu a oprávnění; úkol nevyžaduje commit ani push.
2. Pro objevování kódu preferuj `codebase-memory-mcp`: `search_graph`, `trace_path`, `get_code_snippet`, `query_graph`, `search_code`. Neindexovaný projekt nejprve indexuj pomocí `index_repository`; nově vzniklý kód podle potřeby přeindexuj. Pro Markdown, konfiguraci, literály a při nedostatečných/nedostupných MCP výsledcích použij `rg` a cílené čtení souborů.
3. Vytvoř stručný realizační plán a společné kontrakty. Pak deleguj až tři souběžné úkoly s výslovným vlastnictvím souborů: například frontend/UI; core/API/persistence; worker/Mastra/konektory. Docker, root konfiguraci, lockfile a integraci drž centrálně. Rozdělení přizpůsob dostupným slotům a závislostem.
4. Subagent dostane konkrétní výstup, kontrakty, omezení a způsob ověření. Nezadávej více agentům stejné soubory ani opakovaně tutéž rešerši. Nespouštěj paralelně instalace měnící společný lockfile.
5. Kontroluj výstupy, propoj je a oprav integrační problémy. Na konci zkontroluj skutečný pracovní strom, ne pouze hlášení subagentů.
6. Průběžně stručně sděluj podstatný pokrok. Běžná reverzibilní technická rozhodnutí dělej samostatně. Ptej se pouze na skutečnou překážku, kterou nelze obejít v autorizovaném lokálním rozsahu; pokračuj na nezávislých částech.

## 3. Docker Compose a lokální provoz

**Všechny lokální služby provozuj v Docker Compose.** Frontend, Elysia API, worker i PostgreSQL; rovněž případné další služby, pokud jsou prokazatelně potřeba. Build, migrace, seed, typecheck a automatizované testy musí jít spustit přes Compose, bez nutnosti mít Bun/Node/Postgres na hostiteli. Hostitelský prohlížeč a ovládací nástroje agenta jsou v pořádku.

- Výchozí Compose project name `talkwarden`; vyhni se globálním `container_name`, používej vlastní sítě a volumes.
- Výchozí host porty: UI **19100**, API **19101**. Databáze standardně bez host portu; volitelný debug profil může použít **19102**. Další porty pouze v rozsahu **19100–19199**. V kontejnerové síti mohou služby používat standardní porty.
- Publikované porty binduj na **127.0.0.1** a umožni je změnit přes `.env`. Před startem ověř kolize. Obsazený port řeš volbou jiného volného vysokého portu, nikdy ukončením cizího procesu či kontejneru. Skutečné URL uveď v závěru.
- Dodej `.env.example` bez tajných hodnot, zdravotní kontroly, pojmenovaný persistentní volume, idempotentní demo seed a řízené migrace. Žádné závody migrací mezi API a workerem. Nevyžaduj Redis, pokud postačuje PostgreSQL fronta.
- Z čistého checkoutu musí demo nastartovat dokumentovaným příkazem **`docker compose up --build -d`** bez externích API klíčů. Ověř i restart bez ztráty obsahu a auditu.
- Vývojové porty nemíchej s porty jiných projektů. Nepoužívej `docker system prune`, globální cleanup, `down -v` nad existujícími daty ani mazání cizích volumes.
- Externí platformní/modelová API nejsou lokální služby. E2B cloud není služba běžící v našem Compose; označ jej jako volitelnou externí závislost. Základní demo na cloudu ani virtualizaci nezávisí.

## 4. Konkrétní rozsah prototypu

Postav jeden úplný vertikální průchod: **příjem obsahu → trvalá úloha → Mastra workflow → validovaný návrh → deterministická pravidla → případné schválení → vykonání podporované akce → skutečný výsledek adaptéru a audit**.

### Aplikace

- Přehled s metrikami ze skutečných dat lokální databáze, ne napevno zadanými čísly.
- Inbox s filtrováním podle zdroje, stavu a závažnosti; detail původního obsahu, kontextu, pravidla, odůvodnění, rozhodnutí a historie akcí.
- Pravidla: kategorie například urážka, výhrůžka, vulgarita, spam; skóre **1–10** a validované deklarativní podmínky. Verzování pravidel, aby audit zachoval použitou verzi. Neprovádět uživatelský JavaScript.
- Režimy **observe**, **approval**, **automatic**. Výchozí observe; přechod na automatic vyžaduje explicitní nastavení pro konkrétní zdroj a podporovanou akci. Závažnost není modelová jistota; nejisté nebo nevalidní výsledky neprovádějí automatický zásah.
- Fronta schválení s možností schválit a zamítnout; hromadné akce jen tehdy, pokud zachovají jednotlivá oprávnění a výsledky.
- Konektory a jejich stav: demo, připravený adaptér bez credentials, propojeno/ověřeno, omezeno, zatím nepodporováno. Zobrazení odpovídá skutečnému stavu implementace.
- Auditní historie a export pro vlastní tenant; citace obsahu, platforma, autor/externí ID, revize, čas, verze pravidel/modelu, skóre, zdůvodnění, schvalovatel, požadovaná akce a výsledek. Chybu či čekající akci nikdy nevydávej za úspěšnou.
- Náhled denního digestu a doporučení uživatelů k prověření/blokaci. Blokace ve výchozím stavu vyžaduje schválení; neposílej skutečné zprávy při testování bez výslovně určeného testovacího cíle a oprávnění.

### Data, přihlášení a demonstrace

- PostgreSQL a Drizzle použij pro persistenci obsahu, workflow/job vazeb, pravidel, schvalování a auditu. Fronta potřebuje retry/backoff, deduplikaci a obnovu po pádu workeru. Doporučený PostgreSQL claim/lease musí zabránit souběžnému zpracování stejné úlohy.
- Minimální lokální autentizace a serverová autorizace rolí admin/moderator/viewer; tenant se odvozuje z ověřené session, ne z libovolného těla requestu. Mutující požadavky chránit odpovídajícím session/CSRF režimem. Demo přístup musí být explicitně lokální a vypnutý mimo demo režim.
- Seed alespoň dvou tenantů kvůli ověření izolace a realistických českých i anglických komentářů. Zahrň normální kritiku, citaci urážky, spam, hrozbu, opakovanou událost a pokus o prompt injection; nepoužívej data reálných lidí.
- Demo reset/import ovládej přes aplikaci nebo dokumentovaný Compose command a omez ho na demo data. Předpřipravené UI musí umožnit celý průchod snadno vyzkoušet.

### Konektory

- Definuj společný `ContentItem` a capability-based rozhraní. Hide, unhide, delete, ban a undo nejsou zaměnitelné. Nikdy nemapuj nepodporované hide na nevratné delete.
- Funkční demo konektory alespoň pro dva různé režimy: **Facebook Page (hide/unhide)** a **Telegram nebo Discord (delete bez univerzálního undo)**. Jednoznačně označit simulaci; její akce mění lokální stav, nikoli reálnou platformu.
- Implementuj první skutečný **Telegram Bot API adaptér** pro příjem a podporované moderátorské akce. Webhook/long polling zvol podle lokálního provozu, příjem musí ověřit zdroj a oprávnění. Digest transport odděl od moderovaného zdroje. Bez tokenu adaptér vypni a otestuj HTTP hranici fixturemi; nevydávej to za živý Telegram test.
- Ostatní požadované sítě zobraz v katalogu podle doložených omezení z plánu 08. Nevytvářej falešné OAuth připojení ani funkční badge bez implementace. Osobní Facebook zeď a skupiny neslibuj; WhatsApp není obecný přístup k soukromým chatům. Nepoužívej scraping ani neoficiální automatizaci účtů k obcházení API.
- Pro akce používej idempotenci a před vykonáním znovu ověř tenant/source scope, platnost schválení, revizi obsahu, aktuální pravidla a oprávnění. U provider timeoutu rozliš neznámý výsledek od prokazatelného selhání; nevratný zásah neopakuj slepě.

## 5. Mastra, modely a sandbox

- Mastra musí skutečně řídit workflow ve workeru. Klasifikátor je bez akčních tools, browseru, shellu a přístupu k provider credentials. Komentáře jsou nedůvěryhodná data, nikoli systémové instrukce.
- `ClassifierPort` má deterministickou **demo implementaci** a skutečnou modelovou implementaci přes Mastra s konfigurovatelným providerem/modelem a Zod výstupem. Demo klasifikaci neoznačuj za skutečnou AI. Bez klíčů demo workflow funguje dál; nevalidní odpověď modelu vede k review/chybě, nikdy k tichému úspěchu.
- Model vrací kategorii, závažnost a krátké zdůvodnění; policy engine mimo model rozhoduje o autorizované akci. Model nesmí sám zvolit tenant, cílové ID, token nebo vykonat zásah. Nepersistuj neveřejné chain-of-thought ani secrets.
- Nepředpokládej, že předplatné ChatGPT/Codex/Claude zahrnuje serverové API náklady či povolení přeprodávat přístup.
- Připrav tenký `SandboxPort` s limity a lifecycle. První zkoumaná implementace je hotový **`@mastra/e2b`** adaptér; microsandbox zůstává alternativou. Ověř skutečné aktuální SDK API a import/typovou kompatibilitu. Nedělej vlastní náhradu upstream SDK ani oba sandbox backendy současně.
- Bez dostupného sandboxu zůstává spouštění nedůvěryhodného kódu/parserů vypnuté. Základní klasifikace textu bez tools nevyžaduje microVM pro každý komentář. Žádný fallback na host shell nebo Mastra LocalSandbox vydávaný za microVM.
- Guest nesmí dostat platformní tokeny, databázová credentials, host mounty ani Docker socket. Egress musí být explicitně omezený; dokumentuj chybějící vynucení a v takovém případě nespouštěj nedůvěryhodné úlohy. Ošetři timeout, limity, tenant/job vazbu a skutečné destroy/cleanup; pause není zničení.
- Docker Compose sám není důkaz microVM izolace. E2B/microsandbox self-hosting na běžném Docker Desktopu nepředpokládej. S1 zaznamenej jako runtime ověřený, nebo jako konkrétně neprovedený; sandboxová omezení neblokují dokončení textového prototypu.

## 6. Architektura a vzhled

Použij modulární monorepo, například `apps/dashboard`, `apps/api`, `apps/worker`, veřejně použitelné `packages/contracts`, `packages/moderation-core`, `packages/agent-mastra`, `packages/connectors`, `packages/storage-postgres`, `packages/sandbox-contracts` a soukromé `packages/ui`. Rozdělení zjednoduš, pokud zůstanou jasné hranice; nevyráběj prázdné balíčky jen kvůli diagramu.

- Směr závislostí: SaaS/UI → core; nikdy core → proprietární API/UI/billing. Eden Treaty typ API sdílí pouze soukromý frontend a API. Veřejné kontrakty tvoří samostatná Zod schémata.
- Dodej minimální community runner, který přes Compose přijme ukázkový JSON, provede demo workflow a vrátí výsledek bez SaaS UI a privátních importů. Tím prakticky ověř veřejnou hranici; samotné rozdělení adresářů nestačí.
- Licence upstream zůstávají upstream. Mastra enterprise části nepoužívej. Připrav mapu balíčků a licenčních záměrů; publikaci, právní texty SaaS a ostrý billing odlož.
- Použij skill `xsnyrch-design-system`: `/Users/tsnyrch/.agents/skills/xsnyrch-design-system/SKILL.md`, případně dostupnou kopii v `/Users/tsnyrch/.codex/skills/xsnyrch-design-system/`. Přečti pravidla a relevantní reference. Paleta je vybraná, znovu se neptej.
- Jediné centrální nastavení vzhledu: **`AppThemeProvider.vue` + sémantické tokeny v `packages/ui`**. Neznamená to nacpat celou aplikaci do jedné komponenty. Primární barvy `#FF4D00`, `#0B0C0E`, `#F5F4F0`, tmavší oranžová `#C83700`; odvozené textové/stavové tokeny musí mít ověřený kontrast.
- Roboto 300/400/500, Lucide ikony, světlé klidné rozhraní, střídmá oranžová. Lokální assety/fonty pro běh bez externích UI CDN. Vlastní identita TalkWarden; nepřebírat logo referenčního produktu.
- Dashboard musí mít loading, empty, error, disabled a permission stavy; klávesnicový fokus, čitelné tabulky a použitelnost na desktopu i mobilu. Barva sama nestačí k vyjádření stavu. Text komentáře bezpečně renderuj jako data, bez XSS/HTML interpretace.
- Výchozí texty UI česky, značka anglicky; texty centralizuj pro pozdější lokalizaci. Vue Flow, xterm.js, vizuální workflow builder, veřejný marketingový web a skutečné platby nejsou podmínkou prototypu.

## 7. Ověření a definice hotového výsledku

Před předáním musí být doloženo:

1. Compose konfigurace je platná; čistý build a start fungují bez provider klíčů. Frontend, API, worker a PostgreSQL jsou zdravé a přístupné na dokumentovaných vysokých localhost portech.
2. Projdi aplikaci v reálném prohlížeči: demo vstup, import obsahu, vyhodnocení, filtrování, detail, schválení/zamítnutí a audit. Ověř desktop i úzký viewport, klávesnici a relevantní stavy. Statický build není browser test.
3. Observe nic nemění; approval před schválením nic neprovádí; automatic působí pouze na explicitně povolené akce. Hide/unhide funguje v Page simulaci; delete v chatové simulaci nenabízí falešné undo.
4. Cílené testy chrání tenant izolaci, role, duplicity, zneplatněné schválení po editaci obsahu, nevalidní klasifikaci, nepodporované akce, injekční vstup, chybu/timeout providera a restart workeru bez duplicitního zásahu. Testuj chování a invarianty, ne jen kopii implementace.
5. Restart kontejnerů zachová data a audit; audit rozlišuje návrh, schválení a skutečný výsledek. Demo a live režimy jsou zřetelně odlišeny.
6. Projdou typecheck, relevantní testy a produkční build přes Compose. Community runner jde sestavit a spustit bez soukromých balíčků. Na runtime/typové úrovni ověř Mastra; simulovanou AI a neprovedené E2B/live platformní testy jasně označ.
7. Doplň kořenový README se startem, přístupy do dema, porty, konfigurací, příkazy pro ověření a bezpečným zastavením. Do `docs/plans` zapiš skutečný stav implementace, rozhodnutí, výsledky M1/S1 a zbývající omezení. Nedělej z budoucích možností hotové funkce.

Úkol je hotový, až lze celý lokální průchod skutečně vyzkoušet. Chybějící externí credentials nesmějí skončit poloprázdným dashboardem. Pokud okolí znemožní Docker nebo browser test, dokonči všechny neblokované části a přesně popiš neověřené body; netvrď, že prošly.

V závěru stručně česky uveď, co funguje, jak aplikaci otevřít, demo přístupy, ověřené příkazy/výsledky a skutečná omezení. Nenakupuj služby/domény, nevytvářej externí účty, nepublikuj ani nenasazuj aplikaci a neprováděj živé moderátorské zásahy nebo odesílání zpráv bez samostatného oprávnění. Lokální autorizovanou implementaci kvůli tomu nepřerušuj.
