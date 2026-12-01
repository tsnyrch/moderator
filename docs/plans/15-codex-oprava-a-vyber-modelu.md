# Codex klasifikace: oprava protokolu a výběr modelu

Ověřeno 11. 11. 2026 po připojení skutečného účtu a Telegram zdroje.

## Příčina a oprava

Příjem Telegram zpráv a přihlášení fungovaly. Klasifikace selhávala před inferencí: Codex 0.167.1 odmítal `turn/start.sandboxPolicy.readOnly.access` validační chybou `-32600` (retired field, required permission profile). Generické obalení chyb skrývalo příčinu jako `WORKFLOW_FAILED` a cleanup restartoval bridge i při definitivně odmítnutém startu.

Bridge nyní používá pojmenovaný profil `talkwarden`, experimentální API podporované připnutou verzí a `permissions` na thread/turn. Profil povoluje čtení pouze `/empty`, síť nástrojů je vypnutá; žádné rozšíření Docker capabilities ani změna hostitelského sandboxu. Při inicializaci ověřuje dostupnost profilu a při startu threadu jeho skutečné použití. Klasifikátor dodává vlastní pevné instrukce: vypnuté načítání AGENTS/skills také odstranilo pokus o nepotřebný vnořený filesystem sandbox helper v Dockeru. Shell/browser/akční nástroje zůstávají zakázané.

Definitivně odmítnutý start nevyvolává zbytečný restart. Nejasný běžící turn stále vyžaduje potvrzené zrušení nebo ukončení procesu. Potvrzený výsledek se neztrácí při chybě unsubscribe. Do HTTP, Mastra a auditu nyní prochází pouze pevný allowlist bezpečných chybových kódů; žádné tokeny, provider response body ani soukromé reasoning.

Při nasazení se projevila také cache staré IP API v nginx proxy. Proxy nyní používá Docker DNS s obnovou adresy, aby samostatný rebuild API nezanechal UI na odpovědích 502. Následné přihlášení a čtení katalogu/detailu prošlo skutečným browserem.

## Výběr modelu

Nastavení načítá `model/list` přímo z připojeného Codex app-serveru, včetně stránkování, názvů/popisu a výchozího modelu. Katalog není hardcoded. Vybraný model se ukládá do nullable `settings.model` aditivní migrací, validuje vůči dostupnému katalogu a worker jej předává každé klasifikaci. Explicitní null znamená výchozí model účtu; starší klient bez pole může použít deployment fallback `CODEX_MODEL`.

Model může nastavovat pouze administrátor hlavního pilotního prostoru. Obnovení stavu nepřepíše neuloženou volbu. UI rozlišuje načítání, chybu, nedostupný dříve vybraný model a výchozí volbu. Při ověření katalog skutečně vrátil osm modelů; výchozí byl `gpt-6.1-sol`. Nabídka se může účtem/časem měnit.

## Důkazy

- Reálná inference pozdravu přes připojený účet: HTTP 200, `normal`, skóre 1, model `gpt-6.1-sol`, přibližně 4,9 s. Nešlo o demo klasifikátor.
- Dvě dříve selhané úlohy stejného zdroje byly cíleně zařazeny znovu, až po transakční kontrole režimu observe. Obě skončily `done` při prvním pokusu, obsah `observed`/`visible`, počet akcí 0. Původní audit selhání zůstal zachován, přibyla událost `workflow.retry_requested` a úspěšný výsledek.
- Modelový katalog a opravená zpráva ověřeny v Chromium proti skutečně běžícímu API. Výběr modelu uživatele nebyl změněn.
- Izolovaný Chromium test model selectoru ověřuje katalog, zachování draftu, explicitní/default uložení, chybu katalogu a role/tenant hranice bez změny pilotních dat.
- Regresní sada: 58 testů, 0 selhání, 168 assertions; zahrnuje protokol/profile guard, definitivní versus nejasný start, cleanup, katalog, model forwarding, bezpečné chybové kódy a perzistenci volby. Detail logu: `artifacts/codex-models-tests.log`.

Připojení a credentials zůstaly zachovány. Nebyla provedena žádná živá moderátorská akce ani odeslána zpráva do Telegramu. Reálná inference je nyní ověřená; živé mazání a obecná kvalita klasifikace na širší sadě zatím nikoli.

Reference: https://learn.chatgpt.com/docs/app-server a https://learn.chatgpt.com/docs/permissions . Při nesouladu aktuální dokumentace byl kontrakt ověřen pomocí `generate-json-schema --experimental` a readbacku přímo v připnutém Codex runtime.
