# Mail templates

The six mails to users, in `en`, `nl` and `de`, each as HTML and text. They are a sample: replace them freely and build again.

## Files

- `<language>/<mail>.txt`: the first line is `Subject: ...`, the rest is the text.
- `<language>/<mail>.html`: the same content. The only file the mail service needs beside the text.
- `sample.json`: values for each mail, for tests and previews.
- `colors.json`: every colour of the mails, light and dark. They are those of `tokens.css` in `@iraven/odin-ui`; the test compares them, finds any other colour in a mail, and checks the contrast.
- `what.json`: the sentence for each change of an account, per language. Sent along with `account_changed` (below); the templates do not read it.

## Variables

| Mail                                                              | Must be in HTML and text | May also use  |
| ----------------------------------------------------------------- | ------------------------ | ------------- |
| `signin_code`                                                     | `code`                   | `client_name` |
| `verify_email`, `reset_password`, `invite_user`, `access_request` | `link`                   |               |
| `account_changed`                                                 | `what`                   |               |

Every mail may use `brand_name`, `brand_logo_url`, `brand_logo_dark_url`, `brand_color` and `base_url`. A template has no logic.

## Build

`npm run build` runs `node scripts/build-mail.mjs`, which writes `dist-mail/` (not under `app/dist/`, so the public listener cannot serve it):

```
dist-mail/<mail>/<language>.json   {"subject","html","text"}, and "words" for account_changed
dist-mail/index.json               {"default":"en","etags":{"<mail>":{"<language>":"\"<sha256>\""}}}
```

The container answers `GET /_mail/<mail>?lang=<tag>` on its inner listener with the file of the tag's first part in small letters (`de-CH` gives `de`), else of `default`, with the ETag of `index.json`, and `304` when `If-None-Match` is that ETag. `<mail>` must be a name in `index.json`. It runs nothing else. `pick` in the script is this rule; the container is `serve/` of yggdrasil.

## Words for a value

Heimdall sends `what` as a word: `password`, `email`, `passkey_added`, `passkey_removed`, `totp_added`, `totp_removed`, `identity_added`, `identity_removed`, `key_added`, `key_removed`, `account_deleted`, `signin_attempt`. The answer for `account_changed` therefore carries the sentences of `what.json` for its language:

```
{"subject", "html", "text", "words": {"what": {"<word>": "<sentence>"}}}
```

The mail service of Odin puts the sentence in place of the word before it fills the template.

`account_deleted` is sent to a sealed address without `lang`, so it comes in the installation's default language.

## Rules

- No script, form or remote picture but `brand_logo_url` and `brand_logo_dark_url`. Only one of the two shows, but a mail program may fetch both. The only link address is `{{link}}`, also shown as text.
- Text colours are fixed for contrast. `brand_color` frames the button and never carries text. The second style block makes it dark enough on a light card and light enough on a dark one. A mail program that does not know the rule shows `mark` of `colors.json`.
- Dark mode is a style block; a mail program that ignores it shows the light mail.
- With an empty `brand_logo_url` there is no picture; some mail programs may show an empty box.
- A relative `brand_logo_url` does not load in a mail.

## Test

`npx vitest run app/src/mail.test.ts`

## Not finished

Not sent through a mail server and not tried in mail programs.
