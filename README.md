# Plural message coverage with PingRoom

Audit existing count-message branches after a named owner identifies the build's locale in PingRoom. Code checks explicit category coverage using pinned CLDR 49 integer-cardinal rules, shows which branch each sample count uses and exports missing-branch diagnostics.

Run the audit after exporting localization data and before building your application. [Message translation](https://github.com/pingroom/starter-message-translation) collects new translated text; this starter checks branches that already exist. It does not translate, render messages, edit a bundle or deploy anything.

## Try it offline

Choose **Use this template**, clone your copy and use Node.js 22 or 24:

```sh
npm ci
npm test
npm run demo
```

The fixture passes English coverage with unused-category warnings, fails Arabic coverage with missing categories, and withholds analysis for Unknown. Its strings are harmless example content, not verified translations. Tests and demos use published `@pingroom/sdk` **0.9.0** with local mock transports. After installation they need no credentials or network and send no live pings. The lockfile pins dependencies; `.npmrc` requests a 14-day minimum release age where npm supports it.

## Prepare a bundle

```sh
cp examples/plural.json plural.json
cp config.example.json config.json
npm run preview
```

Adapt `plural.json` to an existing bundle and its documented locale candidates:

| Field | Contract |
| --- | --- |
| `bundleId` | 1–40 characters: lowercase letter first, then lowercase letters, digits, `_` or `-`. |
| `title`, `context` | Trimmed single lines, at most 40 and 80 UTF-16 units. Identify the retained build. |
| `messages` | 1–32 objects, each with a distinct `id` and a `branches` object. IDs use the `bundleId` alphabet. |
| `branches` | Any subset of `zero`, `one`, `two`, `few`, `many`, `other`, including an empty object for diagnosis. Each value is an existing string of at most 1,024 UTF-8 bytes. |
| `counts` | 0–64 integer samples from 0 through 1,000,000,000. Order and duplicates are retained. These do not limit the coverage audit. |
| `locales` | 1–3 candidates, each with `id`, `label`, `reference` and `locale`. Locale is exactly `en`, `ru` or `ar`; candidates cannot repeat a locale. |
| Locale `id` | The ID alphabet above, at most 12 characters; `unknown`, `constructor` and `prototype` are reserved. |
| Locale `label`, `reference` | Trimmed single lines, at most 24 and 40 units. Labels must be distinct ignoring case and cannot be `Unknown`. Reference the build's locale declaration. |

Branch values are opaque text. Empty strings, meaningful spaces, line breaks, tabs, combining marks and formatting characters are preserved without Unicode normalization. Lone surrogates, NUL, other C0 controls except tab/CR/LF, and DEL are rejected. An empty branch counts as present; this audit does not assess copy quality. ICU expressions or placeholders inside a string are neither parsed nor substituted.

Input is capped at 64 KiB. Unknown fields, invalid categories, sparse arrays, duplicate IDs, unsupported locales and fractional/negative counts are rejected. Negative zero is also rejected. Metadata excludes control and formatting characters. The visible Question must fit 500 UTF-16 units; preview checks this before any request. JSON branch-key order does not affect the snapshot hash; array order and exact source text do.

## Connect the locale owner

Install [PingRoom](https://pingroom.io/i), then run:

```sh
npm run connect
npm run inspect
```

Approve pairing and grant a standard private room containing the owner, with room-list and Question create/read permissions. Verify the person in the app, then put their exact member UUID and label in `config.json`. Names alone do not establish identity.

For an existing granted connection, copy `.env.example` to `.env` and set **both** `PINGROOM_TOKEN` and `PINGROOM_ROOM`. A complete pair overrides saved credentials. If either variable is defined in the shell, both must come from the shell; partial or blank pairs cannot borrow values from `.env` or saved credentials. The helper does not read another CLI's credential store.

```sh
npm start
# After the owner answers:
npm start
npm run export
```

Each run creates at most one direct, 15-minute Question or reads the original Question once. The owner identifies the build's documented locale or selects **Unknown**. This is a declaration, not language detection. Unknown, missing, expired, cancelled, invalid or misattributed answers withhold analysis. There is no background polling or replacement Question.

PingRoom receives the bundle ID, title/context, message count, candidate IDs/labels/references/locales, owner UUID and source/messages/policy hashes. Branch text and sample counts stay local. Hashes bind the snapshot; they are not encryption. Preview displays the full local input and exact visible Question.

## Coverage policy

Rules are pinned to [CLDR 49 cardinal data](https://github.com/unicode-org/cldr-json/blob/49.0.0/cldr-json/cldr-core/supplemental/plurals.json), with readable [language tables](https://www.unicode.org/cldr/charts/49/supplemental/language_plural_rules.html). The implementation uses exact integer arithmetic, not the host's `Intl` version. The source release and SHA-256 are recorded in `analysis.cldr` and the policy.

For the supported integer domain:

| Locale | Reachable categories | Required branches |
| --- | --- | --- |
| `en` | `one`, `other` | `one`, `other` |
| `ru` | `one`, `few`, `many` | `one`, `few`, `many`, `other` |
| `ar` | All six categories | All six categories |

**Every reachable category needs an explicit branch, and `other` is always required as a format fallback.** This is the starter's strict coverage policy. It does not claim CLDR requires every application to define every category: an application may otherwise use `other` when a category is absent. Here such a fallback is reported but does not turn a missing explicit branch into a pass.

Russian `other` is not reached by these integer rules, but remains a required fallback and is never reported as unused. Other supplied categories that cannot be reached in the selected integer domain appear in `unusedCategories` as advisory warnings. They do not fail coverage.

The audit covers the entire declared integer domain even with no sample counts. `categoryWitnesses` gives one count for every reachable category. Each sample records `count`, `category`, `selectedBranch` and `fallback`; `selectedBranch: null` means neither the matching category nor `other` exists. Samples reference the original branch strings without rendering them.

Decimals and visible decimal operands, negative numbers, ordinals, plural ranges, ICU offsets, exact-number overrides such as `=0`, locale aliases and fallback locales are unsupported. The template does not prove translation quality, placeholder correctness or compatibility with a particular message-format engine.

## Read and export

```sh
npm run status
npm run report
npm run export
```

These commands are local and need no credentials. `report` writes private `.plural/report.json`. After a known locale selection, `export` writes `.plural/audit.json`, including the source, attributed answer, policy hashes, required/reachable categories, witnesses and every message's diagnostics and sample branch selections. Failed audits still export diagnostics.

A missing required branch makes both the message and overall audit `failed`; `run` and `export` exit 2. A passed audit has outer `complete` and exit 0, possibly with unused-category warnings. Unknown/unresolved terminal answers make `run` exit 2 and block export. Pending runs exit 3; uncertain creation exits 4; invalid input or refused operations exit 1. Local `preview`, `status` and `report` exit 0 when the command succeeds; inspect their JSON status.

Outputs are capped at 1 MiB and written atomically with private permissions. Refused exports preserve existing files. Inputs are never overwritten. Keep `plural.json`, `config.json`, `.plural/`, `.pingroom/` and `.env` private; they are ignored by Git. Files use `0600` and directories `0700` on POSIX systems; use equivalent access controls elsewhere.

## Resume after interruption

```sh
npm run status
npm run find-id
npm run recover -- EXACT_QUESTION_UUID
```

Creation intent is saved before sending. An uncertain response never triggers an automatic second POST. `find-id` searches a bounded recent list; no match does not prove the request failed. Recover only the exact original Question. Its room, recipient, asking registration, prompt, options, hashes, correlation ID, lifetime and answer attribution must match saved evidence.

Keep `.plural/` and `.pingroom/` intact. Existing sessions refuse changed input, credentials or configuration. Restore the original files to resume; use a separate checkout for a new snapshot. Do not delete uncertain state to resend. Interrupted pairing preserves pending state and refuses automatic registration retries. JSON `null` is corruption, not missing state. A private lock allows one local process; after a crash, confirm no process is using the directory before removing its `.lock` file.

## Adapt it

Import `pluralCategory(locale, count)`, `auditPlural(input, localeId)` or `pluralPlan(input, choice)` from `src/model.js`. The first returns one category; the audit checks a selected locale; the plan adds missing/Unknown and overall status handling. `src/engine.js` binds that result to durable PingRoom evidence.

Export already-separated branches from your localization tool; do not pass a whole ICU expression as if it were a branch map. Preserve the build reference and locale declaration with the source. Let a separate build step consume the private report and decide how to handle failures or warnings. Extending locales or number domains requires explicit rules, witnesses, bounds and tests for the chosen CLDR release. MIT licensed.
