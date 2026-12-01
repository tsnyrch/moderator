# TalkWarden

TalkWarden pomáhá moderovat skupiny na Telegramu. Přijímá zprávy, klasifikuje je pomocí modelu a vyhodnocuje pravidla projektu. Moderátoři mohou zprávy sledovat a schvalovat navržené zásahy. Správce může konkrétní zásahy výslovně povolit automaticky. Každý projekt má vlastní členy, zdroje, pravidla a audit.

## Lokální spuštění

Spusťte Docker s Compose a v kořeni repozitáře spusťte:

```sh
docker compose up --build -d
```

- [Dashboard](http://localhost:19100)
- [Kontrola dostupnosti API](http://localhost:19101/api/health)

Výchozí porty fungují i bez `.env`. Pokud je potřebujete změnit, vytvořte si místní `.env` podle [`.env.example`](.env.example). Použijte dva různé porty v rozsahu 19100–19199. Compose je váže na `127.0.0.1`. Bun a PostgreSQL běží v kontejnerech.

Compose před spuštěním API a workeru provede migrace. Databáze je při prvním spuštění prázdná. Přihlašovací údaje a zálohy patří do lokálního prostředí. Git ignoruje soubory `.env` a obsah adresáře `artifacts/`.

### Vytvoření účtu a projektu

Provozovatel založí první účet pomocí Pythonu 3 na hostiteli. Příkaz si vyžádá e-mail a heslo o délce alespoň 12 znaků mimo historii shellu.

```sh
python3 -c 'import getpass,json; print(json.dumps({"email":getpass.getpass("E-mail: "),"password":getpass.getpass("Heslo: ")}))' \
  | docker compose run --rm -T migrate bun run account:provision
```

Přihlaste se do dashboardu a v **Projektech** založte projekt. Ve **Členech projektu** můžete přidat další již založené účty jako administrátory, moderátory nebo pozorovatele. V **Pravidlech** nastavte vlastní moderaci projektu.

### Převod dřívějšího pilota

Při převodu dřívějšího živého pilota zůstává místní účet `admin@demo.local` se stávajícím heslem a členstvím. Migrace odstraní jeho ukázkové zdroje, zprávy a související záznamy. Živé zprávy, aktivní pravidlo Telegramu a vlastní pravidla zůstávají v původním projektu. Ostatní ukázková přihlášení migrace zneplatní.

Pro přechod na vlastní e-mail a heslo přidejte do vstupu příkazu výše `"recoverPilot": true`. Zachová se ID správce, členství, audit a případné připojení Codexu. Při nastavení veřejné adresy aplikace použijte účet s vlastním heslem.

Přihlašovací formulář na localhostu předvyplní `admin@demo.local`. E-mail lze přepsat a heslo může nabídnout správce hesel prohlížeče. Na veřejné adrese je e-mail zpočátku prázdný.

Pro předvyplnění hesla lokálního demo účtu nastavte `TALKWARDEN_LOCAL_DEMO_PASSWORD` v místním `.env` a znovu vytvořte dashboard kontejner. Při nastaveném `PUBLIC_APP_URL` zůstane tato volba vypnutá. Formulář odešle až uživatel.

## Telegram a klasifikace

1. V **Nastavení** připojte účet Codex přes oficiální device login. V aktivním projektu povolte klasifikátor a uložte model, nebo ponechte výchozí model účtu.
2. Připravte vyhrazeného Telegram bota a přidejte ho do vlastní skupiny jako administrátora s právem mazat zprávy.
3. Ve **Zdrojích** vyplňte token a číselné ID skupiny. Token se ukládá šifrovaný. Bot s jiným aktivním webhookem se odmítne.
4. Zdroj začíná ve sledování. Sledujte příjem a klasifikaci v inboxu a nastavte vlastní pravidla. Živé oprávněné zásahy jdou přes schválení, nebo přes výslovně povolenou automatickou akci.

Telegram dodává nové události. Pravidla a režim se kontrolují před nevratným smazáním. Každá zpráva si při přijetí ukládá režim. Pozdější rozšíření nepřidá dřívějším zprávám oprávnění. Při neznámém výsledku smazání ověřte skutečný stav v Telegramu.

Osobní připojení Codex má jediného vlastníka v rámci této lokální instalace. Vlastník jej může zapnout v projektech, v nichž je administrátorem. Zaplacení předplatného TalkWardenu samo nepřipojuje model ani nesdílí účet mezi zákazníky. [Autentizace Codexu](https://learn.chatgpt.com/docs/auth)

## Grafy a kvalita

**Denní souhrn** uvádí počet přijatých zpráv a moderátorské akce za posledních 24 hodin z nearchivovaných živých zdrojů vybraného projektu. Počet zpráv se zobrazuje i v režimu sledování.

**Přehled** ukazuje příjem, klasifikaci, kategorie a potvrzené výsledky zásahů aktivního projektu za 7, 30 nebo 90 kalendářních dnů v UTC. Počet zpráv používá jednu položku na zprávu a čte její nejnovější revizi. V detailu může moderátor označit vlastní kategorii. Kvalita uvádí pokrytí hodnotiteli, shodu a falešně označené případy s počty hodnocených zpráv.

Přehled také ukazuje aktuální frontu projektu a čas nejstarší čekající klasifikace. V detailu lze znovu zařadit jednu selhanou klasifikaci aktuální zprávy. Tento pokus pouze vyhodnotí zprávu. U neznámého výsledku smazání lze zapsat ruční zjištění z Telegramu do auditu. Původní stav zásahu zůstává neznámý.

### Slepé hodnocení

V **Benchmarku** administrátor založí náhodný vzorek nejnovějších revizí přijatých zpráv, včetně zpráv bez klasifikace. Pro český pilot začněte s 300–500 zprávami z české skupiny. Hraniční případy přidejte ručně podle ID do samostatného vzorku. Hodnotitel nejdřív uloží kategorii a verdikt. Sporné, nejednoznačné a závažné případy čekají na druhého hodnotitele. Výsledky uvádějí jmenovatele, 95% Wilsonovy intervaly a p50/p95 z dostupných měření. Starší zprávy bez záznamu časování se do výpočtu latence vynechají.

### Model projektu pro pozvánkový pilot

Správce projektu může v **Nastavení** uložit klíč OpenAI API a model, ověřit je na syntetické české větě a později klíč vyměnit nebo odpojit. Klíč se ukládá zašifrovaný. Worker pro vlastní klíč počítá nejvýše 200 klasifikačních pokusů denně v UTC a povolí jeden souběžný požadavek za projekt. Při vyčerpání limitu nebo nedostupnosti modelu zprávy zůstanou ve frontě. Odpojení vlastního přístupu vyžaduje novou explicitní volbu modelu v projektu. Před přijetím externích dat proveďte zkoušku HTTPS, izolace účtů, obnovy a výmazu v cílové instalaci.

## Předplatné

Kód podporuje samostatné předplatné Stripe pro každý projekt včetně hostovaného Checkoutu, zákaznického portálu a aktualizace stavu z podepsaných webhooků. Ověření skutečné testovací platby je odložené do přípravy Stripe sandboxu provozovatele.

Pro ověření nakonfigurujte v jednom Stripe sandboxu opakovanou měsíční cenu, omezený serverový klíč, zákaznický portál a podpisový klíč webhooku. Nastavení patří do backendu podle `.env.example`. Webhook vede na `POST /api/billing/webhook`. V lokální instalaci nasměrujte události nástrojem Stripe CLI přes API port:

- `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`
- `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
- `invoice.paid`, `invoice.payment_failed`
- `charge.dispute.created`, `charge.refunded`, `radar.early_fraud_warning.created`

Bez konfigurace UI zobrazuje stav bez ceny a bez pokusu o platbu. Před produkčním zapnutím je nutné nastavit skutečnou cenu, veřejnou HTTPS adresu přes `PUBLIC_APP_URL` a daňová pravidla.

## Ověření

Základní kontrola zahrnuje formátování, lint, typy, testy a produkční build.

```sh
docker compose --env-file .env.example run --rm --no-deps --build checks
```

Databázové, runtime a Chromium scénáře spusťte v samostatném Compose projektu s vlastní databází. Spuštění testovací instance vyžaduje volné porty 19100 a 19101.

```sh
docker compose --env-file .env.example -p talkwarden-check up --build --wait
docker compose --env-file .env.example -p talkwarden-check run --rm -e INTEGRATION_TESTS=1 checks bun test
docker compose --env-file .env.example -p talkwarden-check run --rm checks bun tests/runtime.ts
sh tests/run-browser.sh --env-file .env.example -p talkwarden-check
docker compose --env-file .env.example -p talkwarden-check down
```

Chromium používá syntetické zprávy a samostatný testovací účet vytvořený skriptem `tests/browser-fixture.ts`. Živý Telegram a platby ve Stripe vyžadují samostatné ověření.

<details>
<summary>Dřívější ověření lokálního pilota</summary>

Ověření z 23. 11. 2026 v oddělené instanci zahrnulo produkční build, 75 testů s databází, 7 scénářů běžícího workeru a 10 scénářů v Chromium. Zkouška převodu ze starého schématu ověřila archivaci ukázek, obnovu správce a zachování živých zpráv, nastavení modelu i vlastních pravidel. Stripe scénáře použily skutečné ověření podpisu a simulované odpovědi poskytovatele.

Po doplnění fronty a ruční obnovy prošel produkční build, 81 testů s databází, 7 scénářů běžícího workeru a 11 scénářů v Chromium. Testy pokryly souběžné opakování jedné klasifikace, zamezení automatického zásahu při tomto opakování a zápis ručního zjištění do auditu.

Čištění hlavního demo prostoru odstranilo 47 ukázkových zpráv, dva ukázkové zdroje a čtyři ukázkové sady pravidel. Databázová kontrola potvrdila zachování účtu, čtyř skutečných Telegram zpráv a aktivního pravidla pilota. Na oddělené kopii prošel převod místního přihlášení i kontrola čisté instalace bez výchozího účtu.

Verze se slepým benchmarkem, projektovým modelem a retencí prošla produkčním buildem, 90 testy s databází, 7 scénáři běžícího workeru a 12 Chromium scénáři. Testy modelu používají izolovaný transport. V reálném pilotu proběhla migrace databáze a výměna API a dashboardu. Přihlašovací záznam, zdroj, zprávy, fronta, pravidla a konfigurace modelu odpovídaly hodnotám před migrací.

</details>

## Provoz dat

Zálohujte databázi společně se šifrovacím klíčem. Bez klíče nelze obnovit spojení Telegramu. Databáze, klíč a přihlášení Codex jsou v samostatných Compose volumes. Pro zastavení použijte `docker compose stop`.

Před přechodem ověřte obnovu zálohy v odděleném Compose projektu. Pro zkoušku migrace spusťte jen PostgreSQL a jednorázové migrační a ověřovací kontejnery. Odlišná síť bez přístupu k poskytovatelům umožní ověřit převod dat a správce lokálně.

Při aktualizaci nejprve ponechte zastavený worker a zkontrolujte přihlášení správce, historii projektu i čekající nebo nejasné zásahy. Před spuštěním jediného polleru nastavte pilot do sledování. Při návratu použijte původní obrazy a obnovte databázi před migrací v odděleném prostředí. Finální záloha pilota byla do takového prostředí plně obnovena a její obsah odpovídal stavu před migrací. Případné skutečné zásahy od doby zálohy nejprve porovnejte se stavem v Telegramu.

Na oddělené kopii pilotní databáze migrace zachovala čtyři živé zprávy a jejich úlohy, jeden zdroj, osm verzí pravidel, model a 174 existujících auditních záznamů. Prošla kontrola dešifrování tokenu pomocí původního klíče připojeného jen pro čtení, obnova správce a druhé spuštění migrace.

Pro retenci předem zaznamenejte dohodnutý rozsah a mezní datum v UTC. Příkaz `docker compose run --rm --no-deps -T migrate bun run project-data:purge` čte JSON ze standardního vstupu. V režimu `retention` použijte `projectId` a `olderThan`. Režim `offboard` vyžaduje pouze `projectId` a kromě obsahu archivuje zdroje a odstraní projektové klíče. Nejdřív spusťte náhled. Pro potvrzené provedení zastavte API a worker, zachovejte zálohu, nastavte `apply` na `true` a zopakujte stejný vstup. Záznamy s nejasným výsledkem zásahu blokují výmaz do ručního ověření. Po obnově ze starší zálohy aplikujte schválené výmazy před startem workeru a zkontrolujte checkpoint Telegramu.

## Dokumentace

- [Mapa aplikací a balíčků](docs/engineering/package-boundaries.md)
- [Pokyny ke kódu](docs/engineering/code-guidelines.md)
- [Historie implementace a ověření](docs/plans/14-implementace-a-overeni.md)
- [Historie Telegram pilota](docs/plans/15-codex-oprava-a-vyber-modelu.md)
