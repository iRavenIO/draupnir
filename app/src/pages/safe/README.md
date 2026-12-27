# The safe ("My files")

`/safe`, `/safe/notes`, `/safe/files` and `/safe/trash`: a person's own space in Muninn, and the sections that an owner designs in the console.

## Files

- `../SafePage.tsx` loads this folder when it is opened. `Safe.tsx` picks the place; `SafeHome.tsx` is the home.
- `Browse.tsx`: one place: which folder, page and file is open, and what was just done. `List.tsx`, `FilePage.tsx`, `Versions.tsx`, `Links.tsx`: what it shows.
- `Editor.tsx`, `merge.ts`: a note that is written, and two changes at once. `NewNote.tsx`, `NameForm.tsx`, `Upload.tsx`, `Download.tsx`: the rest of the writing and the saving.
- `muninn.ts`: the routes. `why.tsx`: reading, writing once at a time, the words of a refusal.
- `SectionPage.tsx`, `Sections.tsx`, `TableSection.tsx`, `MemorySection.tsx`, `RowForm.tsx`, `inputs.tsx`, `Search.tsx`: the sections of the owner. `views.ts` reads them, `rows.ts` and `sql.ts` make every statement. `SectionPreview.tsx` draws one for the console.
- `names.ts`, `text.ts`, `Preview.tsx`: names, bytes and Markdown made fit to be shown.
- `../../shell/leave.tsx`: the question before something that is not saved is lost. `../../shell/entries.ts`: numbers the entries of the history that the router did not make, because it can hold a page back only on the way to a numbered one.
- Tests: beside the files, `../../safe.test.tsx` for the pages, `../../../e2e/safe.spec.ts` in a browser. All on `../../mocks/muninn.ts`, a made-up Muninn.

## Test

```
npx vitest run app/src/safe.test.tsx app/src/pages/safe
npm run build && npm run e2e
```

## Depends on

`api/client.ts`, `account/common.tsx`, `account/Line.tsx`, `signin/shared.tsx`, `@iraven/odin-ui`, `locales/`.

## Rules

- A path, a name and a text are content. They are never in an address, a title, a storage, the history or a log, and are dropped with the page.
- Everything of a file goes through `names.ts` before it is drawn, inside `bdi` or with `dir="auto"`, and as text only. A preview holds no link and no picture.
- A write follows a press, says on which version it was made, and names a file that exists by its id.
- "Saved" is said after the answer. An answer that did not come is "not known", and the next press sends the same key.
- Where it is not known whether an application attached references to a note, the note is not edited.
- A new refusal of Muninn needs its words in `safe.why` in every language.

## Not finished

- It was never tried against a running Muninn, nor with a screen reader.
- Look-alike letters of other scripts in a name are not pointed out.
- An upload shows no progress.
