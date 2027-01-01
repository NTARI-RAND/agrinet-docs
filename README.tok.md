# ma lipu

> **toki lili pi lipu ni:** lipu ni li lipu pi kulupu, li tan nasin NTARI "P2-002". lipu suli li lipu Inli "README.md" (tenpo pi 2026-12-31). ilo sona li pali e lipu ni; kulupu li wile lukin e ona kepeken nasin "P2-002" kipisi "3.1".
>
> **Note:** This is a community rendering under NTARI policy P2-002. The authoritative document is the English original README.md (snapshot 2026-12-31). Machine-assisted draft pending community review per P2-002 section 3.1.
>
> sina lukin e pakala lon toki ni la o pona e ona: o pali e "fork" lon
> <https://github.com/NTARI-RAND/agrinet-docs>, o pana e "pull request". pana sina
> li pona tawa mi mute.

jan li pali e ma lipu ni (website) kepeken [ilo Docusaurus](https://docusaurus.io/). ilo ni li ilo sin pi pali ma lipu pi ante ala (static website generator).

## o pana e ilo

```bash
yarn
```

## pali lon ilo sina

```bash
yarn start
```

toki wawa ni li open e ilo pana pi pali ilo (development server) lon ilo sina, li open e lupa pi ilo lukin (browser). ante mute li kama lon lukin lon tenpo sama; sina wile ala open sin e ilo pana.

## o pali e ma lipu

```bash
yarn build
```

toki wawa ni li pali e lipu pi ante ala lon poki `build`. ilo pana ale pi lipu pi ante ala li ken pana e ona.

## o pana e ma lipu tawa kulupu ilo

kepeken nasin SSH:

```bash
USE_SSH=true yarn deploy
```

kepeken ala nasin SSH:

```bash
GIT_USER=<Your GitHub username> yarn deploy
```

sina kepeken ilo GitHub Pages tawa pana pi ma lipu la toki wawa ni li nasin pona: ona li pali e ma lipu, li pana e ona tawa linja `gh-pages`.

## nasin pi ilo alasa

ma lipu li jo e ilo alasa insa pi lipu sona (local documentation search). ilo ni li wile ala e ilo ante pi ma ante. tan ni la pali lon ilo sina en pana pi lukin taso (preview deployments) li jo e linja alasa pi pali pona lon tenpo ale. sona open lon pi ilo Algolia DocSearch li lon la mi mute li ante tawa ilo Algolia; ilo li pali e ni tan ona sama. tenpo ni la jan li pana e nasin pi ilo Ask AI lon poka ante. tan ni la sina ken open e ilo alasa Algolia kepeken ala ilo Ask AI, anu e ilo Ask AI kepeken ala ilo alasa Algolia. ni li kama tan sona open pi pana sina. lukin pi ilo Algolia li kepeken nena sike (pill trigger); kon pi nena ni li tan ma lipu React.dev. nena ni li jo e sitelen lili (badge) pi ilo Ask AI taso. tan ni la jan lukin li sona e ni lon tenpo lili: toki sona pi nasin toki jan (conversational answers) li lon anu seme.

sina wile open e ilo alasa Algolia, e ilo Ask AI la o pali e lipu `.env` (anu o pana e poki sona (variables) lon ilo pi toki wawa sina) kepeken sona ni:

```bash
ALGOLIA_APP_ID="..."
ALGOLIA_API_KEY="..."          # Search-only API key
ALGOLIA_INDEX_NAME="..."

# Optional Ask AI configuration
ALGOLIA_ASSISTANT_ID="..."     # Algolia Ask AI assistant identifier

# Optional overrides if your Ask AI integration uses a dedicated application or index
# ALGOLIA_AI_APP_ID="..."
# ALGOLIA_AI_API_KEY="..."
# ALGOLIA_AI_INDEX_NAME="..."
```

sina o pana e poki sona pi ilo Ask AI lon tenpo ni taso: ilo DocSearch sina li jo e nasin tawa lukin ni. ante la sina ken pana ala e ona. poki sona ni li lon ala la ma lipu li awen kepeken ilo alasa insa pi lipu sona (sona open pi ilo Algolia li lon la ona li kepeken ilo Algolia), li alasa ala open e ilo Ask AI. sona open pi ilo Algolia en ilo pi pana pona pi ilo Ask AI (Ask AI assistant) li lon la nasin li wan e ilo ni tawa ilo DocSearch tan ona sama. tan ni la lupa lili (modal) li ken pana e leko pi toki jan (conversational panel) tawa lukin, sama lukin pi ma lipu React.dev. sina pana e sona open pi ilo Algolia, taso sina pana ala e sona tawa poki pi ilo Ask AI la ilo li pana e lukin ilo (UI) pi tenpo pini pi ilo DocSearch taso.
