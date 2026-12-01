# Proveditelnost integrací

Rešerše: 11. 11. 2026. Žádný účet ani token nebyl připojen. Jde o průzkum veřejných zdrojů, nikoliv úspěšný API test.

Tento dokument zachovává detail Meta spike a notifikací z původního zadání. **Aktuální celkový rozsah a pořadí platforem určuje [08 — Platformy a konektory](08-platformy-a-konektory.md)**; nejde již o produkt omezený na Facebook. Mastra je zvolená agentní vrstva, viz [10](10-mastra-agentni-jadro.md).

## Facebook: tři různé cíle

| Cíl | Stav pro plán | Co doložit před příslibem zákazníkům |
|---|---|---|
| Facebook Page — organické příspěvky, komentáře a odpovědi | Doporučený MVP cíl, technický spike nutný | OAuth zákazníka, čtení, stránkování, hide/unhide, doručování a obnova výpadků |
| Osobní profil / profesionální režim profilu | Neověřené, mimo MVP | Aktuální oficiální API pro čtení i moderování komentářů na tomto typu objektu; nezaměnit za Page |
| Facebook Group | Blokováno dostupností API | Nová oficiální podporovaná cesta; staré návody s Groups API nestačí |
| Reklamní a nepublikované příspěvky Page | Následné rozšíření | Dohledání všech relevantních příspěvků a komentářů, přístup k reklamním účtům a potřebná oprávnění |
| Blokace autora na Page | Samostatně neověřeno | Aktuální endpoint a typ autora, scope, správný rozsah zákazu a možnost odvolání |
| Instagram | Pozdější integrace | Zvolený login flow, typ podporovaného účtu, oprávnění a omezení každé akce |

### Co je doloženo a co ne

[Sprinklr popisuje ukončení své podpory skupin](https://www.sprinklr.com/help/articles/getting-started-facebook/meta-deprecates-facebook-groups-api/66229eb25f9dd9599d632712) včetně práce s příspěvky a komentáři od 22. 4. 2024. [Zapier oznámil ukončení vlastní Groups integrace](https://help.zapier.com/hc/en-us/articles/23970212345357-App-update-Facebook-Groups-app-removal). Jsou to přímá svědectví poskytovatelů jejich integrací; nenahrazují aktuální specifikaci Meta API.

Oficiální [oznámení Meta v19](https://developers.facebook.com/blog/post/2024/01/23/introducing-facebook-graph-and-marketing-api-v19/) a [changelog](https://developers.facebook.com/docs/graph-api/changelog/version19.0/) při ověřování vracely HTTP 429. Závěr pro plán: skupiny neslibovat; před realizací znovu ověřit oficiální stav. Neplánujeme obejít omezení scrapingem, přebíráním cookies nebo automatizací zákazníkova osobního prohlížeče.

Oficiální [Meta kolekce na Postmanu](https://www.postman.com/meta/facebook/request/bqfxwbp/get-access-tokens-of-pages-you-manage) dokládá získání spravovaných Pages a jejich tokenů přes `/me/accounts`. To samo nedokládá oprávnění k moderaci. Funkce na trhu ([CommentGuard](https://commentguard.io/), [NapoleonCat](https://napoleoncat.com/features/auto-moderation/)) podporují obchodní smysl ověření Pages, ale nejsou technickou zárukou pro naši aplikaci.

## Oprávnění: pracovní checklist pro spike

Následující scope jsou **kandidáti k ověření**, nikoliv potvrzený minimální seznam pro aktuální verzi Graph API:

| Kandidát | Předpokládaný účel |
|---|---|
| `pages_show_list` | Výběr spravovaných Pages |
| `pages_read_engagement` | Čtení obsahu a interakcí Page |
| `pages_read_user_content` | Uživatelský obsah a komentáře, pokud jej vyžaduje daný endpoint |
| `pages_manage_engagement` | Zásahy do komentářů |
| `pages_manage_metadata` | Přihlášení Page k webhookům |

Zkontrolovat také úkol/roli uživatele na Page, cílové assety udělené při OAuth a přístupovou úroveň aplikace. `ads_read` a další reklamní oprávnění řešit jen pro skutečně požadovanou podporu reklam. Nevyžadovat plošně širší scopes „pro jistotu“.

Zdroje k opětovnému ověření: [permissions reference](https://developers.facebook.com/docs/permissions/), [Comment reference](https://developers.facebook.com/docs/graph-api/reference/comment/), [Pages webhooks](https://developers.facebook.com/docs/pages-api/webhooks-for-pages/). Všechny tři během rešerše vracely HTTP 429, proto zde neprohlašujeme přesné endpointy, scopes ani jejich současné review podmínky za ověřené.

## Experiment M0: důkaz proveditelnosti

Vlastník: budoucí technický správce projektu. Bez tohoto důkazu nezačínat placený slib automatické moderace.

1. Založit testovací Meta aplikaci a určit podporovanou verzi Graph API. Zapsat review a případné business verification požadavky pro daný use case.
2. Na řízené Page načíst příspěvky, komentáře i odpovědi včetně pagination, editací, chybějícího autora a smazaného obsahu.
3. Na vlastním testovacím komentáři doložit čtení → skrytí → ověření stavu → obnovení → ověření stavu. Prohlédnout skutečnou viditelnost z relevantních rolí; hide není synonymem delete a neslibuje úplné odstranění pro všechny diváky.
4. Ověřit přijetí nového komentáře přes webhook, podpis, duplikát, editaci a výpadek. Potom ověřit dočtení přes polling se stránkováním.
5. Doložit chování při odebrání práv, odpojení integrace, vypršení/neplatnosti tokenu, rate limitu a nedostupnosti komentáře.
6. Po splnění review podmínek připojit oprávněného testovacího zákazníka mimo role vývojáře aplikace. Ověřit oddělení dvou organizací.
7. Samostatně rozhodnout o API blokaci autora. Pokud nelze doložit, ponechat pouze doporučení a ruční nativní krok.
8. Výsledky zapsat s datem, verzí API, typem assetu, sadou oprávnění a sanitizovaným důkazem. Neukládat tokeny ani celé citlivé requesty.

Výsledek `go`: doložené Pages read/hide/unhide, proces získání produkčních práv a připojení zákazníka mimo vývojový účet. Výsledek `no-go`: nabídnout zatím read-only/ruční službu jen tehdy, když i ta má legální a technicky podporovaný přístup k obsahu. Nepřekrýt nefunkční integraci hezkým dashboardem.

## Synchronizace

Návrh: webhook jako rychlý signál a pravidelné kontrolní dočítání pro dorovnání mezer. Při MVP lze začít pollingem, pokud spike doloží únosné limity. Interval uživatele například 15/30/60 minut; minimální interval se rozhodne podle naměřené kvóty, nikoliv marketingově.

Checkpoint se posune až po trvalém uložení celé zpracované dávky. Ukládat externí ID, verzi obsahu a deduplikaci; čas příspěvku sám nestačí, protože komentáře přibývají i pod starými příspěvky. Produkt musí popsat okno historického dohledávání a případná omezení úplnosti. Pravidelné dotazy potřebují vlastní plánovač a frontu, nikoliv otevřený browser zákazníka.

## Telegram jako notifikační a schvalovací kanál

Moderování Telegram skupin/superskupin je samostatný konektor popsaný v [08](08-platformy-a-konektory.md). Níže uvedené párování příjemce notifikací samo neuděluje oprávnění moderovat jeho skupinu.

[Telegram Bot API](https://core.telegram.org/bots/api) nabízí zprávy, callbacky tlačítek a webhooky. Návrh nad tím: jeden provozovaný bot s bezpečným párováním organizace je jednodušší onboarding; vlastní bot token zákazníka přidat jako pokročilou možnost. Obě možnosti jsou návrhy, v projektu neexistují.

Výchozí zpráva obsahuje počty, stručný důvod a odkaz do přihlášeného dashboardu. Přesné citace lze zapnout vědomě; data tím opouštějí náš hosting. Telegram nepovažovat za EU archiv osobních údajů ani za end-to-end šifrované úložiště botových konverzací.

Schvalování tlačítkem musí ověřit organizaci, spárované Telegram user ID a aktuální roli. Pouhé členství ve skupinovém chatu nestačí. Callback nese neprůhledný jednorázový identifikátor s expirací; server kontroluje verzi komentáře a pravidel. Opakované stisknutí nebo stará zpráva nesmí vytvořit další zásah. Přesná implementace callbacku, webhook secretu, limitů délky a dělení zpráv bude ověřena při integraci.

Denní přehled vytvářet po organizaci a jejím časovém pásmu, včetně přechodu letní/zimní čas. Při nedostupnosti Telegramu se nesmí ztratit audit ani čekající rozhodnutí.

## Modely, Codex a Claude Code

Pro SaaS navrhujeme poskytovatelské API s účtováním spotřeby. Codex/Claude Code mohou pomáhat při vývoji nebo být pozdější volitelný klient přes MCP; zákazník nemusí provozovat CLI ani sdílet session svého předplatného.

[Oficiální dokumentace autentizace OpenAI](https://learn.chatgpt.com/docs/auth) rozlišuje předplatné a API key, u kterého se uplatňují API sazby. [API ceník](https://developers.openai.com/api/docs/pricing) účtuje podle modelu a spotřeby. Částka z citovaného příběhu tedy není podklad pro náš měsíční náklad. Konkrétní model, podporu požadované oblasti zpracování dat a podmínky poskytovatele rozhodnout až po kvalitativním a cenovém benchmarku.

Klasifikátor nesmí mít shell, browser, MCP nástroje, Meta/Telegram tokeny ani přístup do databáze zákazníků. Vrací pouze validovaný návrh. Síťový přístup pracovníka pro vyhodnocení omezit na vybraného poskytovatele; modelový výstup nikdy nevykonávat jako kód. Samostatný proces s omezenými právy pomáhá, ale semantickou prompt injection neodstraní.

## Další platformy

Rozsah byl rozšířen na Telegram, Discord, Facebook, Instagram, WhatsApp, Reddit a další proveditelné sítě. Pořadí, podmínky a dostupné akce jsou v [08](08-platformy-a-konektory.md). Pro Instagram [oficiální Meta kolekce](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-894be833-d0b6-4877-859e-c61ae6474d64) u varianty Facebook Login popisuje profesionální účty, vazbu na Page a omezení spotřebitelských účtů. Před realizací porovnat s Instagram Login; nepřenášet mezi flow automaticky scopes ani požadavky.
