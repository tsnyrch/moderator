# Sandbox: nejprve ověřit E2B s Mastra adaptérem

Datum rešerše: **11. 11. 2026**. Uživatel původně preferoval [microsandbox](https://microsandbox.dev/), následně zdůraznil velkou výhodu hotového Mastra adaptéru pro [E2B](https://github.com/e2b-dev/E2B). **Aktuální doporučení: nejprve ověřit E2B přes `@mastra/e2b`, microsandbox ponechat jako alternativu.** Jde o pořadí experimentu, nikoliv uživatelem definitivně vybraný provider nebo schválený cloudový nákup. Nebyla provedena instalace, bezpečnostní audit ani benchmark. Níže oddělujeme doložené vlastnosti dodavatelů od našeho návrhu použití.

## Rozhodnutí pro Moderátor

Mastra zůstává agentní/workflow vrstva. První kandidát pro izolované úlohy je E2B s hotovým Mastra adaptérem. Náš `SandboxPort` bude tenká doménová hranice pro limity, autorizaci a lifecycle; nebude duplikovat upstream SDK. Microsandbox vyhodnotíme, pokud E2B nevyhoví provozem, cenou či datovými podmínkami. Neplánujeme udržovat oba backendy od první verze.

**Sandbox není ochrana před chybným úsudkem modelu.** MicroVM omezuje dosah procesu na hostitele, síť a soubory. Nezabrání tomu, aby model uvěřil instrukci vložené do komentáře. Oprávnění k hide/delete/ban musí nadále ověřovat deterministická aplikační vrstva mimo sandbox. Žádný sandbox nedostane platformní tokeny ani přímý přístup k jejich vykonavateli.

## Kdy sandbox potřebujeme

| Úloha | Návrh pro první verzi |
|---|---|
| Klasifikace běžného textu přes modelové API, bez nástrojů | Oddělený pracovní proces s omezenými právy. MicroVM na každý komentář není automatická povinnost; nejprve změřit přínos a náklad |
| Pevně definované deklarativní podmínky pravidel | Validovat a vykonávat v našem policy enginu; žádný `eval` ani libovolný JS od uživatele |
| Zpracování příloh, parserů či budoucích zákaznických skriptů | Izolovaná úloha přes backend ověřený v S1; první kandidát E2B |
| Volitelný režim spuštění celé klasifikační úlohy v microVM | Architektonicky možný přes stejný port; model volat přes úzce omezený broker, ne pomocí předaných dlouhodobých klíčů |
| Získání komentářů a skutečné moderátorské zásahy | Důvěryhodné konektory a vykonavatel mimo sandbox; jejich oprávnění nejsou dostupná modelu |

Toto rozlišení zachovává textový MVP. Přidání sandboxu samo nerozšiřuje rozsah o OCR, browser agenta nebo zákaznický programovací editor. Pokud bude požadavkem microVM pro každé textové vyhodnocení, rozhodnout o tom podle S1 a změřené latence; neoznačovat běh bez microVM jako „plně sandboxovaný“.

## Srovnání

| Oblast | Microsandbox | E2B |
|---|---|---|
| Izolační mechanismus | Dokumentuje vlastní guest kernel v microVM, KVM na Linuxu a Hypervisor.framework na macOS [M1] | Veřejný runtime dokumentuje Firecracker microVM a vlastní síťový namespace [E1] |
| Vlastní provoz | Local-first SDK/CLI, podle aktuálního quickstartu bez povinného samostatného daemonu [M2] | Není pouze cloud: veřejný runtime nabízí také self-hosted Embed pro Linux/KVM [E1] |
| Mastra | V prohlédnutém katalogu nebyl doložen hotový microsandbox adaptér; plánujeme vlastní wrapper | Dokumentovaný `@mastra/e2b` a `E2BSandbox` [A1] |
| TypeScript / Bun | TypeScript SDK je doložené; běh konkrétní verze SDK a nativních závislostí pod Bun musíme ověřit [M2] | JS/TS SDK a Mastra integrace jsou doložené; naše kombinace Bun/verzí rovněž neotestovaná [E2, A1] |
| Síť | Výchozí veřejný internet je povolen, interní/metadata cíle jsou podle modelu blokované; pro nás default nepřebírat [M1] | Výchozí internet je také povolen, dokumentované vypnutí a allow/deny pravidla [E3] |
| Data | Vlastní host a jeho volumes/snapshoty řídíme my; EU lokalita modelového API je samostatná věc | Vlastní runtime nebo spravovaný cloud; u cloudu ověřit region, DPA, snapshoty a podmínky |
| Licence zkoumaného upstreamu | Apache 2.0 [M3] | Apache 2.0 v E2B SDK repozitáři i veřejném runtime [E4, E5] |
| Provozní cena | Self-hosted runtime nemá uvedený licenční poplatek; platíme stroj, kapacitu a údržbu. Cloud je oddělená nabídka [M4] | Spravovaná služba má tarif a usage; self-hosting má vlastní náklady a údržbu [E1, E6] |

Hotový Mastra adaptér dostává vysokou váhu: očekáváme méně vlastního integračního kódu a údržby při změnách SDK. To je důvod vyzkoušet E2B jako první, **nikoliv důkaz bezpečnosti, nižší provozní ceny nebo nulové údržby**. Microsandbox zůstává zajímavý pro vlastní provoz, který nabízí i E2B. S1 musí zvlášť prokázat funkčnost hotového adaptéru se zamýšleným self-hosted E2B endpointem; existence veřejného runtime sama nestačí.

### Orientace v cenách

[E2B ceník](https://e2b.dev/pricing) uvádí Hobby bez měsíčního paušálu s jednorázovým kreditem, Pro **150 USD/měsíc + spotřeba** a Enterprise individuálně. Zobrazené compute sazby zahrnují 0,000014 USD/vCPU/s a 0,0000045 USD/GiB RAM/s; nejde o náklad modelové inference. Pro ilustraci samotný běh 1 vCPU + 1 GiB po 10 sekundách odpovídá 0,000185 USD, bez paušálu a dalších případných položek. Skutečné minimum konfigurace, idle čas a počet běhů ověřit před rozpočtem.

[Microsandbox ceník](https://microsandbox.dev/pricing) zobrazuje cloud Free, Builder **49 USD/měsíc** a Teams **299 USD/měsíc** s resource pooly a overage. [Homepage](https://microsandbox.dev/) současně označuje cloud za private beta a upozorňuje, že zveřejněné sazby vyžadují potvrzení. Nejsou tedy závazným podkladem našeho rozpočtu. Self-hosted microsandbox runtime se neúčtuje tímto cloudovým tarifem. Levný VPS bez funkční virtualizace není použitelný host jen proto, že má dost RAM.

## Návrh důvěryhodné a izolované části

```mermaid
flowchart LR
  Q[Trvalá fronta a tenant] --> W[Mastra worker / důvěryhodná orchestrace]
  W --> SP[SandboxPort a omezený runner]
  SP --> VM[MicroVM vybraného backendu / jedna úloha]
  VM --> RESULT[Velikostně omezený nedůvěryhodný výsledek]
  RESULT --> V[Validace a policy engine]
  V --> APPROVAL[Schválení dle pravidel]
  APPROVAL --> EX[Vykonavatel platformní akce]
  VM -. pouze podle profilu .-> BROKER[Omezený modelový broker]
  BROKER --> LLM[Modelové API]
```

Při vlastním provozu sandbox runner běží na hostu s virtualizací a bez platformních tokenů či přístupu do hlavní databáze. U managed E2B poskytovatel spravuje execution host; naše řídicí vrstva a guest musejí zachovat stejné datové a autorizační hranice. Elysia a vykonavatel akcí běží mimo něj. Pro pilot mohou některé procesy sdílet stroj, ale izolovaný guest není totéž jako oddělení hostitelských secrets; před zákaznickým kódem preferujeme samostatný execution host. Řídicí API runneru je interní, autentizované a autorizované podle jobu; nepřístupné z guestu i veřejného internetu.

Sandbox dostane pouze konkrétní vstupní data, schválený program/obraz a omezený pracovní adresář. Výstup přijmeme jako nedůvěryhodný text/JSON nebo soubor, s limitem velikosti a validací. Text komentáře se nikdy nevkládá do shell příkazu jako kód. Cesty, symlinky, obsah HTML a archivů se validují před importem zpět do aplikace.

### Bezpečný výchozí profil — náš požadavek, ne tvrzení o defaultu dodavatele

- Žádné veřejné porty, žádná přímá síť; pouze výslovně povolený cíl podle profilu úlohy.
- Žádné Meta/Telegram/Discord tokeny, cloud credentials, databázové přístupy, Docker socket, SSH klíče ani adresář domácího uživatele.
- Žádné zapisovatelné sdílení hostitelského repozitáře; vstupy pouze potřebné, read-only, výstupy v odděleném omezeném prostoru.
- Nastavené CPU, RAM, disk, čas běhu, velikost výstupu a souběh po tenantovi. Překročení limitu znamená ukončení úlohy, nikoliv spuštění na hostu.
- Ephemeral instance na job. Případný warm pool obsahuje pouze čisté obrazy bez dat a klíčů; nesdílet běžící VM ani writable vrstvy napříč tenanty.
- Bez snapshotů s obsahem zákazníka ve výchozím režimu. Pokud budou potřeba, stanovit vlastnictví, přístup, šifrování, retenci a výmaz.
- Připnutý digest obrazu, vlastní kontrola původu a aktualizací. Podle dokumentace microsandbox ověřuje digest, ale ne automaticky podpis/attestation obrazu [M1, M5].

Pokud úloha potřebuje modelové API, úzký broker drží klíč mimo VM a povolí jen konkrétní inference operaci, model, budget, délku vstupu a tenant/job. Nesmí fungovat jako obecný HTTP proxy nebo tool dispatcher. Toto je naše navrhovaná komponenta; její přístup přes síťové omezení sandboxu musí S1 prokázat. Pouhé nahrazení klíče placeholderem nezabrání zneužití povoleného API ani odeslání dat povolenému příjemci.

## Integrace s Mastra a MIT core

Navržené veřejné balíčky: `packages/sandbox-contracts` pro omezený `SandboxPort` a nejprve `packages/sandbox-e2b` jako tenká integrace hotového Mastra adaptéru. Náš kód je navržen pod MIT, upstream licence se nemění. `packages/sandbox-microsandbox` vytvořit až při skutečné potřebě alternativy. Proprietární vrstva řídí zákaznické limity, provoz fleet, billing a administrátorské UI.

Port má řízené operace vytvoření úlohy, spuštění schváleného programu, omezeného přenosu vstupů/výstupů, zjištění stavu a **zrušení/zničení**, nikoliv libovolné parametry hostitelských mounts ze zákaznického requestu. Identita provider sandboxu je interně svázaná s tenantem a jobem. Existenci instance lze po pádu workeru zjistit a orphan instance automaticky ukončit.

Mastra workspace může zpřístupnit command/filesystem nástroje agentovi; proto ho nepřidávat plošně klasifikátoru. Ten má nadále nulové akční tools. Sandbox orchestrace může být pevný workflow krok mimo LLM. Mastra `LocalSandbox` není náhradou za microVM: dokumentace uvádí ve výchozím režimu běh příkazů přímo na hostu s právy procesu [A2].

Vlastní adaptér musí rozlišovat pause, stop a destroy. Například aktuální `@mastra/e2b` dokumentuje `stop()` jako pause a implicitní lifecycle může rovněž pozastavovat [A1]. Naše „úloha dokončena“ proto nesmí znamenat ponechaný snapshot s citacemi. Přesné mapování ukončení a cleanup se ověří pro připnutou verzi obou backendů.

## S1 — akceptační experiment před použitím sandboxovaných funkcí

1. **Adaptér, nasazení a verze:** nejprve E2B + `@mastra/e2b` pod Bun, připnuté verze a image/template. Pro self-hosting ověřit Linux/KVM, oprávnění účtu a kompatibilitu adaptéru s vlastním endpointem a autentizací. Pro managed cloud ověřit region, DPA, kvóty a cenu. Případný microsandbox musí následně projít stejnou sadou testů; lokální úspěch není důkaz produkce.
2. **Lifecycle:** create → spustit fixní program → validovat výstup → destroy. Restart runneru, timeout, crash, duplicitní job, zrušení během běhu a detekce opuštěné instance.
3. **Hranice hostitele:** test nesmí přečíst hostitelské soubory, prostředí, secrets, runtime socket ani data jiného tenanta. Prověřit traversal a symlink přes export výsledků.
4. **Síť:** z guestu otestovat zamítnutí internetu v offline profilu, loopback, LAN, metadata, IPv4/IPv6, DNS a redirect/rebinding scénáře; u modelového profilu pouze povolený broker. Výsledek testu není kompletní penetrační audit.
5. **Limity:** CPU/memory/disk exhaustion a nadměrný stdout vedou k omezenému selhání bez pádu ostatních úloh; per-tenant concurrency a max lifetime jsou serverově vynucené.
6. **Data:** po zničení nelze obnovit writable disk/snapshot přes SDK; vyřešit providerovou retenci a úklid hostitelských artefaktů. Neukládat citace nekontrolovaně do traces.
7. **Prompt injection:** adversariální obsah nezíská moderátorské nástroje ani nezmění pravidla. Změřit zvlášť chybu klasifikace a chybu vykonání; úspěch jednoho testu neznamená obecnou odolnost.
8. **Výkon a náklady:** cold/warm start p50/p95, čas celé úlohy, souběh, idle RAM, cache/disk, restart a cena na 1 000 položek. Porovnat prostou klasifikaci mimo microVM a případný režim per-job microVM. Nepřebírat marketingové benchmarky.
9. **Licence a veřejný build:** vlastní MIT adaptér se sestaví bez proprietárních balíčků; SBOM/notices zahrnují SDK, runtime, guest image a jeho balíčky.

**Go:** doložená izolace a lifecycle na cílovém hostingu, přijatelná latence/náklad a dostupná údržba. **No-go:** sandboxové funkce zůstanou vypnuté; opravit nasazení nebo vyhodnotit microsandbox. Nikdy tichý fallback na neizolovaný hostitelský shell. Textový režim bez tools může dál fungovat jako výslovně odlišný režim.

## Zdroje

- M1: [Microsandbox security model](https://docs.microsandbox.dev/security/overview).
- M2: [Microsandbox quickstart a platformní požadavky](https://docs.microsandbox.dev/getting-started/quickstart).
- M3: [Microsandbox LICENSE](https://github.com/superradcompany/microsandbox/blob/main/LICENSE).
- M4: [Microsandbox homepage](https://microsandbox.dev/) a [ceník](https://microsandbox.dev/pricing); cloudové ceny a dostupnost zůstávají předběžné.
- M5: [Filesystem, obrazy a snapshoty](https://docs.microsandbox.dev/security/filesystem).
- E1: [E2B runtime, self-hosted Embed a architektura](https://github.com/e2b-dev/runtime); původní `e2b-dev/infra` sem přesměrovává.
- E2: [E2B SDK a dokumentace](https://docs.e2b.dev/).
- E3: [E2B internet access](https://docs.e2b.dev/network/internet-access).
- E4: [E2B SDK LICENSE](https://github.com/e2b-dev/E2B/blob/main/LICENSE).
- E5: [E2B runtime LICENSE](https://github.com/e2b-dev/runtime/blob/main/LICENSE).
- E6: [E2B ceník](https://e2b.dev/pricing).
- A1: [Mastra E2B integrace a lifecycle](https://mastra.ai/integrations/sandboxes/e2b).
- A2: [Mastra sandbox/workspace a LocalSandbox](https://mastra.ai/docs/sandbox/overview).
