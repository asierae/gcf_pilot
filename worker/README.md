# Cloudflare Worker API — Averacapital GCF portal

The Angular SPA is served by the same Worker through the `ASSETS` binding.
Everything under `/api/*` runs in `worker/index.ts` and talks to:

| Binding     | Resource                    | Purpose                                    |
| ----------- | --------------------------- | ------------------------------------------ |
| `DB`        | D1 `averacapital-db`        | portal accounts, applicants, leads, orgs   |
| `DOCUMENTS` | R2 `averacapital-documents` | uploaded PDFs / supporting files           |

`wrangler.jsonc` already points at both bindings; only the D1 `database_id`
needs to be pasted in after creation.

## 1. Create the Cloudflare resources

```powershell
npx wrangler login
npx wrangler d1 create averacapital-db
npx wrangler r2 bucket create averacapital-documents
```

Copy the `database_id` printed by `d1 create` into
`wrangler.jsonc → d1_databases[0].database_id`.

## 2. Apply the schema

```powershell
# Remote (production) database
npx wrangler d1 execute averacapital-db --remote --file=worker/schema.sql

# Local database used by `wrangler dev`
npx wrangler d1 execute averacapital-db --local --file=worker/schema.sql
```

`schema.sql` is idempotent (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE`),
so it is safe to re-run after every update. It also seeds the legacy demo
accounts (`hatyja`, `sarah.admin`, `hatyja2`, …) with their old passwords;
those accounts can immediately sign in and should be re-invited or reset.

Databases created before the "Check my profile" feature need one extra step —
`CREATE TABLE IF NOT EXISTS` cannot add columns to an existing table:

```powershell
npx wrangler d1 execute averacapital-db --local --file=worker/migrations/2026-11-18_leads_profile_fields.sql
npx wrangler d1 execute averacapital-db --remote --file=worker/migrations/2026-11-18_leads_profile_fields.sql
```

Databases that still have the retired `leads.favorite` flag need the priority
migration. It backfills `favorite = 1` as `priority = 'high'` and drops the old
column, so run it once per database (local, remote, and any custom
`--persist-to` directory):

```powershell
npx wrangler d1 execute averacapital-db --local --file=worker/migrations/2026-11-20_leads_priority.sql
npx wrangler d1 execute averacapital-db --remote --file=worker/migrations/2026-11-20_leads_priority.sql
```

Leads now store the top priority as `very high` instead of `critical`. Run
the rename migration once on existing databases:

```powershell
npx wrangler d1 execute averacapital-db --local --file=worker/migrations/2026-12-05_leads_priority_very_high.sql
npx wrangler d1 execute averacapital-db --remote --file=worker/migrations/2026-12-05_leads_priority_very_high.sql
```

## 3. Configure secrets

```powershell
# Token returned by POST /api/login and required by admin endpoints
npx wrangler secret put API_TOKEN

# Admin credentials, JSON map of username -> password
npx wrangler secret put ADMIN_ACCOUNTS
# e.g. {"hatyja":"change-me","sarah.admin":"change-me-too"}
```

Optional single-account alternative: set `ADMIN_USERNAME` (already in
`wrangler.jsonc → vars`) plus `npx wrangler secret put ADMIN_PASSWORD`.

Transactional email uses [Resend](https://resend.com):

```powershell
# Without this secret the API answers 501 on /api/send-review-email,
# /api/auth/forgot-password and the user invitation endpoint, and the UI
# falls back to Gmail compose for reviews. Submission receipts are skipped.
npx wrangler secret put RESEND_API_KEY
```

The admin AI risk analysis uses [Groq](https://console.groq.com/keys) with the
GPT-OSS 20B model and its native `browser_search` tool (powered by Exa). The
free tier is enough for this workload. Without this secret the analysis
endpoint answers 501:

```powershell
npx wrangler secret put GROQ_API_KEY
```

Opportunity Intelligence can finish a structured research call through Gemini
when Groq answers HTTP 429. Only the same prompt, schema and literal-citation
validation are reused. The optional model defaults to
`gemini-3.5-flash-lite`, subject to provider quota and billing, and can
be overridden with the `GEMINI_MODEL` var.

```powershell
npx wrangler secret put GEMINI_API_KEY
```

The Groq model defaults to `openai/gpt-oss-20b` and can be overridden per
deployment with a `GROQ_MODEL` var (for example, to use another model while a
daily quota is exhausted).

### Opportunity Intelligence: workflow operations

Apply the opportunity migrations in order: intake, research, policy sources,
reviews, review scoring, workflow and workspace. The last two are idempotent.
The minute trigger advances one queued job by one checkpoint. Ten checkpoints
are required per successful run. `GET /api/opportunity-intelligence/jobs/:id`
reports persisted progress, including unavailable counters as null.

`origination-2.2` stores the seven report sections in `intelligence.narrative`
on the final checkpoint. The Worker builds cited sentences from the assessment.
The optional `report_narrative` editor selects sentence indices by section; it
cannot add free text, prices, decisions or source IDs. It uses the same Groq-first
policy as other structured calls. `narrative_mode` is `model_assisted` or
`evidence_only` (no concepts, no editorial choice or unavailable/invalid editor).
An unsuccessful editorial pass adds a review flag instead of blocking publication.
This fallback does not bypass missing research or concept evidence. Reports already
published are read from their original snapshots. The roadmap references the
edition's gap IDs; pathway checks reference the same edition's criteria and capabilities.

Optional Worker variables:

- `OPPORTUNITY_DAILY_JOB_LIMIT`: new jobs per organisation and UTC day (0 pauses new work).
- `OPPORTUNITY_STAGE_TOKEN_LIMIT`: positive integer per stage. Structured calls reserve
  input bytes and cap output. For Opportunity Intelligence, policy discovery checks
  official publications first, then uses a structured URL lookup with a separate
  ceiling of 2,200 tokens within the stage budget. It does not delegate browsing
  to the model. Only the Worker can retrieve candidate publications, with
  allowlisted HTTPS hosts and independent verification of the cited evidence.
  `OPPORTUNITY_USD_PER_MILLION` is a blended estimate, not the provider invoice;
  without a configured rate, the cost is unknown. Unreported provider usage and
  failed attempts may be missing.
- `OPPORTUNITY_REVIEWER_ID`: active internal admin/superadmin user ID. Otherwise the
  request enters the unassigned queue. Only the assigned identity can open the
  report, read attachments or publish. Superadmins select an active reviewer
  from the request dropdown. The `expert` role is assignment-only, with no
  access to unassigned cases, administration, policy management or taxonomy.
  `OPPORTUNITY_REVIEW_ETA` and `OPPORTUNITY_REVIEW_FEE` are displayed before consent.
- `OPPORTUNITY_ATTACHMENT_RETENTION_DAYS`: optional positive number of days after
  validation to retain additional review attachments. Expiry removes those R2
  objects and their signing keys, not institutional documents or report snapshots.
  No automatic expiry is enabled by default. Applicants can delete their own
  assessment uploads, invalidating consent for the next run. Published evidence
  excerpts and audit history are retained independently.

New research uses the taxonomy version selected at funding screening. Custom
pathways require an HTTPS source, curator-verified excerpt, question and expiry
date to enter the shortlist. Operator URLs are citations only, never fetch targets.
The standard funding checks use fixed official sources. Old editions are not
recomputed on export. Both PDF and JSON exports are authenticated and audited.

`origination-2.10` adds regional screening and a 55-route base catalogue,
including separate public/private windows. A source link is not proof of fit.
The detailed matrix retains at most ten distinct routes across all concepts.
For local OCR, up to four independent year headers on a page, optional notes
columns and aligned high-confidence cells allow a column-preserving transcript.
`[blank]` means unread, not zero. Scans
remain excluded from scoring and require independent human verification.

Financial tables also accept explicit reversed scales (`Thousands of USD`,
`millones de EUR`) and a labelled notes column before the years. A note
number is never an amount. For private investment with political risk cover,
both IFC and MIGA must have separately linked terms for the same concept.
The documented capability must identify cross-border exposure, cover and
the matching political risk. Insurance is not additional project capital.
The committee brief uses the saved score, coverage, confidence, readiness,
primary route and first critical check per concept. IFC equity with EBRD or
EIB debt is shown as separate alternatives, never cumulative commitments.

After building Angular, run the browser checks with `OI_UI_TEST=1` and
`node --test scripts/opportunity-intake.test.mjs`. Set `OI_AXE_PATH` to an
absolute path to a local axe-core `axe.min.js` (tested with 4.10.3) to run
WCAG 2.0/2.1 A/AA automated checks against the sampled module views.

Run `npm run opportunity:simulate` for six offline scenarios with the actual
Worker router and scheduler, in-memory SQLite and synthetic documents, websites
and AI responses. No keys are needed. Tests check PDF and JSON exports in
memory, including recovery after quota exhaustion and evidence-only editing
when the simulated provider selects invalid references. No simulation switch
exists in the deployed Worker. These tests are not pilot measurements.

Run `node --env-file=.dev.vars scripts/opportunity-live.mjs --resume` from the
repository root to exercise the providers using the built-in synthetic UK case.
This consumes live quota. The CLI writes synthetic intermediate results only
to the OS temporary directory under `opencode/oi-synthetic-*.json`, keyed by
code and model configuration. Resume accepts checkpoints for one hour.
Successful runs remove the checkpoint. Omit `--resume` for a fresh run.

`origination-2.3` adds IFC private investment and blending principles, MIGA
non-commercial risk cover and EBRD private-sector lending. An official check is
included only when its passage is retrieved; a custom entry cannot replace a
failed standard source. EBRD loan screening additionally requires an unmarked
entry on the bank's investment geography page. A missing or restricted listing
leaves the checks incomplete. Published terms do not establish project eligibility.

`intelligence.concept_strategies[id].structures` records conditional hypotheses,
not amounts or financing commitments. The private/concessional pairing requires
both instruments in the concept and support in its cited capability; the
PPF-to-SAP sequence separates preparation from implementation. Both require
two detailed assessments for that concept and current adopted policy evidence.
Complementary-only rows cannot be designated primary or alternative capital.

`origination-2.4` runs `evidence_review` within the analysis token budget before
confidence, financing structures and narrative assembly. This is a second model
pass, not independent human verification. Each supported pathway needs literal
passages from both the institutional source and the published condition.
Invalid or unavailable model output leaves pending checks `unchecked`. Affected
scores become unknown and affected pathway details are withheld. Unresolved
role or policy links also withhold all detailed routes for that concept.
`evidence_checks` are stored in the research snapshot; publication requires
`details.evidence_notes` keyed by every non-supported check ID in that edition.

`origination-2.5` derives `intelligence.financial_facts` and `policy_targets`
from cited passages during analysis. Financial values are decimal strings in
full original currency units. Supported inputs include explicit English statements
and self-contained `metric,year,ISO,amount` rows. No FX conversion, aggregation
or inference from table headers is performed. Current adopted priorities can
provide a relative percentage change against a named reference year or a
same-unit baseline and target level. Unresolved figures generate review gaps.
The quantities do not populate project budgets, impact estimates or scores.

`origination-2.6` also reads explicit multi-year headers from selected CSV and
XLSX samples, e.g. `Concepto (EUR miles);2024;2025` followed by
`Beneficio neto;(2,50);0`. The first cell must declare the ISO currency and
any multiplier. Recognised tables bypass model extraction and become cited
institutional findings. A limited dictionary covers common metrics in English,
Spanish, French, Russian, Chinese, Arabic and Vietnamese. Excel references
retain original column letters; CSV positions are relative to the excerpt.
Ambiguous amounts, missing values and unsupported headers require review.
The parser does not evaluate formulas or reconstruct merged headers.

`origination-2.7` also checks the first four pages of selected institutional
PDFs for up to two text tables per page. The caption and years must be separate,
horizontally aligned text items. Missing columns stay empty. Scanned pages are
not OCR'd. Public policy discovery still uses the original plain-text mode.

Opportunity PDF exports use local Type 3 glyphs with Unicode maps for supported
non-WinAnsi text. `bidi-js` handles bidirectional runs. The Worker reads only
the required static packs from `ASSETS` under `/report-fonts/`. Ship the
generated `.bin` files and OFL notices in `public/report-fonts` with the SPA.
To regenerate, install Python fonttools and run `python scripts/opportunity-fonts.py
<source-directory>` with the regular Google Fonts variable files from
`google/fonts` (`ofl/notosans/NotoSans[wdth,wght].ttf` as `oi-ru.ttf`,
`ofl/notosansarabic/NotoSansArabic[wdth,wght].ttf` as `oi-ar.ttf`,
`ofl/notosanssc/NotoSansSC[wght].ttf` as `oi-sc.ttf`) and their respective
`OFL.txt` notices as `oi-ru.txt`, `oi-ar.txt` and `oi-sc.txt`.

`origination-2.8` recognises a standalone unit caption immediately above an
aligned year band. It adds optional [Cloud Vision PDF OCR](https://cloud.google.com/vision/docs/file-small-batch).
Disabled unless the Worker secret `OPPORTUNITY_VISION_SERVICE_ACCOUNT` contains
the JSON credentials of a dedicated service account with permission to consume
the Vision API in its billing project. Enable the API and set project quotas
before configuring the secret. `files:annotate` requires OAuth, not a Gemini key.

Opt-in consent version `2.1-vision` permits sending the **entire selected PDF**
(up to 6 MiB) to Vision. For the first four sampled pages, only pages with
fewer than 24 letters/digits and no recognised table are requested, at most
four across all files per research edition. This is a heuristic, not scan
detection. The analysis stage checks the R2 version before sending, skips
unavailable files, and does not retry OCR failures. The report records requested
and transcribed pages separately from language model tokens. Each usable excerpt
is capped at 1,600 characters, excluded from automatic analysis and bulk claim
acceptance, and requires an expert note. No OCR text is sent to Groq or Gemini.
See [Vision pricing](https://cloud.google.com/vision/pricing) for page charges.

`origination-2.9` adds mutually exclusive transcription options:

- `2.2-local`: the applicant can download their selected assessment uploads
  (PDF up to 8 MiB each) to the browser and run Tesseract.js there. The engine
  and seven language packs are served from `/ocr/` on demand. Only retained
  excerpts are saved at confirmation. These are applicant-supplied, unverified
  transcripts; the Worker checks selection and sparse page numbers again.
- `2.1-vision`: `OPPORTUNITY_VISION_MONTHLY_PAGES` defaults to 900; zero
  disables new opt-ins. Atomic reservations in `opportunity_events` count
  attempted pages across tenants in this database per UTC calendar month,
  including failures. Other databases and other consumers of the billing
  account are outside this counter. It does not guarantee a zero invoice.
- `2.2-visual`: only after Groq rate-limit fallback, with separate consent,
  `GEMINI_API_KEY` and `OPPORTUNITY_VISUAL_USD_LIMIT` (decimal USD from
  `0.002` to `0.020`, disabled by default). At most one entire PDF up to
  four pages and 6 MiB, with financial text outside recognised tables, goes
  to Gemini 3.5 Flash-Lite for token counting and, if estimated to fit, one
  generation. The estimate uses $0.30/$2.50 per million input/output tokens;
  verify pricing and paid-tier data handling before enabling. It is not a
  provider billing cap. The resulting rows require manual verification.

### Country policy discovery

Apply `worker/migrations/2026-12-12_opportunity_policy_search.sql` to existing D1
databases. Settings → Country policy sources uses admin-only
`GET /api/admin/opportunity-policy-search?country=VN` to read the last attempt
and `POST` to force a new one without an assessment or manual registry input.
An atomic country lease prevents parallel lookups. Manual attempts have a
one-minute cooldown. New reports reuse only public country results for at most
seven days or until the earliest policy expiry, whichever comes first. Empty
or unavailable results replace the snapshot and retry on demand after six
hours. A cache hit charges no new model tokens to the report. Reviewed registry
entries are read separately on every report and override the same publication.

For a single identifiable UNFCCC English original, the Worker checks the party,
submission date, PDF and explicit period. The model selects statement indices
from the publication. Ambiguous or unreadable sources can require Groq browser
search, whose tool usage can be substantial. Registry submission is evidence of
a national contribution, not endorsement of a project. No past report is rewritten.

The sender and inbox are plain vars in `wrangler.jsonc → vars`:

| Var             | Default                          | Used for                                     |
| --------------- | -------------------------------- | -------------------------------------------- |
| `NOREPLY_EMAIL` | `noreply@averacapitalaccess.com` | `from` on every automatic email              |
| `CONTACT_EMAIL` | `contact@averacapitalaccess.com` | internal copy + `reply_to` on automatic mail |
| `SITE_URL`      | `https://averacapitalaccess.com` | email logo, CTA links and footer             |

The HTML templates live in `worker/email.ts` (`renderEmailHtml` /
`renderEmailText`) and mirror the landing page: navy shell, gold hairline and
CTA, wordmark header using `<SITE_URL>/icon-192.png`, content card and a footer
with the public inbox. Each message also gets a plain-text alternative.

`averacapitalaccess.com` (or whichever domain you verify in Resend) needs the
DKIM/SPF records Resend prints; sending from it otherwise fails.

Secrets are per-environment: repeat the commands with `--env production`
only if you add environments later.

## 4. Local development

`.dev.vars` (git-ignored) supplies the same secrets to `wrangler dev`:

```ini
API_TOKEN=local-dev-token
ADMIN_ACCOUNTS={"hatyja":"asier"}
# optional: enables real emails in local dev
# RESEND_API_KEY=re_xxxxxxxx
# optional: enables the AI risk analysis in local dev
# GROQ_API_KEY=gsk_...
# optional: completes Opportunity Intelligence calls when Groq rate-limits
# GEMINI_API_KEY=...
```

```powershell
npm run worker:dev   # wrangler dev on http://localhost:8787
npm run start        # Angular on http://localhost:4300, /api proxied to 8787
```

## 5. Deploy

```powershell
npm run build
npx wrangler deploy
```

Cloudflare Workers Builds uses the same commands:

| Setting         | Value                                  |
| --------------- | -------------------------------------- |
| Build command   | `npm run build`                        |
| Deploy command  | `npx wrangler deploy`                  |
| Preview command | `npx wrangler versions upload`         |

## 6. Vercel (optional)

Vercel only serves the static SPA, so it needs the Worker URL to reach the data:

1. `wrangler.jsonc → vars.CORS_ORIGINS` = `"https://your-app.vercel.app"`.
2. `src/app/config/api.config.ts → REMOTE_API_BASE_URL` =
   `"https://averacapital.<your-subdomain>.workers.dev"`.
3. Redeploy the Worker and Vercel.

The SPA resolves relative `/api/files/...` URLs against the Worker when
`REMOTE_API_BASE_URL` is set, so uploaded documents keep working.

The admin dashboard map uses a simplified 110m country geometry committed at
`src/assets/world-countries.geo.json`, so there is no runtime TopoJSON
dependency. Regenerate it with `node scripts/build-world-map.mjs` after a
temporary `npm install --no-save world-atlas topojson-client i18n-iso-countries`
(see the script header).

## Routes

Public (no token):

- `POST /api/applicants/stage1` — `{ data, id? }` (`id` keeps the record in
  sync with the `organizations/<id>/...` upload folder and creates/updates the
  organization profile). If `data.primaryContactEmail` is not a portal account
  yet, a passwordless `applicant` user with status `pending` is created for
  manual approval (same behaviour as readiness / profile assessment); the
  response adds `userCreated` and `username`.
- `POST /api/applicants/stage2` — `{ data, stage1Data, id? }` (upserts the latest
  payload into the applicant/organization row when `id` already exists) and also
  appends the full payload to `accreditation_submissions`, so every submission is
  kept in history. It provisions a pending applicant account for an unknown
  `data.primaryContactEmail` too.
- `GET /api/applicants/latest?stage=1|2` — latest stage payload (wizard prefill)
- `GET /api/organizations/:id` — organization profile (public by design: the
  applicant accounts live in the browser, so there is no token to send)
- `PUT /api/organizations/:id` — create on first write, then update every field
  except `name` / `acronym` (they identify the organization)
- `GET /api/organizations/:id/forms` - everything the organization has filled
  in: profile, stage 1 (Pre-screening), stage 2 (Accreditation), readiness, the
  last draft timestamp per form and `preScreeningStatus` (`Pending` / `Passed` /
  `Failed`). Only `Passed` unlocks Accreditation in the sidebar and route guard.
- `GET /api/organizations/:id/dashboard` - applicant dashboard payload: both
  timelines (accreditation / readiness) with per-step status and date, progress
  percentages, readiness and accreditation snapshots (requested vs budgeted,
  documents attached, questions answered), the next actions and recent activity.
  It also returns the Avera risk & reputation index: five weighted factors
  (governance, financial, delivery, climate, transparency) computed from the
  submitted profile, Stage 1/2 answers and readiness package, shown against a
  labelled Dow Jones Sustainability Index reference band (a static benchmark,
  not a live DJSI feed). When an admin publishes an Avera audit, factor scores
  are overridden with the assigned values, `overall` is recomputed with the same
  weights and `risk.source` becomes `avera-audit`; `risk.audit` carries the
  issuing team, date, notes and report link.
- `GET /api/organizations/:id/risk-report.pdf` — PDF version of that risk &
  reputation section, branded as issued by Avera Capital Access. Generated in
  the Worker (`worker/risk-report-pdf.ts`) with standard PDF fonts, no new
  dependency and no cryptographic signature.
- `PATCH /api/organizations/:id/profile` — applicant-facing profile update. Only
  `legalAddress`, `operationalAddress`, `website`, `country`, `entityType`,
  `contactName` and `contactPhone` are accepted; any other key (`name`,
  `acronym`, `contactEmail`, admin or audit fields, metadata) returns 400. The
  organization must already exist (404 otherwise) so this endpoint cannot
  create rows. Note: applicant routes are unauthenticated, so this restriction
  is about fields, not about ownership of the organization id.
- `GET /api/organizations/acronym-available?acronym=&exclude=` — uniqueness check
- `GET | PUT | DELETE /api/drafts/(stage1|readiness)/:organizationId` — draft
  autosave, keyed by the organization id
- Stage 2 drafts are autosaved once per organization (`stage2_drafts`); there is
  no application year selector, the submission date comes from `createdAt`:
  - `GET /api/drafts/stage2/:organizationId` → `{ draft }` or `{ draft: null }`
  - `PUT | DELETE /api/drafts/stage2/:organizationId` — save/remove the draft
- `GET | PUT /api/readiness/:organizationId` — submitted readiness application.
  On PUT, the `metadata.ndaEmail` contact is checked against D1 `users`; an
  unknown email gets a passwordless `applicant` account with status `pending`,
  linked to the organization id. Returns `{ submission, organization, created,
  userCreated, username }`. Existing accounts are never modified.
- `POST /api/upload` — multipart `file`, `scope`, `entityId`, `section`
  (max 100 MB per file; the forms also cap uploads at 7 files per field)
- `DELETE /api/upload` — `{ publicId }`
- `GET /api/files/<key>` — streams an R2 object
- `POST /api/send-review-email` — `{ to, subject, body }`; sends from
  `NOREPLY_EMAIL` with `reply_to: CONTACT_EMAIL`. Returns 501 when
  `RESEND_API_KEY` is missing so the UI falls back to Gmail compose.
- `POST /api/profile-assessment` — `{ lead }` (public "Check my profile"
  enquiry). Requires organisation, a valid email and `consent: true`. Stores a
  `leads` row with `source: 'profile'` and computes the indicative readiness
  score and suggested advisory route server-side. Returns `{ lead,
  userCreated, username }`. When the contact email does not belong to a portal
  account yet, a passwordless `applicant` user with status `pending` is created
  for manual approval through Settings → Users.
- `POST /api/login` — `{ username, password }` → `{ user, token? }`. Portal
  accounts are verified against D1. Admins and superadmins get individual
  12-hour bearer sessions. The env-based `ADMIN_ACCOUNTS` /
  `ADMIN_USERNAME` fallback still works.
- `POST /api/auth/forgot-password` — `{ username }` (username or email). Emails
  a one-time reset link from `CONTACT_EMAIL`. 501 without `RESEND_API_KEY`.
- `POST /api/auth/reset-password` — `{ token, password }`, activates the account
  and marks the token used.
- `POST /api/auth/accept-invite` — `{ token, password }`, same as reset but for
  invitation links (7-day expiry).
- `GET /api/auth/token/:token` — `{ token: { kind, username, email } }` used by
  the reset / invite pages to greet the account holder.

Admin (`Authorization: Bearer <session>`; the legacy API token also works for automation):

- `GET /api/admin/activity?period=week|month` requires a superadmin session.
  The first superadmin must be designated in D1 by promoting a verified active
  staff account. Subsequent superadmins can be assigned through User Management.
  Users must sign in again after promotion. Shared tokens cannot assign this role.

- `GET /api/accreditation/submissions` — every Stage 2 submission from
  `accreditation_submissions`, plus approved (`Passed`) pre-screenings that never
  reached Stage 2. Rows include the organization, dates, statuses, `archived` and
  a `type` (`accreditation` | `prescreening`).
- `DELETE /api/accreditation/submissions` — `{ ids }`; removes the selected
  history rows and, for `prescreening:<organizationId>` ids, the applicant row.
- `PATCH /api/accreditation/submissions/:id/status` — `{ status }` with
  `Pending | Passed | Failed` (same set as the pre-screening status). For
  `prescreening:<organizationId>` ids it delegates to the applicant status update.
  The table has a single editable **Status** column; the pre-screening column was
  removed.
- `GET /api/accreditation/submissions/:id` — full payload of one submission. A
  `prescreening:<organizationId>` id returns that organization's Stage 1 payload.
- `PATCH /api/admin/archive` — `{ kind, ids, archived }` with `kind` one of
  `lead | applicant | readiness | accreditation`. Soft-delete flag used by the
  "Archivados" toggle in the four admin tables; for `accreditation`,
  `prescreening:<orgId>` ids target the applicant row.
- `GET /api/users` — portal accounts (never includes password hashes)
- `POST /api/users` — `{ username, email, role, status?, organization*?, invite? }`
- `PATCH | DELETE /api/users/:id`
- `POST /api/users/:id/invite` — emails a set-password link, 502 if Resend
  rejects it
- `GET /api/readiness` — every readiness submission joined with its organization
- `PATCH /api/readiness/:organizationId` — `{ data }`; admin edit that preserves
  `submitted_at` and sends no emails
- `GET /api/admin/stats` — aggregated dashboard metrics: organization, country,
  submission, lead and user counts, funding requested/budgeted, status and
  source breakdowns, entity types, a 12-month activity series split by stream
  (accreditation / readiness / enquiries / organizations / users), monthly
  funding, budget by category, readiness-score buckets, a pipeline-stage
  funnel, per-country breakdowns with map points and the latest submissions
- `GET /api/applicants`
- `GET /api/applicants/:id`
- `PATCH /api/applicants/:id/status` — `{ status }` (`Pending` / `Passed` /
  `Failed`); on a real change it emails the organization contact (stage 1
  contact email, organization profile email, or linked user email) from
  `NOREPLY_EMAIL` with `reply_to: CONTACT_EMAIL`. Skipped without
  `RESEND_API_KEY`; a mail failure never fails the status update.
- `PATCH /api/applicants/:id/stage1` — `{ data, updatedAt? }`
- `PATCH /api/applicants/:id/review-notes` — `{ sectionId, note }`; section ids
  are the pre-screening display ids or the accreditation step ids (`s4` … `s13`)
- `PATCH /api/applicants/:id/review-sent` — `{ recipient, notes }` (snapshot of
  the non-empty notes shown on the applicant dashboard)
- `DELETE /api/applicants` — `{ ids }`
- `GET | POST | DELETE /api/leads`
- `PATCH /api/leads/:id` — `{ lead }`

## AI risk analysis (admin)

The skills are global and shared by all organizations. The analysis is
synchronous: every skill's title and description is sent to Groq
`openai/gpt-oss-20b` with the native `browser_search` tool, along with the
organization's profile.

- `GET /api/admin/risk-skills` — `{ skills }`
- `POST /api/admin/risk-skills` — `{ title, description }` → `{ skill }`
- `PATCH | PUT /api/admin/risk-skills/:id` — `{ title, description }` → `{ skill }`
- `DELETE /api/admin/risk-skills/:id` — `{ ok: true }`
- `POST /api/admin/organizations/:id/analyze-risk` → `{ organization, analysis }`.
  Overwrites `risk_score` (0–100, higher = riskier) and stores `ai_risk_summary`
  and `ai_risk_analyzed_at` on the organization. Returns 501 without
  `GROQ_API_KEY`. The five audit dimensions are mandatory even without custom
  skills. A successful run also publishes factor scores, evidence confidence,
  findings and follow-up in the Avera audit. The PDF includes the saved executive
  assessment, methodology and published findings; it does not rerun research.

## Portal accounts

Accounts live in D1 (`users`) and are managed from **Settings → Users**
(admin only):

- **Create** an account with a username, email and role. Applicants can be tied
  to an organization id/name/acronym, which the wizards use to prefill forms.
- **Send invitation** emails a `/accept-invite?token=…` link from
  `contact@averacapitalaccess.com`. Choose a password there and the account
  flips from `pending` to `active`; only then can it sign in.
- **Forgot my password?** on the login page sends a
  `/reset-password?token=…` link (60 minutes, single use) to the address on the
  account.

Passwords are stored as PBKDF2-SHA256 hashes (`pbkdf2$100000$salt$hash`). One
time links live in `user_tokens` with `used_at` / `expires_at`, and every new
link invalidates the previous unused one of the same kind. Suspended accounts
cannot sign in or request a reset. Both messages are branded through
`worker/email.ts` and sent from `CONTACT_EMAIL` with `reply_to` set to the same
inbox.

### Production demo account (Opportunity Intelligence)

The production database also holds one deliberately synthetic account for
end-to-end demonstrations:

- Username `demo`, password `12345678`, role `applicant`, organisation
  `demo-climate-bank` ("Demo Climate Development Bank", Kenya).
- Assessment `demo-assessment-2026` has the full intake, dated consent revision
  `2.0`, three selected CSV documents in
  `opportunity-evidence/demo-assessment-2026/` and a completed research report
  with three concepts and six financing pathways.
- The report was assembled with the Worker's own `assemble`/`assembleNarrative`
  functions and marked `narrative_mode = 'evidence_only'`. It is not a live
  provider run and must not be presented as a client result.
- A `requested` row in `opportunity_tasks`, with no reviewer, places it in the
  unassigned expert-review queue so an administrator can exercise assignment,
  questions, publication and PDF download.
- `node scripts/opportunity-demo-seed.mjs <file.sql>` regenerates the SQL and the
  three CSV objects from the current code. Apply it only to the intended
  database, then upload the printed objects with `wrangler r2 object put`.

Remove the user, organisation, assessment, research, task, events and R2 objects
when the demonstration is no longer needed. Never reuse the demo password for a
real account.

## R2 layout

Every uploaded file is stored as:

```
<scope>/<entityId>/<section>/<uuid>-<file name>
```

| scope           | entityId                                      | sections                                             |
| --------------- | --------------------------------------------- | ---------------------------------------------------- |
| `organizations` | organization id (== applicant / readiness id)  | `access`, `legal`, `fasttrack`, `s4`…`s13`, `readiness` |
| `leads`         | lead id                                       | `documents` (reserved)                                |

`section` comes from the form step (`STAGE1_STEPS` / `STAGE2_SCREENING_STEPS`
ids), so the bucket mirrors the wizard. Files uploaded before this layout lived
under `gcf-applicants/`; they stay readable and deletable.

The wizard generates the organization id in the browser so uploads can happen
before the record exists. The same id is sent with the submission, so a
resubmission updates the existing row instead of creating a duplicate.

## Automatic emails

Every accepted submission (pre-screening, stage 2, readiness) triggers two
Resend messages, both best-effort — a provider failure never fails the request:

1. **Requester receipt** → the contact email in the form, from
   `NOREPLY_EMAIL`, `reply_to: CONTACT_EMAIL`.
2. **Internal notice** → `CONTACT_EMAIL`, listing the organization, acronym,
   country, submitted timestamp and the form-specific details.
3. **Accreditation under review** → sent after a `POST /api/applicants/stage2`
   to `data.primaryContactEmail`, confirming that the application is being
   reviewed and that Avera will get in touch shortly. It is best-effort like
   the other two: no `RESEND_API_KEY` or an invalid contact email means no send
   and no change to the response.

Review-notes emails from the admin dashboard use the same transport, but if
`RESEND_API_KEY` is not configured the UI opens Gmail compose instead.

Both applicant-facing and internal copies are rendered through the branded
template in `worker/email.ts`; set `SITE_URL` when the site is served from a
different origin (preview deployments, custom domains).

## Organizations, drafts and readiness

The organization id is the single identifier across the whole stack:

- `organizations.id`
- the pre-screening row `applicants.id`
- the R2 folder `organizations/<id>/...`
- the draft tables (`stage1_drafts`, `stage2_drafts`, `readiness_drafts`)
- `readiness_applications.organization_id`
- `accreditation_submissions.organization_id` (one row per submission)

Anonymous visitors get a generated id in the URL (`?org=<id>`), so the same link
restores their draft. Signed-in applicants always use their account's
`organizationId`; the forms prefill every known field and lock the legal name and
acronym, because acronyms are unique (`idx_organizations_acronym` on
`acronym_norm`). Organizations are only created on submit (or lazily on first
visit for signed-in users), so the name/acronym are not locked mid-typing.

## Migrating existing Firestore data

There is no automatic importer. Export the `applicants` and `leads`
collections from Firebase (JSON) and POST them to the API, or map the JSON
into the two tables with `wrangler d1 execute`. The D1 columns mirror the
Firestore document fields one-to-one:

- `applicants.stage1` / `stage2` → `{ submittedAt, data }`
- `applicants.admin` → `{ status, reviewNotes, lastReviewSent }`
