# Dew

Dew has one installed Tao app identity, `dew`, with API `1` and local release sequence `2`. Its entry is `app.tsx`, written for the current Tao TypeScript/TSX runtime and built only with the checkout's `./ziran` pipeline. The build includes the balance, top-up and referral screens, with English, German and Spanish copy. The hosted Dew PWA presents the same screens through the same host operations. There is no legacy `.zi` or Kryon runtime anywhere in this app.

## Layout

- `app.tsx` — the installed entry. Binds `service("dew-host")`, builds the view and exports `DewService`.
- `ui.tsx` — `createDewView(host, launch)` builds every signal, screen and component once, shared by the installed app and the fixtures.
- `client.ts`, `model.ts`, `pricing.ts`, `referral.ts`, `copy.ts`, `host.ts` — the pure business layer: rates, packs, intents, deposits, accounts, Play verification, referral prefill and receipts.
- `cli.tsx` — the installed per-request endpoint (one request on stdin, one JSON reply on stdout, real provider linked) and the headless `DewService` export the Android provider serves.
- `consumer.ts` — `requestDew` for dependent apps (type-checked, never built here).
- `tests/fixture_app.tsx` — the same view on `tests/fixture_host.ts`, a canned host with node-shaped answers. It has no host service, so it builds for native and web today.
- `site/` — the deployable PWA root: the shell plus `referral.js`, which keeps the invite landing working before the app loads.

## Installed service

Dependent apps call the running installation through the generic installed app request (`service("dew")` from `ziran/host`, or `requestDew` from `consumer.ts`, which is a thin wrapper). The runtime binds it to the installed `DewService(request: string): string` and presents the same running instance for navigation commands; a pure installed service image answers only through the `dew-cli` endpoint declared in `ziran.toml`, which links the real provider per request. Treat an unavailable service as unavailable. The host installs a single current Dew artifact and resolves consumers by app ID and API instead of bundling Dew in every app.

| Request | Result |
| --- | --- |
| `api` | `{"id":"dew","api":1}` |
| `balance` | `{"connected":true,"units":1234567}` for a known balance in integer millionths. A connected account starts at `-1` until the node answers. A disconnected account returns `connected:false`, `units:0`, and has no displayable balance. |
| `balance-text` | The formatted balance in `text`, including an em dash for an unknown or disconnected balance. |
| `refresh` | `{"status":"queued"}`. The host refreshes the active account. |
| `topup` | Selects the top-up screen and answers `{"status":"ready"}`. Source-edition restrictions still apply. |
| `topup-intent:WHOLE_DEW` | Returns the current payment intent when the address is available and the source allows funding. The intent carries the address, rate, confirmations, amount and payment links. |
| `referral` or `referrals` | Opens the referral dashboard. |
| `referral:CODE` | Opens the dashboard with the code prefilled. The user still reviews the disclosure and accepts explicitly. |
| `claim:REWARD` | `pending`, `signin`, `busy` or `failed` in `status`. |
| `claim-status` | The pending status or the host's terminal `done`, `failed` or `ineligible`. `done` includes the reward name, `units`, `balance` and `credited` from the server. |
| `play-pricing:JSON` | Pass `{ "state": { "products": [...] }, "product": "dew_100" }` for the savings percentage and best product using Play's actual prices. |

The format and intent functions in `model.ts` include `DewFormat`, `balanceText`, `parseAccount`, `parseRates`, `parseFunding`, `parseDeposits`, `packAtomic`, `dewAtLeast`, `otherCoinMinimum` and `topupIntent`. `pricing.ts` exposes the five Play packs, verification intent and savings functions. `referral.ts` exposes `referralPrefill`, `referralCode` and the receipt parser. Host implementations and tests can import these pure functions, or construct the controller with `createDew(host)` from `client.ts`. Dependent apps use the installed service for account and navigation state.

## Host interface

`host.ts` defines the injected `AccountProvider`, `BalanceProvider`, `TransferProvider` and `ClaimsClient`. All account identity and network results enter through this boundary. The host keeps the profile keys, signs requests for the active account, validates its own edition rules, and delegates referral operations to Entity's referrals service and Mesh. Dew imports neither of them.

The Tao entry binds `service("dew-host")` and exchanges JSON strings `{ "operation": "…", "data": … }`, answering `undefined` for async work in progress. The PWA expects `window.DewHost(operation, data)` from its embedding host before startup. The browser host can return promises for transfers and referral requests. Profile and balance reads are synchronous snapshots in both hosts.

| Operation | Data and response |
| --- | --- |
| `launch` | Optional startup `{path,query}`. Supply decoded query fields such as `account`, `lang`, `ref`, `app` and `platform`. |
| `profile`, `signin`, `profile-open` | Read `{accountID,name,language,platform}` or open the host sign-in/profile. |
| `balance`, `refresh` | `{owner}`. Read `{connected,units}` or request a fresh balance, with duplicate background requests coalesced by the host. |
| `signed` | `{owner,request:{method,path,body}}`. Authenticated storage-plan, personal address and deposit reads. |
| `public` | `{method,path,body}`. Read the Waozi node rates or a public Monero recipient address. |
| `referrals` | `{owner,cursor}`. Return `{summary,page}` from the referrals service. The first cursor is empty. Summary and page are the parsed Mesh referral responses. |
| `accept`, `referral-status` | `{owner,code,sourceApp,platform}` for explicit acceptance, `{owner}` to poll the result. Keep retries idempotent on the server. |
| `claim`, `claim-status` | `{owner,reward}` to start a reward claim and `{owner}` to read its status. |
| `open`, `copy` | On Tao, `{url}` opens the user's chosen payment handoff and `{value}` copies the selected value. The PWA uses its browser APIs. |

Network and claim replies use `{state,code,body}` with a parsed JSON body. `pending` means a host operation is in progress. `done` carries an HTTP status. Polling the same read must finish the original operation or read its completed result. No pending referral is automatically accepted or resubmitted. The balance refresh after a receipt re-reads the ledger. The node remains the only authority that grants, spends, or reverses Dew.

### `dew-host` provider contract

The app owns its provider under `host/dew-host/`: `service.json` names the initializer and the per-target provider, and the Makefile exports `ZIRAN_SERVICE_PATH=apps/waozi/dew/host`, which the current `./ziran` compiler resolves first for this app only. The native provider (`native.c`) performs the real operating-system work: libcurl requests, OpenSSL ML-DSA-44 signing and the account documents under `$XDG_DATA_HOME/ziran/dew-host/`. Desktop URL handoffs and clipboard writes go through the weak platform seams in `platform.h` (`dew_open_url` for the `xdg-open` handoff, `dew_clipboard_copy` for the running X11 session, `dew_http_perform` for libcurl). The web provider (`web.ts`) needs a `prepare()` returning `{call, dispose}` where `call(request)` accepts the JSON `{operation,data}` string and answers the JSON reply string (or `undefined` while async work is in progress), delegating to `window.DewHost(operation, data)`. Fixture builds bind no services, so they build without the provider; the provider builds fail precisely when the descriptor is missing or invalid.

### Android provider

`make -f apps/waozi/dew/Makefile android-provider` builds `build/dew-provider.apk` from the same `cli.tsx` image: package `org.ziranlang.dew`, one exported `ContentProvider` (`com.ziran.modules.DewProvider`) with authority `org.ziranlang.installedapp.dew` and meta-data `org.ziranlang.installed-api` `1`, exactly the contract in `modules/app/README.md`. The descriptor's `android` block compiles `native.c` unchanged together with `android.c`, which overrides the platform seams with the JVM: HTTPS through the system certificate store (`DewHost.http`), `ACTION_VIEW` handoffs (`DewHost.open`) and system clipboard writes (`DewHost.copy`). ML-DSA-44 signing, storage and all business steps stay in the shared C implementation; the provider bootstraps the headless runtime from `assets/app.zx`, sets `XDG_DATA_HOME` to its files directory and serves one `DewService` request per IPC call under the same identity check (`id` string extra, `api` numeric extra read as any integer-valued number — the adb `content` tool parcels a Long on some platforms — and the `reply` Bundle key). A seam the platform cannot answer answers `unavailable`, never a fabricated success.

### `dew-cli` per-request endpoint

A pure installed Dew service image links no providers, so the POSIX registry invokes the installed Dew-owned endpoint instead of bundling a provider or keeping a daemon. `cli.tsx` builds with the same real provider into `build/dew-cli`: the registry writes exactly one DewService request to its standard input and reads exactly one JSON reply from its standard output. The provider answers the `stdin` operation with the raw request bytes (`done`, code 200; code 413 when the request exceeds 65536 bytes), and the endpoint answers `{"status":"empty"}` or `{"status":"oversized"}` when no usable request arrived. Every usable request produces the `DewService` reply string and exit status 0, so callers branch on the JSON reply only. The binary performs real work per invocation: rates reads, signed plan and address reads, referral operations and clipboard or browser handoffs, without any pending state beyond that request.

The node supplies the conversion rate and confirmation requirement. Other-coin payments require at least 100 Dew and 0.01 XMR, whichever costs more at the current rate. The Trocador handoff pays the same Monero address. Platform attribution is carried with a pending invitation, including across PWA reloads. For store or unknown platform hints, invitations and the dashboard remain available and direct web funding stays disabled. The welcome message requires a server receipt for the once-only 20 Dew gift. The disclosure covers the one-inviter rule, acceptance visibility and the inviter's ongoing 5% earnings.

## Local build and verification

Run from the Tao checkout root (`/mnt/storage/Projects/tao`).

```sh
make -f apps/waozi/dew/Makefile check        # tsc + ./ziran check app, fixture, consumer
make -f apps/waozi/dew/Makefile build        # ./ziran build app.tsx -> build/dew.zx
make -f apps/waozi/dew/Makefile fixture      # business-layer parity checks on node
make -f apps/waozi/dew/Makefile native-run   # fixture app built --target native, run on a private Xvfb
make -f apps/waozi/dew/Makefile web-test     # fixture app built --target web + browser tests
make -f apps/waozi/dew/Makefile web          # the installed PWA with the dew-host web provider
make -f apps/waozi/dew/Makefile web-service  # build/dew-service.js provider bundle + install.json record
make -f apps/waozi/dew/Makefile app-native   # installed app image --target native with the real provider
make -f apps/waozi/dew/Makefile cli          # build/dew-cli per-request endpoint with the real provider
make -f apps/waozi/dew/Makefile android-provider  # build/dew-provider.apk shared installation
make -f apps/waozi/dew/Makefile test         # check + build + fixture + native-run + web targets via Web.mk
```

The Tao artifact is `build/dew.zx` under this app. `check` uses the checkout's TypeScript compiler and the current `./ziran check` (no legacy compiler). `fixture` exercises the controller and every ported model/pricing/referral parity rule with canned node JSON: exact balance text, thirds rounding, floors, typed amounts, USD estimates, deposit and account parsing, Play savings ties and the referral receipt followed by a separately updated node balance.

`native-run` builds `tests/fixture_app.tsx` with the current `./ziran build --target native` into `build/native-fixture/dew-fixture` and runs it on a private Xvfb display with the desktop environment scrubbed, checking that the UI stays alive. `web-test` builds the same fixture with `--target web` (the current pipeline emits the runtime and service providers; no Kryon frontend) and drives it with the Python CDP tests: balance, rate, address copy, typed amounts, deposit list, handoff and the referral review/accept/pagination flows, plus the standalone PWA landing on the real `site/` files.

The checked Tao runtime uses `number`, so the Tao JSON boundary rejects non-integer and unsafe integer amounts; the shared model reports such inputs as invalid instead of guessing. Monero and Trocador amounts always price from the same node quote.

## Registry and theme coordination

The registry owns resolution of ID `dew`, API compatibility, the monotonic release sequence and opening the same installation for dependent apps. Register the `DewService` export and inject the `dew-host` provider. `app.tsx` attaches the shared Material `systemTheme` class, style and frame handler. Tao supplies the `theme` service through its existing platform runtime. The PWA uses the same host account boundary through its site wrapper.
