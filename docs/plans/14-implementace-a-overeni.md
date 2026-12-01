# TalkWarden — implementace a ověření

Stav lokálního prototypu: **11. 11. 2026**. Původní dokumenty 01–13 zůstávají historickým zadáním. Poslední rozhodnutí uživatele zúžilo živý pilot na Telegram a osobní Codex/ChatGPT předplatné; později výslovně přidalo požadavek na čistotu kódu, komentáře a automatické formátování.

## Co je implementováno

Vue dashboard, Elysia API, samostatný worker, PostgreSQL a izolovaný Codex bridge běží v Compose projektu `talkwarden`. Veřejné porty jsou pouze `127.0.0.1:19100` a `127.0.0.1:19101`; v `.env` lze zvolit jiné dva porty 19100–19199. Databáze nemá host port. Žádné cizí kontejnery/projekty ani hostitelské credentials se neupravovaly. Pracovní adresář při startu neobsahoval Git repozitář.

Úplný tok: příjem textu → atomické uložení obsahu a úlohy → claim/lease workeru → skutečný Mastra workflow → runtime validace → deterministické pravidlo → případné schválení → opětovná kontrola oprávnění/revize → adaptér → skutečný výsledek a audit. Observe, approval a explicitně povolené automatic jsou odlišné režimy. Neplatná klasifikace, nejistota, změna obsahu/pravidla nebo zrušená práva nepovolují zásah.

Seed obsahuje 64 českých/anglických syntetických komentářů rozdělených mezi dva tenanty. Opakování seedu nevytváří kopie. Browser testy přidaly označené syntetické zprávy a vypnuté testovací pravidlo; nezasahují do živých zdrojů. UI nabízí přehled ze skutečných dat, inbox, filtry/detail, schvalování, pravidla s verzemi, nastavení režimu, audit/export, náhled digestu a doporučení k prověření.

Demo Facebook Page provádí pouze lokální hide/unhide. Demo Telegram provádí pouze lokální delete bez undo. Živý Telegram adaptér ověřuje bot/group/admin práva a absenci konkurenčního webhooku; long polling ukládá jen schválený chat a posouvá checkpoint až po durable uložení. Živá podporovaná moderátorská akce je delete. Ban, média, odesílání digestů a další živé platformy nejsou implementovány.

Codex bridge používá oficiální app-server 0.167.1, device-code login a vlastní named volume. UI/API vrací pouze bezpečný stav, URL a dočasný kód; neposílá modelu token Telegramu ani přístup k databázi. Shell/browser/apps/subagents jsou vypnuté, neočekávané tool požadavky odmítnuté. Každý komentář má nový ephemeral thread, omezený vstup, JSON schéma a druhou nezávislou validaci ve workeru. Přihlášení je omezeno na administrátora hlavního lokálního tenantu. Přístup přes předplatné není vydáván za komerční sdílenou SaaS integraci.

## Reprodukované ověření

| Kontrola                       | Skutečný výsledek                                                                                                                                                                                                                                                                                                                  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compose config/build/start     | Úspěšný build a provoz bez externích credentials. API, dashboard, worker, PostgreSQL i Codex bridge healthy.                                                                                                                                                                                                                       |
| Formatter/lint/typecheck/build | Prettier, ESLint, TypeScript, vue-tsc a produkční Vite build prošly přes Compose.                                                                                                                                                                                                                                                  |
| Unit + HTTP fixture + DB testy | `INTEGRATION_TESTS=1 bun test`: **43 pass, 0 fail, 128 assertions**, 9 souborů. Bez flagu 29 unit/fixture testů; DB suite je explicitně přeskočená.                                                                                                                                                                                |
| Běžící API/worker              | `tests/runtime.ts`: **7 úspěšných scénářů**, skutečná fronta a samostatný worker; žádný import processoru. Observe, approval/reject, automatic delete/hide, undo simulace, deduplikace, chybějící opt-in, injection → review. Vlastní fixture tenant se uklízí.                                                                    |
| Chromium browser               | Login, data, import, workflow, approve/hide/unhide, reject, Telegram delete/no undo, filtry/empty, audit/export, digest, onboarding, chybový stav a verzování pravidel. Desktop 1440 px a mobil 390 px, viditelný fokus a kontrola přetékání. Podrobnosti v `artifacts/browser/report.json`, screenshoty a trace ve stejné složce. |
| Restart persistence            | Restart `postgres api worker` zachoval přesně **76 content, 16 actions, 136 audit, 84 jobs, 12 succeeded actions**. Před/po JSON v `artifacts/persistence-*.json`. Počet se může pozdějšími browser testy zvýšit; důkaz porovnává konkrétní dvě měření.                                                                            |
| Community boundary             | Samostatný Compose build a spuštění vrací validní `pending delete` pro demo spam. Image kopíruje pouze veřejné contracts/core/Mastra wrapper a runner, ne API/UI.                                                                                                                                                                  |
| Codex autentizační protokol    | Skutečný start device loginu vrátil HTTP 200, oficiální verification URL a kód; zrušení vrátilo disconnected a následný readback disconnected. Nebyl připojen účet ani provedena inference.                                                                                                                                        |

Testy chrání tenant/role/CSRF, immutable rule verze, zastaralé schválení po editaci, neplatný modelový výstup, prompt injection, nepodporované akce, deduplikaci, skutečný výsledek adaptéru, timeout/crash → unknown a obnovu bez opakování nevratného zásahu. Telegram fixture testuje HTTP hranici včetně oprávnění, timeoutů, 5xx, malformed payload a konkurujícího webhooku. Není to živý Telegram důkaz.

Hostitelský in-app browser byl nedostupný (`browser access host unavailable`); browser důkazy pocházejí ze skutečného Chromium v Compose, nikoli z pouhého HTML buildu. Automatizovaný průchod není kompletní audit WCAG ani test se čtečkou obrazovky. Vypočtené kontrasty použitých textových dvojic jsou nad 4,5 : 1; celková AA certifikace se netvrdí.

## M1 — Mastra a persistence

Mastra 1.82.0 běží reálně v Bun 1.4.4 workflow, včetně runtime validace a chybové větve. PostgreSQL doménová fronta je zdrojem recovery a ukládá run ID, výsledek, použitou verzi modelu/promptu/pravidla. Mastra snapshot store není zapojen; neexistuje tvrzení o atomické transakci přes dvě úložiště ani neověřeném suspend/resume.

Integrace odhalila konflikt Drizzle/postgres.js JSON serializerů při sdílení jednoho klienta. Minimální reprodukce jej potvrdila a oprava používá oddělený ORM a raw-SQL pool; oba zůstávají ve stejné doménové databázi. TS 7.0.2 nebyl podporovaný typescript-eslint/vue-tsc; po konkrétní chybě byl připnut kompatibilní TypeScript 6.0.3. TLS start device loginu vyžadoval CA bundle v minimálním Node image, který byl doplněn bez vypnutí ověřování certifikátů.

## S1 — explicitně neprovedený runtime

`@mastra/e2b` 0.16.1 se importuje a typově kontroluje včetně `destroy`. Ověřena existence upstream API pro síť/lifecycle; `stop()` není zaměňován za zničení. Žádná microVM nebyla vytvořena. Egress, přístup k privátním sítím, resource limits, cleanup a izolace nejsou runtime ověřené. `createSandbox()` vždy skončí `SANDBOX_DISABLED`, bez host-shell fallbacku. Docker Compose není tvrzením microVM izolace. Textová moderace tento sandbox nepotřebuje.

## Kvalita a hranice předání

[Code guidelines](../engineering/code-guidelines.md), kořenový AGENTS.md, EditorConfig, Prettier a ESLint platí pro všechny části. API je rozdělené podle odpovědností, worker má popsané transakční/lease invarianty, UI má pojmenované DTO a jeden theme provider. Jediná úzce zdůvodněná SQL projekční hranice používá lokální lint výjimku, nikoli globální vypnutí kontroly. Public/private závislosti a licenční záměr jsou v [mapě balíčků](../engineering/package-boundaries.md); žádná licence ani publikace neproběhla.

Před skutečným testem zbývá uživatelské přihlášení k předplatnému a přidání tokenu/vlastní Telegram skupiny přes UI. Poté je nutné ověřit kvalitu české inference, dostupný model/limity, příjem skutečných zpráv a oprávněný živý delete. Nebyly odeslány živé zprávy ani provedeny zásahy do reálné komunity. Případná automatizace je vědomé nastavení konkrétního zdroje.

Produkční SaaS vyžaduje další práci: bezpečný onboarding místo známých demo účtů, robustní provozní kvóty/circuit breaker, retenci a výmaz tenantových dat, recovery/reconciliation UI pro neznámé výsledky, řízené upgrady migrací a produkční provozní audit. Tyto položky nejsou vydávány za dokončené funkce pilota.
