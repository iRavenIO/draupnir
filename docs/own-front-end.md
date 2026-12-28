# Build your own front end

Each product has its own Odin on its own subdomain, with its own accounts and its own sign-in. No sign-in is
shared between products. The portal in this repository is the front end that comes with Odin. A product may
put its own in its place. This page says what that front end has to do.

`sample/` is a small one in plain HTML and one script. It signs in with a password or a mailed code, shows the
name and the sessions, and signs out. Start from it or from the portal.

Three things are fixed:

- **Serve it at the installation's base address.** Heimdall refuses sign-in calls from any other origin.
- **Keep `/callback` and `/signed-out`.** The server sends people there and nowhere else.
- **Carry the mail templates.** Odin fetches the mails to users from the front end's image.

The full contract of every route is in `api/heimdall.yaml` and `api/odin.yaml`.

## 1. Pages you must have

Heimdall and its mails send people to these addresses.

| Path | Who sends people there | What it does |
|---|---|---|
| `/signin?txn=` | `GET /heimdall/authorize`, for every application | the steps of a sign-in |
| `/callback` | your own sign-in | takes the code and gets the tokens |
| `/account/security?refused=` | Heimdall, after a provider was to be linked (from 0.5.3) | shows the account. With `refused`, nothing was linked: `identity_taken` means that the sign-in belongs to another account here, `forbidden` that the person stopped at the provider |
| `/register?invite=` | the mail of an invitation | makes an account |
| `/verify?token=`, with `&txn=` during a sign-in | the mail that proves an address | proves the address |
| `/reset?token=` | the mails that set a password | sets the password |
| `/error?code=`, sometimes with `&txn=` | an outside provider that failed | says why, and leads back to the sign-in |
| `/signed-out` | `GET /heimdall/logout` | says that it is done |

`/` is yours. Other applications also sign in at your `/signin`, so it must know every state in section 3.

## 2. The brand

Read `GET /odin/v1/brand` before the first page (`loadBoot` and `readBrand` in `app/src/boot/publicSettings.ts`).

- `name`: show it as text. When it is empty, use a name of your own.
- `logo_url` and `logo_dark_url`: use only a path of this origin or an `https` address. Empty means none.
- `color`: use it only when it is `#` and six digits. Check that words on it can be read, or use it for lines only.
- When there is no answer, show the page without the brand. Nobody is kept from signing in by it.

`GET /odin/v1/portal` has the languages, the words and links of the sign-in page, and the parts that are shown.
`GET /odin/v1/install` says whether the installation is ready: people sign in when `state` is `installed`.

## 3. Signing in

The files are in `app/src/pages/signin/`, and `oidc.ts` is in `app/src/auth/`.

| Step | Route | In the portal |
|---|---|---|
| Begin | `GET /heimdall/authorize` as a page, with `client_id=cli_draupnir`, `redirect_uri=<origin>/callback`, `response_type=code`, `scope=openid profile email offline_access`, `state`, `code_challenge` and `code_challenge_method=S256` | `signIn` in `oidc.ts` |
| Read where the sign-in stands | `GET /heimdall/v1/signin/transaction/{id}` | `getTransaction` in `transaction.ts` |
| Passkey | `POST /heimdall/v1/signin/passkey/options`, then `POST /heimdall/v1/signin/passkey/verify` with `credential` | `SignIn.tsx` |
| Outside provider | `GET /heimdall/v1/signin/sso/{provider}` as a page, with `?txn=` | `SignIn.tsx` |
| Password | `POST /heimdall/v1/signin/password` with `email`, `password` | `SignIn.tsx` |
| Mail a code | `POST /heimdall/v1/signin/email-code/send` with `email` | `SignIn.tsx` |
| Use the code | `POST /heimdall/v1/signin/email-code/verify` with `code` | `SignIn.tsx` |
| State `second_factor` | `POST /heimdall/v1/signin/totp` with `code` | `SecondFactor.tsx` |
| State `verify_email` | `POST /heimdall/v1/register/resend` mails the link again | `Verify.tsx` |
| State `consent` | `POST /heimdall/v1/signin/consent` with `allow` | `Consent.tsx` |
| State `ready` | `POST /heimdall/v1/signin/finish`, then go to `redirect_to` | `useTransaction` in `useTransaction.ts` |
| Get the tokens | `POST /heimdall/token` as a form: `grant_type=authorization_code`, `client_id`, `redirect_uri`, `code`, `code_verifier` | `begin` in `oidc.ts` |
| Renew them | `POST /heimdall/token` as a form: `grant_type=refresh_token`, `client_id`, `refresh_token` | `refresh` in `oidc.ts` |
| Sign out | `POST /heimdall/revoke` as a form: `token` (the refresh token), `client_id`; then `GET /heimdall/logout` as a page, with `client_id` | `signOut` in `oidc.ts` |

Every `POST` in this table under `/heimdall/v1/` also takes `transaction`. The password, the code, the passkey,
the second factor and `allow: true` answer with the transaction again, and its `state` says the next step.
`allow: false` answers with `redirect_to`.

Making an account, and a forgotten password:

| Step | Route | In the portal |
|---|---|---|
| Make an account | `POST /heimdall/v1/register` with `transaction`, `email`, `password`, `display_name`, and `invite` if there is one | `Register.tsx` |
| Prove the address | `POST /heimdall/v1/register/verify` with `token`; `password` when the answer was `password_required`; `transaction` in the browser that began | `Verify.tsx` |
| Ask for a link | `POST /heimdall/v1/password/forgot` with `email`, `client_id` | `Forgot.tsx` |
| Set the password | `POST /heimdall/v1/password/reset` with `token`, `password` | `Reset.tsx` |

The link of an invitation comes without a sign-in. Begin one, keep the invitation, and show the registration when
the browser is back at `/signin`.

## 4. The account

Each call has the header `Authorization: Bearer <access token>`. The files are in `app/src/pages/account/`.

| Action | Routes | In the portal |
|---|---|---|
| Name and language | `GET /heimdall/v1/me`, `PATCH /heimdall/v1/me` with `display_name` or `locale` | `Profile.tsx`; `app/src/shell/session.tsx` |
| Address | `POST /heimdall/v1/me/email` with `email`, `password` | `Profile.tsx` |
| Password | `POST /heimdall/v1/me/password` with `current`, `new` | `Password.tsx` |
| Passkeys | `GET /heimdall/v1/me/passkeys`, `POST /heimdall/v1/me/passkeys/options`, `POST /heimdall/v1/me/passkeys`, `DELETE /heimdall/v1/me/passkeys/{id}` | `Passkeys.tsx` |
| Authenticator app | `POST /heimdall/v1/me/totp`, `POST /heimdall/v1/me/totp/confirm`, `DELETE /heimdall/v1/me/totp` | `Totp.tsx` |
| Linked providers | `GET /heimdall/v1/me/identities` (`identities`, and from 0.5.3 `available`), `DELETE /heimdall/v1/me/identities/{id}` | `Identities.tsx` |
| Link a provider (from 0.5.3) | `POST /heimdall/v1/me/identities` with `provider`, one of `available`; send the browser to `url` of the answer, if it begins with `https://`. `forbidden` with the reason `sign_in_again` means that the sign-in is older than ten minutes | `Identities.tsx` |
| Sessions | `GET /heimdall/v1/me/sessions`, `DELETE /heimdall/v1/me/sessions/{id}`, and `DELETE /heimdall/v1/me/sessions` for all others | `Sessions.tsx` |
| Keys | `GET /heimdall/v1/me/keys`, `POST /heimdall/v1/me/keys`, `DELETE /heimdall/v1/me/keys/{id}` | `Keys.tsx` |
| Copy of the data | `GET /heimdall/v1/me/export` | `Data.tsx` |
| Delete the account | `DELETE /heimdall/v1/me` with `password` | `Data.tsx` |

Some changes need a sign-in of the last ten minutes. The answer is then `403 forbidden` with the reason
`sign_in_again`. Begin a sign-in with `prompt=login`, or send a `code` where the contract takes one.

## 5. What the server decides

- **The ways.** Show only what `ways` says is on, in the order of Odin: passkey, providers, password, code.
- **The next step.** It is the `state` of the last answer. Never skip a step or guess it. A later Heimdall may
  answer a state that your page does not know: say so in a sentence, and do not show an empty page.
- **An unknown address.** Heimdall gives a known and an unknown address the same answer in the same time. Use the
  same words for both, add no wait and no hint, and never say "there is no such account".
- **Where a person returns to.** Heimdall checks the return address against the application. Go only to
  `redirect_to`, and only when it is `https`, this machine, or the scheme of an app with a dot in it
  (`safeRedirect` in `transaction.ts`). Never go to an address from the query.
- **Limits.** After `429` wait as long as `Retry-After` says. Do not try again by yourself.
- **Consent.** Name the application, `client.redirect_host` and every scope. Warn of a scope you do not know.

## 6. Rules for safety

- **One origin.** The sign-in lives by a cookie of the base address. A front end on another address cannot
  replace these pages.
- **Content policy.** The pages load nothing from another origin but the logo. No script and no style stands in
  the page itself. Nobody may frame the pages. The program in section 7 sets the policy, `nosniff` and
  `Referrer-Policy: same-origin`. With another server you must set them.
- **Tokens.** Keep the access token in memory. The refresh token works once, and a second use ends the session.
  The sample keeps it in memory too. The portal keeps it in `sessionStorage` and guards against a copied tab
  (`app/src/auth/tab.ts`). Never use `localStorage`.
- **The address.** Take a code or a token out of the address before you ask for anything.
- **`state`.** Compare it at `/callback` with what this tab sent, and use each code once.
- **Text.** Names of people, applications and providers go in as text, never as markup.
- **Secrets.** Empty the field of a password or a code after each try, and write neither in a log.

## 7. Serve it in place of the portal

Build an image with your files, the mails, and the program of the portal's container. `program` is the stage of
that name in this repository's `Dockerfile`; `dist-mail/` comes from `npm run build`.

```dockerfile
FROM scratch
COPY --from=program /serve /serve
COPY sample/ /files
COPY dist-mail/ /mail
USER 65532:65532
ENTRYPOINT ["/serve", "-files=/files", "-base=/", "-mail=/mail"]
```

1. The entry sends `/` of the product's subdomain to this image in place of the portal's. `/heimdall/`, `/odin/`,
   `/console/` and the other products keep their places.
2. The deployment adds `-odin=<internal address of Odin>`, so that the policy allows a logo on another address.
3. A path without a file answers with `index.html`, so the pages of section 1 are found.
4. Odin fetches the mails at `/_mail/` on the internal port. Without them people get a plain text, and the owner
   gets an alert.
5. Keep the client `cli_draupnir`. It needs no secret and asks for no consent. Heimdall makes its return address
   from the base address. A sign-out always ends at `/signed-out`.

## 8. Try it

`npx playwright test app/e2e/own-front-end.spec.ts` signs in through the sample. It needs Go and no running stack,
because Heimdall's answers are made up from the contract. It fails when the sample calls a route that this page
does not name.
