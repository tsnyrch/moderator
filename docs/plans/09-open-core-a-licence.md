# MIT jádro a proprietární SaaS

Datum: 11. 11. 2026. **Pracovní směr podle uživatelova návrhu**, připravený pro architekturu; nejde ještě o udělení licence ani zveřejnění kódu. Nyní nevytváříme kořenový LICENSE, právní text vlastní licence ani veřejný repozitář.

## Doporučený model

Vlastní znovupoužitelné moderátorské jádro pod **MIT**, vlastní dashboard, design, správa hostované služby a komerční rozšíření pod **proprietární licencí**. Hostovaná služba má navíc obchodní podmínky a DPA; licence zdrojového kódu a smlouva k SaaS jsou odlišné dokumenty.

Technická hranice má existovat od začátku, i kdyby k vydání MIT balíčků došlo až po pilotu. Otevřené jádro musí jít samostatně sestavit a použít bez soukromých balíčků, účtu v našem cloudu nebo zákaznického frontendu.

**Podstatný obchodní důsledek:** MIT dovoluje komerční použití, úpravy i redistribuci za podmínek licence. Někdo může nad naším MIT jádrem vytvořit vlastní UI a konkurenční hosting. Proprietární licence na náš frontend chrání tento frontend, ne samotnou myšlenku SaaS. Pokud by cílem bylo zakázat konkurenční hosting jádra, není to čistý MIT model. Tento kompromis je třeba výslovně přijmout před prvním veřejným vydáním. [MIT licence](https://opensource.org/license/mit).

## Jak se liší uvedené vzory

| Projekt | Ověřený licenční model | Důsledek pro náš návrh |
|---|---|---|
| Activepieces | MIT pro obsah mimo vyjmenované enterprise složky; enterprise části mají vlastní licenci | Blízký vzor pro rozdělení po balíčcích, ne důkaz, že jeho veškerý frontend je proprietární |
| n8n | Sustainable Use License s omezeními použití + zvláštní enterprise licence | Není to MIT vzor. Inspirace obchodním modelem neznamená převzetí jeho licence ani kódu |
| Mastra | Apache 2.0 mimo adresáře `ee/`; ty mají zvláštní licenci | Povolená závislost pro plánované vlastní MIT moduly při splnění jejích podmínek; Mastra se tím nestává MIT |
| Microsandbox / E2B | Zkoumané runtime/SDK repozitáře uvádějí Apache 2.0; cloudové služby mají vlastní podmínky | Náš adaptér může být MIT, ale upstream ani guest image se tím nepřelicencují; zdroje a rozsah viz [11](11-sandbox-microsandbox-e2b.md) |

Zdroje: [Activepieces LICENSE](https://github.com/activepieces/activepieces/blob/main/LICENSE), [n8n LICENSE](https://github.com/n8n-io/n8n/blob/master/LICENSE.md), [Mastra LICENSE](https://github.com/mastra-ai/mastra/blob/main/LICENSE.md). Kontrola proběhla nad aktuálními hlavními větvemi 11. 11. 2026; před vydáním auditovat konkrétní připnuté verze a transitive dependencies.

## Hranice vlastnictví a licencí

| Budoucí část | Pracovní licence našeho kódu | Co zahrnuje |
|---|---|---|
| `packages/contracts` | MIT | Normalizovaný obsah, capabilities, pravidla, výsledek klasifikace, schvalovací a auditní kontrakty |
| `packages/moderation-core` | MIT | Policy engine, stavový model, idempotence, validace, základní auditní události a bezpečnostní hooky |
| `packages/agent-mastra` | MIT pro naši vrstvu | Definice klasifikačního agenta/workflow, evaluace a vazba na Mastra; Mastra závislosti si ponechají Apache-2.0 a případné další licence |
| `packages/sandbox-contracts`, `packages/sandbox-e2b` | MIT pro naši vrstvu | Tenká doménová integrace hotového Mastra adaptéru; upstream licence zvlášť. Self-hosted konfiguraci ověřit v S1; microsandbox adaptér jen podle potřeby |
| `packages/connectors/*` | Přednostně MIT | Platformní adaptéry bez našich aplikačních credentials; každý má vlastní manifest a ověřené dependencies |
| `packages/storage-postgres`, `apps/community-runner` | MIT | Minimální samostatný headless běh, perzistence, konfigurace, příklady nasazení a základní administrační přístup |
| `apps/api`, `apps/worker` | Proprietární hostovaná vrstva | SaaS identity, provisioning organizací, limity, fakturace, zákaznické orchestrace a provozní řízení nad core |
| `apps/dashboard`, `apps/website`, `packages/ui` | Proprietární | Vue frontend, centrální xsnyrch design a vlastní obsah/brand; licence fontů/ikon a knihoven zůstávají samostatné |
| `packages/saas-db`, `packages/saas-services`, `packages/enterprise/*` | Proprietární | Komerční schémata, billing, pokročilá týmová a enterprise správa podle budoucího rozhodnutí |

Základní bezpečnost, validace, evidence zásahu a oddělení kontextů nesmí být odstraněny z community varianty. Placenou hodnotou je pohodlí provozu, UI, spolupráce, podpora a služby; core nemá být záměrně nebezpečná ukázka. Samostatný runner může nejprve podporovat jedinou organizaci, ale stále má autentizaci a bezpečné uložení credentials.

Rozhodnutí, zda budou všechny budoucí konektory MIT, ještě není právně uzavřené. Výchozí návrh je ano; konektor s nekompatibilní licencí SDK nebo partnerskou smlouvou musí být oddělený a nesmí kontaminovat veřejný build. MIT licence adaptéru neuděluje jeho uživateli přístup do platformy: každý self-hoster řeší vlastní app registration, schválení a provider podmínky.

## Závislosti smějí jít jedním směrem

```mermaid
flowchart TD
  UI[Proprietární Vue UI] --> API[Proprietární Elysia SaaS API]
  API --> CORE[Vlastní MIT core a kontrakty]
  WORKER[Proprietární SaaS worker] --> CORE
  RUNNER[MIT community runner] --> CORE
  CORE --> PORTS[MIT porty a kontrakty]
  ADAPTER[Naše MIT Mastra integrace] --> PORTS
  ADAPTER --> M[Mastra Apache 2.0 části]
  CONNECTORS[MIT konektory] --> PORTS
```

Core nemá importovat billing, SaaS UI, privátní databázové schéma ani Mastra enterprise auth. Core může dostat `AuthorizationPort`, `CredentialResolver`, `AuditSink`, `UsageSink`, `ApprovalStore` a `ClassifierPort` jako závislosti. Nejsou to volně vypínatelné bezpečnostní kontroly: reference runner i SaaS musí dodržet invariantu autorizace a kontroly source scope.

Eden Treaty se používá mezi soukromým frontendem a Elysia SaaS API. Veřejné core neimportuje typ proprietární Elysia aplikace; poskytuje vlastní MIT DTO/Zod schémata. Tím veřejný package ani jeho TypeScript declaration files nepřitáhnou soukromé moduly.

## Repo a vydávání

Doporučení pro implementační fázi: soukromý monorepo vývoj s explicitně oddělenými veřejnými balíčky a automaticky ověřitelným veřejným exportem; později veřejný core repozitář jako distribuční cíl. Dvě samostatná repa od začátku jsou možná, ale zvyšují koordinaci verzí. Finální způsob publikace rozhodnout před prvním release.

Před vydáním vytvořit po balíčcích odpovídající LICENSE/SPDX metadata, seznam licencí třetích stran a případné NOTICE. **Žádný plošný kořenový MIT soubor pro celý smíšený projekt.** Root dokumentace musí přesně mapovat veřejné a soukromé části. Označení celé distribuce „100 % MIT“ by při závislosti na Apache kódu bylo zavádějící.

Apache 2.0 zachovat včetně požadavků na licenci, relevantní oznámení a označení změn při distribuci modifikovaných částí; respektovat patentová a trademark ustanovení. Vlastní licence se vztahuje jen na naše příspěvky, nepřelicencuje upstream. Přesné povinnosti podle [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) zkontrolovat pro skutečný distribuovaný artefakt.

Build veřejných balíčků musí z čistého checkoutu bez privátního registry projít instalací, typovou kontrolou a minimálním end-to-end scénářem s testovacím konektorem. Kontrolovat tarbally, source maps, `.d.ts`, Docker vrstvy a příklady, aby neobsahovaly proprietární soubory, secrets ani zákaznická data. Soukromé `packages/ui` v browseru není tajný kód; ochranu řeší licence a smluvní režim, nikoliv domnělá neviditelnost JS bundlu.

## Contributor a brand pravidla

Před přijetím cizích příspěvků stanovit DCO nebo CLA podle zamýšleného budoucího relicencování. Příspěvek pod MIT neznamená převod copyrightu. Zpřísnění budoucí licence také nezruší práva k už zveřejněným MIT verzím. Vlastnictví zaměstnaneckého/dodavatelského kódu a branding vyřešit před publikací; název a loga oddělit od licence kódu.

Samostatně rozhodnout, zda proprietární frontend bude neveřejný, source-available s omezeným užitím, nebo distribuovaný jen v placeném self-hosted balíčku. Pro první SaaS doporučujeme neveřejný frontend a SaaS backend. Text vlastní licence před vydáním zpracovat s právníkem podle skutečného distribučního modelu; nynější dokument je architektonický a obchodní návrh, ne hotová smlouva.

## Akceptace licenční hranice

- [ ] Uživatel potvrdil, že akceptuje komerční reuse a konkurenční hosting MIT jádra.
- [ ] Zmapované balíčky a jejich licence, žádné nedopatření s plošným MIT v rootu.
- [ ] Samostatný funkční community build bez proprietárních importů a služeb.
- [ ] Mastra `ee/` ani jiné neodsouhlasené enterprise části nejsou v distribučním stromu.
- [ ] Připnuté dependency verze, SBOM/licenční report, notices a audit veřejných artefaktů.
- [ ] Sandboxový runtime, SDK i guest obrazy mají vlastní licenční inventář; naše MIT metadata nepokrývají automaticky jejich distribuci.
- [ ] Pravidla příspěvků, branding, vlastní licence/SaaS podmínky a DPA připravené před vydáním.
