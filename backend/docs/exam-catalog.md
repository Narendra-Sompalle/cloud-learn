# Exam catalog seed and API behavior

`GET /api/v1/exams` returns every `certification_exams` row, including rows with
`retired`, `retiring`, or `unavailable` availability. Practice attempts are
restricted to `available` exams. A catalog consumer can therefore show the
full catalog while disabling practice for entries that cannot currently be
booked.

Learner learning-path endpoints return only published paths linked to at least
one credential. The admin `GET /api/v1/content/paths` endpoint includes all
paths, including unlinked rows, so orphaned database content remains visible
and editable to administrators without appearing in learner Explore.

`scripts/seed_practice_tests.py` synchronizes provider exams using the provider
and stable catalog key. It retains historical rows instead of deleting them.
It does not create questions or question banks; those must be authored and
published through the admin content workflow.

Google Cloud does not publish numeric exam codes. Those rows use a stable
provider-scoped `catalog_key` and `exam_code: null`. The previous seed made up
`GCP-*` identifiers; matching records are corrected in place, and unmatched
legacy rows are retained as `unavailable`. Legacy `SYNTH-*` demo exams are
marked unavailable during catalog sync and can be removed with
`scripts/remove_synthetic_data.py` along with synthetic question sets and demo
fixtures.

AWS SAP-C02 and ANS-C01 are `retiring`; SAP-C03 is listed as `unavailable`
until registration opens on October 27, 2026. Microsoft AZ-500, AZ-800, and
AZ-801 are retired as of the current catalog snapshot. Microsoft MS-102 remains
`retiring`.

Database verification after the 2026-10-25 sync found 91 stored records. Since
the endpoint has no default provider filter, limit, or availability filter, it
returns the same per-provider totals:

| Provider key | Stored and returned | `available` | Other statuses |
| --- | ---: | ---: | ---: |
| `aws` | 17 | 11 | 6 |
| `azure` | 59 | 36 | 23 |
| `google-cloud` | 15 | 14 | 1 |

Apply migrations, then run the backend-only metadata synchronization:

```sh
alembic upgrade head
python -m scripts.sync_exam_catalog
```

The practice-test seed refreshes AWS and Microsoft rows from the frontend
credential source. It bundles those frontend source modules with esbuild;
`sync_exam_catalog` does not invoke any frontend tooling. Neither command
generates practice questions.

The existing provider key `azure` is a broader Microsoft credentials bucket in
this project: its imported source also includes Microsoft 365, Security, Power
Platform, and Dynamics 365 exams. The reported Azure count follows the stored
provider key and does not imply that every row is an Azure-branded exam.
