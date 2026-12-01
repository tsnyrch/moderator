# Platformy a kontrakt konektorů

Aktualizace: **11. 11. 2026**, podle rozšířeného zadání. Cílem je moderace všech technicky a smluvně dostupných platforem, ne pouze Facebooku. První vlna implementace je níže uvedený návrh pořadí, nikoliv omezení produktové vize.

## Jak číst stav podpory

**Doložená dokumentace není otestovaná integrace.** Žádný konektor zatím neexistuje. Dostupnost vždy závisí na typu prostoru, oprávnění zákazníka, schválení aplikace a podmínkách komerční služby. U každého zdroje se samostatně ověří čtení, akce, historie a právo předat obsah modelovému poskytovateli.

Nezaměňovat moderování vlastního prostoru s monitoringem celé platformy. Komunitní zpráva, komentář pod příspěvkem, privátní business konverzace a obsah publikovaný samotným vlastníkem mají odlišná pravidla.

## Matice hlavních platforem

| Platforma a prostor | Přístup k obsahu | Kandidátní moderátorské akce | Omezení a stav | Vlna |
|---|---|---|---|---|
| **Telegram — skupina/superskupina, diskuse u kanálu** | Bot updates; role a privacy mode ovlivňují viditelnost | Smazat zprávu, omezit nebo zakázat člena podle práv | Dokumentace dostupná. Smazání zprávy není vratné hide; běžný `deleteMessage` má limit stáří 48 h. Komentáře kanálu řešit jako napojenou diskusi. Bot není univerzální archiv celé historie [T1, T2] | A |
| **Discord — server, kanály, vlákna** | Gateway události, REST historie dle oprávnění | Smazat zprávu, timeout, kick/ban dle role | Dokumentace dostupná. Obsah vyžaduje odpovídající intents, včetně privilegovaného `MESSAGE_CONTENT`; produkční review podle aktuálních pravidel. Role hierarchy a oprávnění se kontrolují při každé akci. Nativní obnova smazané zprávy se neslibuje [D1–D3] | A |
| **Facebook Pages** | Graph API, webhooky a kontrolní dočítání | Hide/unhide a další akce pouze po ověření | Zachovává se detailní Meta spike z [02](02-proveditelnost-integraci.md). Osobní profil, skupina a Page jsou různé cíle; produkční schválení není doložené | A |
| **Instagram — podporované profesionální účty** | Oficiální Instagram API podle login flow | Moderace komentářů v rozsahu zvoleného API | Facebook Login a Instagram Login ověřit odděleně; neslibovat spotřebitelské účty ani univerzální ban. Čtení DMs je samostatný use case, není automaticky zahrnuto [I1] | B |
| **YouTube — komentáře vlastního kanálu/videí** | Data API, seznamy vláken a odpovědí; kvóty | `setModerationStatus`, případně `banAuthor` ve vazbě na `rejected` | Dokumentace dostupná. `heldForReview`, `published` a `rejected` nejsou obecné hide/unhide. Dokumentace uvádí, že rejected komentář nelze změnit na published; obnovu proto neslibovat. Mazání cizího komentáře a moderátorské odmítnutí nejsou stejná metoda [Y1] | B |
| **Reddit — spravovaný subreddit** | Preferovat aktuální Devvit cestu; přístup podléhá schválení | Remove/approve, lock a další doložené mod operace | **Komerční přístup je podmínka**, nejen OAuth moderátora. Vyžaduje souhlas/smluvní režim Redditu a ověření externí AI inference. Aktuálně probíhá změna přístupu public Data API; nedesignovat nový konektor pouze na staré OAuth API [R1–R4] | B, podmíněná |
| **WhatsApp — Business Platform a případně Groups API** | Cloud API pro business komunikaci; groups řešit samostatně | Třídění příchozích business zpráv, eskalace; skutečné zásahy ve skupině zatím neověřeny | **Výzkumná integrace.** Cloud API není přístup k libovolným osobním chatům. Aktuální Groups dokumentace nebyla dostupná (429); nelze potvrdit způsobilost účtu, skupinové limity ani mazání cizích zpráv. Neslibujeme ani plošnou podporu, ani kategorické „WhatsApp skupiny nejdou“ [W1, W2] | B/C podle ověření |
| **Twitch — chat vlastního/spravovaného kanálu** | EventSub a chat API | Delete message, timeout/ban podle scopes | Dokumentace dostupná, vyžaduje oprávněného broadcastera/moderátora. Chat potřebuje nízkou latenci, nikoliv hodinové procházení; historický backfill neslibovat. Mazání není vratné hide [TW1] | B |
| **Matrix — místnosti s oprávněným botem** | Client-server sync a členství | Redaction, kick/ban podle power levels | Dokumentace dostupná. Redaction je nevratná; E2EE vyžaduje autorizovaného klienta s klíči, nikoliv přístup k plaintextu pouze z role správce. První experiment může být nešifrovaná testovací místnost [M1] | C |
| **Slack — oprávněné workspace/kanály** | Události a historie podle scopes a dostupného API | Primárně kontrola/oznámení; destruktivní zásahy podle konkrétní autorizace | Běžný bot token přes `chat.delete` smaže pouze vlastní zprávy. Nelze slibovat univerzální mazání zpráv členů. Slack může nejdřív sloužit jako oznamovací/schvalovací kanál [S1] | C |

Vlny A/B/C jsou doporučení priorit. V A nejprve jeden funkční konektor a následně druhý s odlišnou sémantikou; netvořit deset prázdných integrací najednou. Telegram má dvě nezávislé role: **moderovaný zdroj** a **notifikační/schvalovací kanál**. Jedna role automaticky neuděluje oprávnění pro druhou.

## Další kandidáti

| Platforma | Co prověřit před zařazením | Zdroj / míra ověření |
|---|---|---|
| X | Skrytí odpovědí na vlastní příspěvky, rozsah čtení a cenu/kvótu komerčního API | [Oficiální Hide Replies](https://docs.x.com/x-api/posts/hide-replies/introduction); nejde o obecné mazání cizího obsahu |
| LinkedIn | Komentáře spravovaných organizací, schválení Community Management API a dostupné akce podle oprávnění | [Comments API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/comments-api); konkrétní use case neotestován |
| TikTok | Rozlišit obecné developer API, business/partner přístup a reklamy; doložit čtení i akce pro komerční moderaci | [Oficiální developer nabídka](https://developers.tiktok.com/); z obecného katalogu nebyl náš rozsah doložen |
| Bluesky / AT Protocol | Labeling, thread moderation a vlastnictví záznamů; kdo skutečně uvidí účinek zásahu | [Moderation guide](https://docs.bsky.app/docs/advanced-guides/moderation) se přesměroval na nečitelnou stránku; současné schopnosti zůstávají neověřené |
| Mastodon / Fediverse | Rozdíl mezi vlastníkem účtu a administrátorem instance, instance-specific pravidla a API | Výzkumný backlog bez tvrzení o hotové podpoře |
| Microsoft Teams | Graph/bot/RSC oprávnění, tenantový souhlas a oprávnění odstraňovat cizí zprávy | Výzkumný backlog; přítomnost bota neznamená moderátorská práva |
| Vlastní web, Discourse a další komunitní systémy | Přímý webhook/API, role, vratnost a import historie | Samostatný produktový segment s potenciálně větší kontrolou nad akcemi; API zatím nezkoumáno |

## Společný doménový model

Základní entita bude `ContentItem`, nikoliv Facebook `Comment`. Typy: `comment`, `message`, `post`; scope: `source`, `channel/room`, `thread`, `parent`. Vnější ID je string se scope provider + connection + zdroj. Telegram chat ID, Discord snowflake a Slack timestamp se nesmí převádět na nepřesné JavaScript číslo.

Komentář, zpráva i příspěvek sdílejí revize textu, vyhodnocení, audit a návrh akce. Nativní metadata zůstávají rozšířením adaptéru. Autor je identifikován pouze ve scope platformy/zdroje; identity lidí se automaticky nespojují napříč sítěmi.

Konektor poskytne kontrakt pro:

- Ověření spojení a aktuálních oprávnění, seznam dostupných zdrojů.
- Příjem událostí a případný backfill se checkpointem; výslovnou informaci, že backfill chybí.
- Normalizaci vytvoření/editace/smazání obsahu a změn členství/rolí.
- Seznam schopností pro daný zdroj i položku, vykonání explicitní akce a ověření výsledku, pokud API stav zpřístupní.
- Revokaci spojení, rate limits, retry hint, retenční a obsahová omezení.

Capabilities nemají být pouze `supportsModeration: true`. Minimálně rozlišit `read`, `backfill`, `hide`, `unhide`, `remove`, `approve`, `delete`, `restrict/timeout`, `ban`, `unban`, `report`, `reply` a ruční odkaz. Každá akce nese scope, potřebná práva, deadline, vratnost `reversible / irreversible / unknown`, podmínky a datum ověření. Chybějící nebo neznámá capability znamená odmítnutí vykonání, nikoliv automatický fallback na smazání.

**Přepsání staršího předpokladu:** ne všechny zásahy lze vrátit. Režim autonomie je nastavitelný po akci. Výchozí `delete`, `redact`, nevratné `reject` a `ban` vyžadují konkrétní souhlas; zákazník může později výslovně povolit automatické provádění pro konkrétní zdroj a pravidla. Zapnutí „automaticky skrývat“ nepovoluje automatické mazání. Přeposlání archivované citace není obnova původní zprávy.

## Akceptace každého konektoru

1. Doložený typ účtu/prostoru a použitelný komerční přístup; pravidla pro odeslání obsahu AI poskytovateli.
2. Instalace oprávněným zákazníkem, scope přesně pro jeho zdroj; revokace a odebrání role.
3. Čtení nového obsahu, editace, deduplikace a restart; backfill nebo zobrazená mezera v historii.
4. Úspěšná akce na vlastním testovacím obsahu a ověření dopadu z relevantních rolí.
5. Pokus o nepodporovanou akci, starý obsah, zásah po odebrání práv a změna capability během čekání na schválení.
6. Pro vratné akce doložená obnova, pro nevratné akce pravdivé UX bez tlačítka slibujícího obnovu.
7. Test kvót, špičky, retry, neznámého výsledku a tenantové izolace; identifikovaná provozní cena.

Mastra channel integrace nebo obecný HTTP nástroj sám tuto certifikaci nenahrazuje. UI ukazuje stav `výzkum`, `experiment`, `pilot`, `podporováno`, `pozastaveno`; instalace knihovny není důkaz stavu „podporováno“.

## Primární zdroje

- T1: [Telegram Bots FAQ — viditelnost zpráv a privacy mode](https://core.telegram.org/bots/faq).
- T2: [Telegram Bot API — deleteMessage, restrictChatMember, banChatMember](https://core.telegram.org/bots/api). Přesná práva a výjimky znovu ověřit pro cílový typ chatu; obvyklý bot nevidí zprávy ostatních botů podle FAQ.
- D1: [Discord Gateway a privilegované intents](https://docs.discord.com/developers/events/gateway).
- D2: [Discord Message resource](https://docs.discord.com/developers/resources/message#delete-message).
- D3: [Discord Guild resource](https://docs.discord.com/developers/resources/guild#modify-guild-member).
- I1: [Meta Instagram API, oficiální Postman kolekce](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api?entity=request-23987686-894be833-d0b6-4877-859e-c61ae6474d64); širší login-flow spike viz 02.
- Y1: [YouTube comments.setModerationStatus](https://developers.google.com/youtube/v3/docs/comments/setModerationStatus).
- R1: [Reddit — Developer Platform, komerční přístup a podmínky](https://support.reddithelp.com/hc/en-us/articles/14945211791892-Developer-Platform-Accessing-Reddit-Data).
- R2: [Reddit Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/16471395473812-Moderation-Bots-Tooling).
- R3: [Devvit Comment — remove/approve a další metody](https://developers.reddit.com/docs/api/redditapi/models/classes/Comment).
- R4: [Reddit changelog 10. 11. 2026](https://support.reddithelp.com/hc/en-us/articles/55472297340308-Changelog-November-10-2026): uvádí začátek odebírání přístupu neregistrovaným/nekomunikujícím aplikacím 12. 1. 2027 a konec zbývajícího public API přístupu v březnu 2027. Ověřit pro konkrétní komerční dohodu; nevykládat jako konec všech Reddit integrací.
- W1: [Oficiální WhatsApp Cloud API kolekce](https://www.postman.com/meta/whatsapp-business-platform/collection/wlk6lh4/whatsapp-cloud-api).
- W2: [Meta WhatsApp Groups dokumentace](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups) a [reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/reference): při načítání HTTP 429, **aktuální parametry nebyly ověřeny**.
- TW1: [Twitch Chat Moderation](https://dev.twitch.tv/docs/chat/moderation).
- M1: [Matrix Client-Server API — redactions a oprávnění místnosti](https://spec.matrix.org/latest/client-server-api/#redactions).
- S1: [Slack chat.delete — hranice bot tokenu](https://docs.slack.dev/reference/methods/chat.delete/).
