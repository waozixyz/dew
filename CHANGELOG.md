# Changelog

## [Unreleased]

- Port Dew’s shared service and interface to Tao. Linux, Android and the browser resolve the current Dew installation by its API and stable application ID.

- Run signed referral browser integration against the native Mesh server with a disposable database.

- Migrate Dew’s top-up page and the Profile header to native Ziran TSX. The web build uses the TSX entry point and the locked Ziran bbaac5e4, Kryon 71a62c5a and Entity afac03a9 packages.

- `make web-test` builds its own copy of the site with Kryon's test driver in `build/web-test`; the published `build/web` is built without it.

- Sign-in uses the latest Entity, with passphrase-only account backups.

## [0.2.3] - 2026-10-27

- Payments now show under Activity at the bottom of the page, with the day each one arrived and what became of it. The section stays hidden until there is a payment.

## [0.2.2] - 2026-10-27

- Sign in once for every waozi.xyz site: a profile signed in on Arcade, Apfelwurm or here is used by the others in the same browser, and logging out on one logs it out of the shared sign-in.

## [0.2.1] - 2026-10-27

- The Profile opens even when a saved account key on this browser cannot be read; it says so, keeps the key aside and lets you sign in again.

## [0.2.0] - 2026-10-27

- See incoming Monero payments with their confirmations until the Dew is added.
- Read what Dew is and how to pay right away, while the page loads.
- Use the page in German or Spanish, chosen by your browser or ?lang=de / ?lang=es.
- Open a link such as dew.waozi.xyz/?account=ID to top up that account without signing in; the Profile's Top up in the apps opens it for your own account.

## [0.1.0] - 2026-10-27

- Top up Dew at dew.waozi.xyz: sign in with your profile, see your balance, and pay with Monero in any amount or with almost any other coin through Trocador from 100 Dew.
