# Changelog

## [Unreleased]

- Pay for Dew with PayPal on the web, where the node offers it.

- Show invitation results and payment-data problems as dismissible toasts at the top right. Remove the loading text.

- Encode native and Android provider messages with the shared JSON host codec.

- Present Dew's balance, top-up and invitation features in a concise README,
  with developer details in linked documentation.
- Load matching Dew app files after an update, even when the browser still has the previous startup script cached.

- Show the Monero and other-coin payment cards after sign-in or through a top-up link. A signed-out visitor sees the price and one sign-in prompt, without repeated text.

- Give Dew its own look: a blue header with your balance, Material cards, buttons and fields, a clear amount picker and matching light and dark colors.

- Keep `/invite` and `/referrals` on the referral screen when opened directly on Cloudflare Pages.

- Restore the hosted Dew app with the current web bundle, shared Entity sign-in, signed balance and deposit reads, wallet links, and the Mesh referral dashboard and claims. Keep invitation codes and source restrictions through sign-in and reloads.

- Update the installed Dew app and browser service to the shared SDK generation 10 packages.

- Require the Dew provider's app-signing identity for Android account and service requests.

- Port Dew’s shared service and interface to Tao. Linux, Android and the browser resolve the current Dew installation by its API and stable application ID.

- Run signed referral browser integration against the native Mesh server with a disposable database.

- Build the top-up page and Profile header from the shared Tao TypeScript entry point on Linux, Android and the browser.

- `make web-test` builds the browser interaction fixture and exercises the standalone PWA landing page.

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
