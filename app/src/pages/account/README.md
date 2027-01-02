# My account

`/account`, `/account/profile`, `/account/security`, `/account/sessions`, `/account/keys` and `/account/data`: what a signed-in user changes about their own account.

Where the setting `odin.portal.home` is an `https://` address, the portal stands beside an app. Then `/account` is a welcome (`../Welcome.tsx`) with one button into that app, and the profile is at `/account/profile`.

## Files

- `Profile.tsx`, `Keys.tsx`: pages. `Security.tsx` puts together `Password.tsx`, `Passkeys.tsx`, `Totp.tsx`, `Identities.tsx`, `Sessions.tsx` and `Data.tsx`; the addresses of sessions and data lead there.
- `judge.ts`: the rules of the judgement; `Judged.tsx` says it. `standing.ts` reads what it is made from, once. `../Home.tsx` shows it too.
- `Line.tsx`: one thing of the account with at most one button.
- `common.tsx`: reading, the words of a refusal, the new sign-in, the kept form, the question before a removal, dates.
- `Once.tsx`: the dialog of a secret that is shown once: a new key, the recovery codes.
- `qr.ts`: the QR code of the authenticator, so that its secret leaves the page for no one. `qr.test.ts`: its known vectors.
- `../../account.test.tsx`: the pages against a fake Heimdall.

## Test

```
npx vitest run app/src/account.test.tsx app/src/security.test.tsx app/src/pages/account
```

## Depends on

`api/client.ts`, `signin/shared.tsx` and `signin/webauthn.ts`, `@iraven/odin-ui`, `locales/`.

## Rules

- A change that asks for a sign-in not older than 10 minutes answers `403` with `sign_in_again`. The page offers a new sign-in, and a code where the route takes one.
- Over that sign-in only what was typed and is no secret is kept, in `sessionStorage`, for the same user, and taken back once. Passwords and codes are never kept.
- With user keys off, only making one is refused; old keys are listed and revoked as before.
- A key "until" a day works that whole day, by the person's own clock. A day that is none makes no key.
- A new key, the authenticator's secret and the recovery codes are shown once and then dropped.
- A `401` with `invalid_credentials` is about the password or code, not the session: the person stays signed in.
- Text from the server is shown as text. Nothing is written to the console.
- In another page's frame the portal shows nothing (`boot/start.tsx`).

## Not finished

- The example call for a key uses `/huginn/v1/models`; it was not run.
- Passkeys and the authenticator were not tried in a real browser. No end-to-end test was run.
