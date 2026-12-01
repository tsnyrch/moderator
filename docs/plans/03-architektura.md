# Návrh architektury

Datum: 11. 11. 2026. Všechny názvy modulů, tabulek a cest v tomto dokumentu jsou návrh budoucí struktury. Zatím byly vytvořeny pouze plánovací dokumenty.

## Stack

| Oblast | Volba | Úloha |
|---|---|---|
| Jazyk | TypeScript | API, frontend, worker a sdílené typy |
| Runtime | Bun | Běh API, workeru, skriptů a správa workspace |
| API | Elysia | HTTP API, autentizace, webhookové vstupy |
| Agentní vrstva | Mastra | Klasifikátor, workflow, strukturované výstupy a evaluace; konkrétní integrace viz [10](10-mastra-agentni-jadro.md) |
| Izolované úlohy | Nejprve ověřit E2B s Mastra adaptérem; microsandbox alternativa | Spouštění kódu/parserů přes SandboxPort; podmínky a volitelná izolace celé klasifikační úlohy viz [11](11-sandbox-microsandbox-e2b.md) |
| Databáze | PostgreSQL + Drizzle ORM | Doménová data, migrace, fronta prvního MVP |
| Validace | Zod | Runtime kontrakty vstupů, výstupů a modelového rozhodnutí |
| Frontend | Vue 3 + Pinia + Vue Router | Dashboard a stav UI |
| Build | Vite | Vývoj a sestavení frontendu |
| Styl | Tailwind CSS 4 | Napojení na sémantické design tokeny |
| FE ↔ API | Eden Treaty | Typovaný klient odvozený z typu Elysia aplikace |

[Elysia dokumentace](https://elysiajs.com/essential/validation) a [Eden Treaty](https://elysiajs.com/eden/treaty/overview) jsou výchozí reference. Při bootstrapu ověřit společně konkrétní verze Bun/Elysia/Zod/Eden a práci s chybami, transformacemi a response schématy. Nepředpokládat, že typová inference nahradí validaci na hranici systému. Jedno sdílené schéma nemá vznikat ve dvou nezávislých kopiích.

Vue Flow odložit pro případný vizuální editor pravidel. xterm.js není pro moderátorský produkt zatím potřeba; přítomnost v původním technologickém příkladu není funkční požadavek. Veřejný web může později být samostatná Vue 3 aplikace sdílející design balíček, ne další odlišný UI systém.

## Jednoduché nasazení, oddělená odpovědnost

Modulární monolit s oddělením veřejných a proprietárních balíčků, API a worker. Zpočátku stejný release a server, nikoliv mikroslužby. Mastra běží jako knihovna ve workeru, Elysia zůstává veřejné API. První fronta může běžet v PostgreSQL; samostatný Redis/BullMQ nepřidávat bez potřeby a ověření kompatibility s Bun. Dlouhodobá Gateway spojení například pro Discord mají vlastní lifecycle; webhook-only návrh nestačí. Licenční a importní hranice podle [09](09-open-core-a-licence.md), konektory podle [08](08-platformy-a-konektory.md).

```mermaid
flowchart LR
  UI[Vue dashboard] --> API[Elysia API]
  FB[Platformní API] --> WH[Webhook / Gateway / polling]
  WH --> DB[(PostgreSQL)]
  API --> DB
  S[Plánovač] --> Q[Trvalá fronta úloh]
  DB --> Q
  Q --> ING[Načtení a normalizace]
  ING --> CL[Mastra klasifikátor bez akčních nástrojů]
  CL --> G[Validace a pravidla akcí]
  G --> R[Fronta ke schválení]
  G --> EX[Vykonavatel povolených akcí]
  R --> API
  API --> EX
  EX --> FB
  EX --> DB
  DB --> N[Souhrny a upozornění]
  N --> TG[Telegram]
```

Schéma ukazuje logické části, nikoliv požadavek na samostatný kontejner pro každý box. Klasifikace musí mít oddělené oprávnění od vykonávání akcí i při společném repozitáři. Pouhé oddělení funkcí v jednom procesu se stejnými secrets není bezpečnostní izolace.

Pro úlohy vyžadující spuštění nedůvěryhodného kódu přibude sandbox runner s microVM vybraného backendu; první kandidát je E2B přes hotový Mastra adaptér. Jeho execution host nemá platformní tokeny ani hlavní databázové credentials; Elysia a vykonavatel zůstávají mimo guest. První textová klasifikace bez tools nemusí vytvářet microVM na každou položku. Sandboxové funkce se aktivují až po S1; nikdy nesmí při výpadku přejít na hostitelský shell. Samostatná bezpečnostní a provozní hranice je v [11](11-sandbox-microsandbox-e2b.md).

## Budoucí struktura

```text
apps/
  api/             HTTP, session, OAuth, webhooky
  worker/          synchronizace, klasifikace, akce, digesty
  dashboard/       Vue aplikace
  website/         volitelný pozdější veřejný web, proprietární
  community-runner/ samostatný headless běh MIT core
packages/
  contracts/       MIT Zod schémata, ContentItem, capabilities a DTO
  moderation-core/ MIT pravidla, akce, audit a bezpečnostní kontrakty
  agent-mastra/    MIT vlastní wrapper; upstream licence zůstávají
  sandbox-contracts/ MIT kontrakt izolovaných úloh, bez provider závislosti
  sandbox-e2b/      MIT tenká integrační vrstva nad hotovým Mastra adaptérem
  sandbox-microsandbox/ volitelná pozdější alternativa; upstream licence zvlášť
  connectors/     MIT platformní adaptéry podle ověřených podmínek
  storage-postgres/ MIT doménová persistence a migrace
  saas-db/         proprietární billing a SaaS schémata
  saas-services/   proprietární hostovaná orchestrace a provisioning
  ui/              proprietární UI komponenty a centrální téma
docs/plans/        tato dokumentace
```

Typ proprietárního Elysia API může proprietární frontend používat přes type-only import pro Eden. Veřejné MIT balíčky jej neimportují; zveřejňují své vlastní kontrakty. Serverové moduly, proměnné prostředí a integrační secrets se nesmí přibalit do klientského bundlu. Knihovnu pro autentizaci vybrat samostatně podle podpory Bun/Elysia, session a obnovy účtu; nevymýšlet vlastní kryptografii. Registrace do SaaS a propojení zdroje přes OAuth/bota jsou dvě oddělené věci. Mastra enterprise auth není předpokládaná závislost.

## Tok jedné události

1. Ověřit webhook/polling vstup; po trvalém přijetí vrátit rychlou odpověď. Normalizovat do interního typu s tenantem a zdrojem určeným serverem.
2. Uložit deduplikovaný komentář a revizi. Obsah je nedůvěryhodný, včetně jména autora, kontextu příspěvku a odpovědí.
3. Zkontrolovat výjimky, deterministická pravidla a dostupný rozpočet. Model dostane pouze nezbytný textový kontext bez secrets a zbytečné identity.
4. Získat strukturovanou klasifikaci. Zod ověří enumy, rozsah 1–10, délky, vazbu na vstupní objekt a povolené kategorie.
5. Serverový policy engine vyhodnotí aktuální režim, platnou verzi pravidel, bezpečnostní limity a potřebu lidského souhlasu.
6. V jedné transakci uložit návrh akce a outbox/job pro vykonání. Před vykonáním znovu ověřit tenant, zdroj, oprávnění, pause stav a revizi komentáře.
7. Vykonat povolenou operaci a zaznamenat odpověď bez citlivých údajů. Po timeoutu neznamená chybějící odpověď neprovedenou akci; nejprve zkusit zjistit stav.
8. Uložit potvrzený/neznámý/neúspěšný výsledek a následně notifikovat. Obsah zprávy o zásahu musí odpovídat skutečnému stavu.

Chybný JSON, timeout modelu, vyčerpaný rozpočet nebo nejasná klasifikace vedou k lidské frontě / pozastavení, nikoliv k automatickému skrytí všeho. Přerušení služby a nevyhodnocené komentáře musí být viditelné.

## Návrh datového modelu

| Entita | Podstatná data |
|---|---|
| `organizations`, `users`, `memberships` | Tenant, členství, role, locale a timezone |
| `connections` | Provider, tenant, šifrované tokeny/reference, scopes, stav a expirace |
| `sources` | Typ assetu, externí ID, capabilities, režim a stav synchronizace |
| `content_items`, `content_revisions` | Typ comment/message/post, zdroj, ID, rodič/vlákno, text, časy, permalink, nullable autor a hash revize |
| `rule_sets`, `rule_versions` | Neměnné verze pravidel, autor změny a čas aktivace |
| `evaluations` | Revize komentáře a pravidel, model/prompt verze, výsledek, odůvodnění, spotřeba |
| `action_requests`, `action_attempts` | Požadovaná akce, deduplikace, potvrzení, pokusy a výsledek provideru |
| `approvals` | Schvalující, tenant, akce, revize, expirace a výsledek |
| `author_incidents` | Doložená porušení v rámci zdroje; žádná sdílená reputace přes zákazníky |
| `audit_events` | Změny, přístupy a výsledky, actor, correlation ID, čas |
| `sync_checkpoints`, `jobs`, `outbox` | Trvalý průběh synchronizace, retry, lease a doručení |
| `notification_channels`, `notification_deliveries` | Vazba Telegram účtu/chatu na tenant, preference a stav |
| `usage_events`, `subscriptions` | Měření spotřeby, limity, tarif a stav předplatného |

Příklady „komentáře“ níže platí obecně pro `ContentItem`; idempotence se váže na `content_revision`. Oprávnění a capabilities obsahují také vratnost akce a časové omezení. Nativní pole provideru jsou rozšíření, nikoliv globální sloupce pro všechny sítě. Mastra run/snapshot persistence má vlastní schéma a lifecycle oddělené od Drizzle domény, viz [10](10-mastra-agentni-jadro.md).

Všechny tenantové entity mají `organization_id`. Klíče a vazby mají bránit přiřazení komentáře, pravidla či spojení z jiné organizace; nestačí filtr v UI. Externí komentář identifikovat ve scope provider + zdroj, ne předpokladem globálního číselného ID. Autor může být nedostupný a jeho ID nemusí být přenositelné mezi zdroji.

Návrh unikátních klíčů: obsah `(organization, provider, connection, source_external_id, content_external_id)`; evaluace `(content_revision, rule_version, classifier_version)`; akce nad konkrétní evaluací a požadovaným stavem s revizí rozhodnutí. Nové oprávněné rozhodnutí po ruční obnově musí být možné, ale starý retry nesmí přepsat novější rozhodnutí. Při opětovném připojení stejného zdroje zachovat jeho logickou identitu, aby nová connection nevytvořila duplicitní obsah a účtování.

## Fronta a plánování

PostgreSQL fronta potřebuje atomický claim (například `FOR UPDATE SKIP LOCKED`), časově omezený lease, obnovu opuštěné úlohy, backoff s jitterem, maximální počet pokusů a frontu selhaných úloh. Nejde jen o `setInterval` uvnitř API.

Garantujeme návrhem opakovatelné zpracování, nikoliv „exactly once“ nad vzdáleným API. Idempotence, zamykání akcí nad stejným komentářem a kontrola výsledného stavu jsou povinné. Při editaci komentáře zneplatnit neprovedený návrh i schválení staré verze. Ruční zásah a automatický worker řeší stejný zámek/pořadí rozhodnutí.

Po výpadku musí dočítání pokračovat z checkpointu s překryvem, deduplikací a stránkováním. Omezit souběh po tenantovi i providerovi, aby virální stránka nevyčerpala kapacitu ostatním. Verzi Graph API explicitně připnout a vést termín další kontroly její podpory.

## Bezpečnost a ochrana dat jako součást produktu

- Session přes HttpOnly/Secure cookie, ochrana proti CSRF podle způsobu nasazení, bezpečný OAuth state a omezená návratová URL.
- Role `owner`, `admin`, `moderator`, `viewer`; billing a připojení tokenů jen odpovídajícím rolím. Ověření role v každém endpointu, jobu i Telegram callbacku.
- PostgreSQL RLS zvážit jako další vrstvu; základ tvoří centrální tenantový přístup a testy izolace. Žádné spoléhání na klientem zaslaný tenant.
- Tokeny šifrovat s odděleným klíčem a rotací, redigovat v logování; nepoužívat syrová provider response těla v diagnostice.
- Citace vykreslovat jako text, ne jako HTML; bezpečné odkazy, ochrana CSV exportu před vzorci.
- Prompt injection řešit zákazem akčních nástrojů, oddělením instrukcí a dat, validací výstupu a nezávislým policy enginem. Přílohy a URL automaticky nestahovat.
- Omezení nákladů, velikosti vstupu, času zpracování, počtu zásahů za minutu a náhlého podílu skrytých komentářů. Při odchylce circuit breaker a upozornění.
- Modelový výstup nesmí měnit pravidla ani přiřadit sám sobě jiný tenant/asset. Spárování hodnocení s komentářem provádí server.
- Sandbox má explicitně omezený egress, zdroje, životnost a přenosy souborů; výchozí veřejný internet runtime není náš bezpečný profil. Správa obrazu, snapshotů a cleanup podléhá stejnému tenantovému a retenčnímu režimu jako zbytek aplikace.

Před veřejným provozem určit dobu uchování textů, auditních metadat, záloh a výmazových požadavků. Pracovní návrh: 90 dní pro plné citace v pilotu, delší doba jen se zdůvodněním. Není to právně potvrzená lhůta. Zákaznická data neslouží automaticky k tréninku ani k hodnocení jiných zákazníků.

Zpracování jmen a obsahu, potenciálně citlivých politických či jiných údajů, vyžaduje vyjasnit role správce/zpracovatele, DPA a subprocessory s odbornou kontrolou. Hosting v EU sám nezaručí, že AI inference a Telegram zůstanou v EU. Výmaz z provozní databáze musí mít popsanou návaznost na zálohy a obnovu, aby nedošlo k návratu vymazaných dat.

## Provoz a ověření

Vývojové, stagingové a produkční přihlašovací údaje oddělit. Pro první pilot může stačit jeden aplikační server a PostgreSQL s externími zálohami; jde o kompromis dostupnosti. Před placeným provozem ověřit restore, monitoring fronty, alerty, migrace a postup aktualizace bez ztráty úloh.

Měřit stáří nejstarší nezpracované úlohy, čas od získání komentáře k rozhodnutí, počet neověřených výsledků, rate limiting, neplatné tokeny, náklady podle tenantů a poměr vrácených zásahů. U pollingu oddělit čekání na další synchronizaci od času zpracování.

Budoucí testy mají prokázat zejména izolaci tenantů, pořadí akcí a retry, autorizaci schvalování, reakci na editaci, odpojení integrace, obnovu po výpadku a odolnost proti instrukcím v komentáři. Mockovaný API test nedokládá skutečný zásah na Facebooku; ten je zvláštní akceptační krok.
