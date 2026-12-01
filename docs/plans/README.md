# TalkWarden — plánovací dokumentace

Stav k **11. 11. 2026**. **Uživatel zvolil název TalkWarden.** Dokumenty obsahují rešerši, návrhy a předávací prompt pro autonomní implementaci prototypu; aplikace zatím není implementovaná. Složka projektu byla při zahájení prázdná, bez manifestů i Git repozitáře. Technologický seznam ze zadání je požadovaný budoucí stack. Starší označení „Moderátor“ v dokumentech znamená tentýž produkt.

**Další krok:** [13 — Prompt pro implementaci TalkWarden](13-prompt-prototyp-talkwarden.md). Uživatel požaduje efektivní práci se subagenty a všechny lokální služby v Docker Compose s vysokými porty. Prompt stanovuje výchozí rozsah 19100–19199 a vazbu na 127.0.0.1. [12 — Název a předběžná kontrola](12-nazev-a-predbezna-kontrola.md) obsahuje výběr TalkWarden a historii brainstormingu. Doména nebyla zakoupena a ochranné známky nebyly právně prověřeny.

## Co chceme postavit

Český SaaS pro moderaci komentářů, zpráv a příspěvků ve vlastních nebo spravovaných komunitách. Cíl zahrnuje Telegram, Discord, Facebook, Instagram, WhatsApp, Reddit a další dostupné platformy. Zákazník připojí zdroj, vybere pravidla a míru autonomie. Systém vyhodnotí obsah a provede pouze podporovaný a povolený zásah; možnost obnovy závisí na platformě. Přehledy a schvalování budou dostupné v dashboardu a přes notifikační kanály.

**Rozšíření zadání 11. 11. 2026:** agentní/workflow jádro bude Mastra. Architektura má od začátku umožnit vlastní MIT core a proprietární frontend/SaaS; licenční rozdělení je zatím pracovní návrh před vydáním, nikoliv již udělená licence.

**Sandbox:** po původní preferenci microsandboxu uživatel zdůraznil výhodu hotového Mastra adaptéru pro E2B. Aktuální doporučení je nejprve ověřit E2B přes `@mastra/e2b`; microsandbox zůstává alternativou. Finální provider ani cloudový nákup nejsou rozhodnuté. Produkční použití podmiňuje spike S1; samotný výběr runtime neprokazuje bezpečnost ani odolnost proti prompt injection.

## Dokumenty

| Dokument | Obsah |
|---|---|
| [01 — Produkt a rozsah](01-produkt-a-rozsah.md) | Uživatelé, MVP, režimy moderace, audit, hranice produktu |
| [02 — Meta a další integrace](02-proveditelnost-integraci.md) | Pages versus profil a skupiny, oprávnění, ověřovací experimenty, Telegram a AI |
| [03 — Architektura](03-architektura.md) | Požadovaný stack, FE/API/worker, tenancy, model dat, bezpečnost a provoz |
| [04 — Vzhled a UX](04-design-a-ux.md) | xsnyrch design, zvolená paleta, centrální vzhled, obrazovky |
| [05 — Rešerše konkurence](05-konkurence.md) | Funkce, omezení, ceny, jazyky, data a vlastní provoz |
| [06 — Roadmapa](06-roadmapa.md) | Fáze, závislosti, akceptační podmínky, pilot a priority |
| [07 — Ekonomika, rozhodnutí a ideje](07-ekonomika-rozhodnuti-a-ideje.md) | Náklady, hypotézy tarifů, rizika, otevřené otázky, názvy a další nápady |
| [08 — Platformy a konektory](08-platformy-a-konektory.md) | Matice 10 hlavních platforem, další kandidáti, rozdíly akcí a pořadí ověřování |
| [09 — MIT core a licence](09-open-core-a-licence.md) | Veřejné/proprietární balíčky, samostatný runner, licence Mastra a distribuční hranice |
| [10 — Mastra](10-mastra-agentni-jadro.md) | Agent, workflow, Bun/Elysia integrace, persistence, schvalování a technický spike |
| [11 — Sandbox](11-sandbox-microsandbox-e2b.md) | Microsandbox versus E2B, použití s Mastra, izolace, licence, provoz a spike S1 |

## Klíčové závěry rešerše

1. **Cíl je více platforem, každá s vlastními schopnostmi.** Doporučená první vlna ověřování: Telegram, Discord a Facebook Pages; implementovat postupně. „Vlastní zeď“ může znamenat osobní profil nebo stránku; tyto objekty nelze zaměňovat. Viz [matice](08-platformy-a-konektory.md).
2. **Skupiny jsou aktuálně blokovaný požadavek.** Původní Groups API skončilo 22. 4. 2024. Ukončení potvrzují provozovatelé vlastních integrací [Sprinklr](https://www.sprinklr.com/help/articles/getting-started-facebook/meta-deprecates-facebook-groups-api/66229eb25f9dd9599d632712) a [Zapier](https://help.zapier.com/hc/en-us/articles/23970212345357-App-update-Facebook-Groups-app-removal). Přímá Meta dokumentace při této rešerši vracela HTTP 429. Novou použitelnou oficiální cestu jsme neověřili.
3. **Nejdříve doložit přístup třetích zákazníků a konkrétní platformní akce.** U Pages jde například o hide/unhide; jiné konektory mají jinou sémantiku. Pouhý test s účtem vývojáře není důkazem připravenosti veřejného SaaS.
4. **AI nemá dostat Meta token ani možnost vykonat zásah.** Vyhodnocení a vykonání akce budou oddělené. Sandbox sám nezaručuje odolnost proti prompt injection.
5. **Cena „500 Kč za asistenta + 500 Kč za server“ není ověřený rozpočet SaaS.** Návrh počítá s modelovým API a měřením spotřeby; [OpenAI rozlišuje přihlášení předplatným a API účtování](https://learn.chatgpt.com/docs/auth).
6. **Trh už existuje.** [CommentGuard](https://commentguard.io/pricing/) má vstupní tarif 29 USD/měsíc. Diferenciace je hypotéza: čeština, vysvětlitelnost konkrétního porušení pravidla, pohodlná kontrola a vratné akce. Neprohlašujeme tyto funkce za unikátní bez testů konkurence.

## Zadané a navržené

- **Zadáno:** TypeScript, Bun, Elysia, PostgreSQL, Drizzle, Zod, Vue 3, Pinia, Vue Router, Vite, Tailwind CSS 4, Eden Treaty a **Mastra**; rozšiřitelné platformní konektory; jednoduchý FE a backend; centrální vzhled xsnyrch. Dosud vznikla pouze dokumentace v `docs/plans`; implementaci prototypu zadává samostatný prompt 13 pro dalšího agenta.
- **Výslovně zvolená paleta:** Signal Orange / Ink / Warm Paper.
- **Doporučení k potvrzení před vývojem:** pořadí první vlny, vlastní MIT core/proprietární SaaS, samostatný worker, autonomie po typech akcí; nevratné akce výchozí se schválením. Telegram je zdroj i samostatný oznamovací kanál.
- **Neověřeno živě:** konektory, produkční schválení, komerční Reddit/WhatsApp přístup, Mastra runtime kombinace, kvalita češtiny, skutečné náklady a konkurence po přihlášení. Žádné licence projektu nebyly vydány ani balíčky publikovány.

V dalších dokumentech znamená „návrh“ naše produktové rozhodnutí, „doloženo“ veřejný zdroj a „ověřit“ nesplněnou podmínku. Rešerše neobsahuje testování placených účtů ani kontaktování dodavatelů. Ceny se mohou měnit a nejsou nabídkou dodavatele.
