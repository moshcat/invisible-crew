# Create your own crew in 10 minutes

This folder is a complete, fictional Weekly Book Club app. Copy it, replace the neutral app identity, and edit the example content for your community. The seeded event keeps the slug `weekly-book-club` until you choose to change it.

## Minute 1: Create the app

Run the scaffold command from `core/`:

```sh
uv run python -m invisible_crew new my-book-club
```

The command copies this folder to `apps/my-book-club`, sets the manifest and crew names to `my-book-club`, and sets the display name to `My Book Club`. Use a kebab-case name.

## Minutes 2-3: Review the app identity

The scaffold command updates `name` and `displayName` in `app.json` and `crew.yaml`. Review the manifest description and adjust it for your program. Keep the identity values identical across both files.

## Minutes 4-5: Set the schedule

Edit `crew.yaml` for the app timezone and enabled roles. Then edit `seed.yaml`:

- Keep `kind: series` for a recurring event.
- Set the event `slug`, title, timezone, location, recurrence, start time, agenda, and reminders under `series`.
- List moved or skipped dates under `exceptions`.
- Add every rotating member under `roster.members`.
- Keep every `source_files` and `roster.source_file` path relative to the app root.

The example agenda totals 120 minutes, matching the 19:00-21:00 meeting window.

## Minutes 6-7: Replace the example document

Edit `docs/example.md` or add your own public documents. Do not include personal data or private material. If you add or rename a document:

1. Update `source_files` in `seed.yaml`.
2. Update `roster.source_file` when the document contains roster details.
3. Update `concierge.docs` in `crew.yaml`.

The concierge must answer only from these documents. Unsupported questions are forwarded rather than guessed.

## Minutes 8-9: Edit the messages

Each locale folder contains exactly the five Herald templates used by this starter:

- `reminder_day_before.j2`
- `reminder_hour_before.j2`
- `occurrence_moved.j2`
- `occurrence_skipped.j2`
- `delay_notice.j2`

Keep the Jinja variable names unchanged. English is the default locale; Indonesian files demonstrate how to add a translation. Add a locale to `crew.yaml` only after all five templates exist for it.

## Minute 10: Check before you run it

Confirm that:

- `app.json` and `agents/concierge.json` are valid JSON.
- `crew.yaml` and `seed.yaml` are valid YAML.
- The series has exactly one of `recurrence.until` or `recurrence.count`.
- Agenda minutes add up to the intended meeting length.
- Move timestamps include a UTC offset.
- Every scheduling or broadcast action still requires explicit organizer confirmation.

Run the repository's normal backend validation from `core/` before sharing the app:

```sh
uv run pytest
```

Organizers and attendees use the web app. They do not need this repository, a CLI, or local configuration files.
