# Draupnir

The portal of Odin, for a tenant's users: sign-in, registration and their own store.

Draupnir is one part of Odin, a platform for one tenant that gives an application sign-in, a model gateway, traces, and each user's own encrypted data. What Odin does and how to install it is on [odin.iraven.io](https://odin.iraven.io).

## Status

In use: the pages of signing in, [My account](app/src/pages/account/README.md), "My usage", "Who saw my data", [the safe](app/src/pages/safe/README.md) with notes, files, the trash and the sections that an owner designs, and the [mail templates](mail/README.md). The words are in English, Dutch and German. To put a front end of your own in its place, read [docs/own-front-end.md](docs/own-front-end.md).

## Working on it

You need Node 22.22.2 or later. Clone this repository and [yggdrasil](https://github.com/iRavenIO/yggdrasil) side by side: the design package is read from `../yggdrasil/packages/ui`. After a change there, remove `node_modules/@iraven` and run `npm install`. When its dependencies changed too, the lock file still names the old ones: run `npm uninstall @iraven/odin-ui`, put the line back in `package.json`, and run `npm install`.

```
npm install
npm run check
npm test
npm run build
npm run e2e          # after the build; needs Go and Chromium, no installation
```

## Consent

The page shows the application's name, apart and as text, and what it asks, in words. It follows only an https address, http on this machine, or an application's own scheme with a dot in it. Beside the name it says where the user returns to (`client.redirect_host`), here and on the sign-in page. Without it nothing can be allowed, only refused.

## Look

Every value of the look comes from the design package. `npm run check:tokens` fails on a raw colour, size, radius, font, shadow or time in `app/`, and on a name the package does not have. It fails too on a value or a name of the look before (`scripts/old-look.json`, a copy of the one in yggdrasil). What may stay is in `scripts/token-exceptions.json`, each with its reason. What the design asks of a part and the package does not do yet is in `app/src/look.css`.

The pages before signing in stand on one card (`app/src/shell/SignInCard.tsx`) and ask one question at a time. The address is asked first and is sent only with the password or for a code, so no page tells whether it is known.

## Brand

An owner sets a name, a colour and a logo for light and for dark (`app/src/boot/publicSettings.ts`). Without a dark logo the first stands on both. The design package makes the shades of the colour and the word on it. The main button takes the nearest shade of the same hue that is seen on the card and in a dialog (`app/src/boot/brand.ts`), for each theme: so a dark colour is lighter on dark, and a pale one deeper and fuller on light. The small icon, the touch icon and the manifest are Odin's until there is a logo (`app/src/boot/marks.ts`). The theme is System, Light or Dark, and System until somebody chooses.

## Browser tests

`e2e` runs the built portal on yggdrasil's [serve](https://github.com/iRavenIO/yggdrasil/tree/main/serve) with made-up answers and fails on a request to another origin. The pages are measured without the room that they keep for a scroll bar (`withoutBarRoom` in `serve.ts`), since its width depends on the system. `e2e:origin` is the part of it without the safe. With `SHOTS=<folder>` the pages are kept as pictures.

`signin.spec.ts` opens every page before signing in with four test brands, in light and dark, and computes the contrast of what is painted. `pictures.spec.ts` keeps a picture of every view, light and dark, wide and on a phone; it does nothing without `PICTURES=<folder>`.

## Map

`app/` the portal, `mail/` the mail templates, `locales/` the words, `api/` pinned copies of the API descriptions, `scripts/` the checks and builds.

## Container

`Dockerfile` needs the yggdrasil source as a second build context: `--build-context yggdrasil=../yggdrasil`. The image holds the built pages, the built mails and `serve`, with no shell, not root, for a read-only file system.

## Licences

`scripts/licence-tools.json` names the tools of the build and the tests whose licence is not allowed for what is shipped; `npm run check:licences` builds the portal and fails if a file of one is in it.

## Licence

Apache License 2.0. See [LICENSE](LICENSE).

The iRaven raven mark was drawn for iRaven. © iRaven. It is not covered by the Apache licence of the code.
