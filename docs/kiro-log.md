# Kiro log


- docs: add `docs/api.md`, the HTTP contract between `web/` and `core/` (series and program crews, error codes, preview/confirm gates).
- docs: add `docs/crew.schema.json` and `crew.yaml` for study-crew and campus-election-crew (both validate). `GET /crew` now returns `roles`.
- docs: contract change 2 in `docs/api.md` (announcements, forwarded questions, multi-file programs, roster unavailability, `out_of_scope`, check-in code; examples from `samples/` in Asia/Makassar). Crew timezones set to Asia/Makassar.
- apps: copy sample documents into `apps/*/docs/` as concierge sources, drop `concierge.faq` (no FAQ file yet), schema timezone default Asia/Makassar.
