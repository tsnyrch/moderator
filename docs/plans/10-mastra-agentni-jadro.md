# Mastra jako agentní jádro

Datum: 11. 11. 2026. **Mastra je výslovná technologická volba uživatele.** Tento dokument konkretizuje její úlohu; neproběhla instalace ani runtime test.

## Umístění ve stacku

Zůstává Bun + Elysia API, PostgreSQL + Drizzle, Zod a Vue frontend s Eden Treaty. Mastra dodá agentní/workflow vrstvu. Nenahrazuje SaaS autentizaci, tenantové oprávnění, billing, auditní doménový model ani platformní konektory.

[Mastra deployment dokumentace](https://mastra.ai/docs/deployment/overview) uvádí Bun mezi podporovanými runtime a volitelný vlastní Hono server. Doporučení pro náš projekt: používat Mastra jako knihovnu ve workeru, veřejné API ponechat v Elysia. Nepřidávat Hono server ani hostovanou Mastra službu jen proto, že existují. Konkrétní kombinaci Bun, provider SDK, `@mastra/pg`, Zod a observability exportérů přesto ověřit společně.

Mastra sama není model. Modelový poskytovatel, náklady, retence a oblast inference zůstávají samostatnými rozhodnutími. Pro první verzi se nepožaduje vlastní browser, shell, persistentní osobní paměť agenta ani autonomní nástrojové procházení sociálních sítí.

## První agent a workflow

`ModerationClassifier` dostane bounded textový vstup: obsah, nezbytný kontext vlákna a schválenou verzi pravidel. Vrací kategorii, skóre 1–10, odůvodnění a klasifikační návrh. Jeho výstup je nezávazný pro vykonání akce.

```mermaid
flowchart LR
  IN[Ověřená událost konektoru] --> JOB[Trvalá úloha a revize obsahu]
  JOB --> WF[Mastra workflow]
  WF --> A[ModerationClassifier bez akčních tools]
  A --> V[Zod validace]
  V --> P[MIT policy engine]
  P --> AP[Approval pending / zamítnutí]
  P --> OUT[Action request + outbox]
  AP --> CHECK[Autorizované schválení v Elysia]
  CHECK --> OUT
  OUT --> EX[Deterministický vykonavatel]
  EX --> API[Oficiální API platformy]
```

Strukturovaný výstup a Zod jsou dokumentované v [Mastra Structured output](https://mastra.ai/docs/agents/structured-output). Aplikace přidá vlastní kontroly: platné ID pravidla, revize, délky, nepovolené kategorie a vazba na vstup. Agent nemůže sám zvolit tenant, token, libovolný target ID ani vykonat provider request.

Orchestrace je především předvídatelný workflow, ne volný agent s cílem „vyčisti diskusi“. Serverový policy engine zohlední capabilities, požadovanou akci, vratnost, limity a režim. Vykonavatel je běžný aplikační kód; nedáváme jej jako přímo dostupný Mastra tool klasifikátoru.

Později může vzniknout oddělený asistent pravidel nebo sumarizátor. Pravidlový asistent pouze navrhuje novou verzi, její aktivaci provádí oprávněný člověk. Souhrny čerpají skutečné auditní výsledky, nesmí si odvozovat „provedeno“ z pouhého návrhu modelu.

## Čekání na člověka a restart

Mastra podporuje [workflow suspend/resume](https://mastra.ai/docs/workflows/suspend-and-resume). Pro dlouhé čekání neponechávat HTTP požadavek otevřený. Schválení je nejprve durable doménový záznam; workflow run je k němu svázán přes vlastní `run_id` a revize.

Pracovní preference: klasifikační workflow skončí uložením výsledku a `action_request`. Lidské schválení následně vytvoří akční job. Je to jednodušší než držet každou běžnou moderaci jako dlouho suspendovaný agentní běh. Mastra suspend/resume využít tam, kde skutečně potřebujeme pokračovat ve více krocích; rozhodnout podle spike, ne používat oba mechanismy souběžně pro tentýž stav.

V obou variantách callback nikdy nepřijme klientem zadané libovolné `run_id` jako oprávnění. Elysia dohledá tenant, akci, schvalujícího, revizi obsahu/pravidel, aktuální role a expiraci. Po obnově workeru nesmí proběhnout druhá akce jen proto, že workflow restartovalo krok.

## Perzistence a oddělení odpovědností

| Vrstva | Vlastní stav | Nevlastní |
|---|---|---|
| Doménový PostgreSQL/Drizzle | Zdroje, obsah, pravidla, oprávnění, approvals, audit, usage, akční outbox | Interní formát Mastra snapshotů |
| Mastra + `@mastra/pg` | Potřebné workflow snapshoty/runs podle zvoleného režimu | Jediný zdroj pravdy o schváleném a provedeném moderátorském zásahu |
| Scheduler/fronta | Příjem událostí, sync checkpointy, claims, retry a dispatch | Druhá konkurenční interpretace pravidel |

[Mastra PostgreSQL adapter](https://mastra.ai/integrations/databases/postgresql) je samostatná persistence integrace, nikoliv Drizzle schema. Použít oddělené schema nebo databázi a explicitní přístupová práva. Migrace Mastra tabulek nesmí přepisovat doménové migrace. Snapshot nelze považovat za atomicky potvrzený společně s Drizzle transakcí bez důkazu; doménový outbox a reconciliation řeší nesoulad.

Plánovač/platformní queue je vlastníkem doručení událostí. Vnitřní workflow retry má malý omezený počet pokusů; vnější job retry respektuje uložený výsledek, aby nevzniklo násobení modelových volání a zásahů. Při spotřebovaném rozpočtu se workflow přepne do čekání/chyby s viditelným stavem.

## Izolace, prompty a observability

- Identitu organizace a zdroje vytváří server; request context modelu není náhrada autorizace.
- Klasifikátor má nulové akční tools a žádné secrets; injektovaný text nemůže získat `executeAction` ani databázové spojení.
- Výchozí klasifikace je bez dlouhodobé konverzační paměti. Kontext sestavovat explicitně pro konkrétní zdroj a vlákno; žádná sdílená memory napříč organizacemi.
- Prompt a pravidla verzovat, model a evaluátor identifikovat v auditu. Změna modelu není neviditelný provozní detail, vyžaduje regresní evaly.
- Traces, snapshoty a chybové logy mohou obsahovat citace. Výchozí logování minimalizovat/redigovat; dobu uchování sjednotit s doménou a výmazem. Externí observability nevkládat automaticky.
- Evaluace obsahují české příklady i platformní kontext: soukromá konverzace, veřejný komentář, chatová nadsázka. Sady nesmí bez souhlasu přebírat data jiných tenantů.
- Provider context/caching klíče a resource/thread identifikátory mají tenantový scope. Readback samotného `organization_id` bez testu izolace není důkaz bezpečnosti.

## Vazba na sandbox backend

První doporučený experiment je **E2B přes hotový `@mastra/e2b` adaptér**, viz [11 — Sandbox](11-sandbox-microsandbox-e2b.md). Mastra orchestruje workflow, náš SandboxPort řídí izolovanou úlohu. Klasifikátor nedostane obecný shell ani automaticky zpřístupněné workspace tools. Sandbox přidává hranici pro proces a soubory, nikoliv oprávnění k moderaci nebo záruku správného hodnocení textu.

Hotový adaptér je hlavní důvod začít s E2B: vlastní vrstva řeší pouze doménové limity, autorizaci a lifecycle. Microsandbox zůstává alternativou, jeho vlastní adaptér zatím neimplementovat. Bun/SDK a případnou kompatibilitu s vlastním E2B endpointem musí prokázat S1. Schvalování, policy engine a vykonavatel provider akcí zůstávají mimo guest. Textový režim bez tools a případný microVM režim musí být odlišeny v provozním nastavení; žádný tichý fallback z microVM na neizolované spouštění.

## Licence Mastra a execution závislostí

Ověřený [Mastra LICENSE.md](https://github.com/mastra-ai/mastra/blob/main/LICENSE.md) uvádí Apache 2.0 s výjimkou `ee/` adresářů. Vlastní obal můžeme navrhnout pod MIT, ale neměníme licenci upstreamu. Pro první verzi neplánujeme Mastra enterprise auth/editor ani kopírování jejich UI. Přesné balíčky, exporty a licence ověřit v připnutém distribučním artefaktu; podrobnosti v [09](09-open-core-a-licence.md).

## Spike M1 — důkaz pro tento projekt

- [ ] Připnout kompatibilní verze Bun, Elysia, Mastra core/pg, modelového SDK a Zod.
- [ ] Volání klasifikátoru z workeru bez Mastra HTTP serveru; typovaná chybová odpověď a validovaný výstup.
- [ ] Dva tenanty, odlišná pravidla, žádná cross-tenant memory, logy ani výsledky.
- [ ] Timeout, chybný modelový výstup a prompt injection v obsahu skončí bez provider akce.
- [ ] Restart mezi klasifikací, uložením rozhodnutí a vykonáním; duplicita stejného jobu nezopakuje zásah.
- [ ] Pokud použijeme suspend/resume: restart před schválením, opakovaný resume, zastaralé a odvolané schválení.
- [ ] PostgresStore schema a migrace, redakce traces, výmaz obsahu ze snapshotů a retenční test.
- [ ] Změřit skutečnou latenci a inference náklad včetně retry; testovat chatovou špičku, nejen hodinový polling.
- [ ] Veřejný MIT wrapper se sestaví bez proprietárních balíčků a bez Mastra enterprise částí.
- [ ] Pro sandboxované funkce splnit navazující S1 z [11](11-sandbox-microsandbox-e2b.md), včetně síťové politiky, cleanup a oddělení platformních credentials.

Výstupem M1 je reprodukovatelný technický důkaz a aktualizovaný odhad práce. Aktuálně jde pouze o plán.
