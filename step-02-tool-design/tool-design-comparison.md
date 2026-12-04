# Good and bad tool design

## Bad example

The `manage` example in `src/bad-tool-example.ts` has no specific action, no
description, and accepts any unknown input. A model cannot tell whether
`manage` lists, reads, creates or deletes a note, and the server has no
schema that it can validate.

## Good example

The notes server exposes separate `list_notes`, `get_note`, `create_note` and
`delete_note` tools. Each name describes one action, each description says
when to use it and what to use instead, and each input schema restricts the
fields and lengths the action needs.

The read tools are marked read-only, while `delete_note` is marked destructive.
Each tool also returns structured content for machine use and a short text
summary for the model and user. Not-found and invalid-input results explain
what happened and suggest a valid next action.
