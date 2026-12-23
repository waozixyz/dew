import { createDew } from "../client";
import { fill, topupCopy } from "../copy";
import { hostFromCall } from "../host";
import {
  DewFormat,
  Piconero,
  balanceText,
  fields,
  otherCoinMinimum,
  packAtomic,
  payPalCents,
  parseAccount,
  dewAtLeast,
  parseDeposits,
  parseFunding,
  parseRates,
  topupIntent,
  typedDew,
  usdValue
} from "../model";
import { playBest, playSavings, playVerification, playVerified } from "../pricing";
import { directFunding, referralCode, referralPrefill } from "../referral";

const owner = "1".repeat(64);
const inviter = "2".repeat(64);
const address =
  "8AbCdEfGhJkAbCdEfGhJkAbCdEfGhJkAbCdEfGhJkAbCdEfGhJkAbCdEfGhJkAbCdEfGhJkAbCdEfGhJkAbCdEfGhJkAbCd";
let activeOwner = owner;
let nodeBalance = 1234567;
let welcomeReceipt = false;
let claims = 0;
let refreshes = 0;
let transfers = 0;
let payPalAnswer: { state: string; code: number; body: unknown } = pending();
let payPalAsked: unknown = null;
let payPalStatus = "pending";
const quote = JSON.parse(
  '{"xmr_usd_cents":59078,"xmr_atomic_units":1000000000000,"token_units":10000000000}'
) as unknown;
const funding = {
  account_id: owner,
  asset_id: "waozi:token",
  network: "mainnet",
  address,
  rate: { xmr_atomic_units: 1000000000000, token_units: 10000000000 },
  confirmations_required: 10,
  minimum_atomic_amount: 1
};

function ok(body: unknown) {
  return { state: "done", code: 200, body };
}

function pending() {
  return { state: "pending", code: 0, body: null };
}

function expect(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

const dew = createDew(
  hostFromCall((operation, value) => {
    const input = fields(value);
    if (operation === "profile") {
      return {
        accountID: activeOwner,
        name: "Fixture profile",
        language: "en",
        platform: "web"
      };
    }
    if (operation === "balance") {
      return { connected: true, units: -1 };
    }
    if (operation === "refresh") {
      refreshes++;
      return null;
    }
    if (operation === "public") {
      transfers++;
      const request = fields(input.request);
      expect(
        request.method === "GET" && request.body === "",
        "read-only public request"
      );
      if (request.path === "/api/v1/rates") {
        return ok(quote);
      }
      if (request.path === "/api/v1/tokens/purchases/monero/address/fixture") {
        return ok({ ...funding, alias: "Fixture alias" });
      }
    }
    if (operation === "signed") {
      const request = fields(input.request);
      expect(
        input.owner === activeOwner && request.method === "GET",
        "owner-scoped signed read"
      );
      if (request.path === "/api/v1/storage/plan") {
        return ok(
          JSON.parse(
            JSON.stringify({
              account_id: activeOwner,
              asset_id: "waozi:token",
              units_per_dew: 1000000,
              enabled: false,
              free_bytes: 100,
              used_bytes: 0,
              plan: { balance: nodeBalance, limit_bytes: 100, expires_at: 0 },
              plans: []
            })
          ) as unknown
        );
      }
      if (request.path === "/api/v1/tokens/purchases/monero/address") {
        transfers++;
        return ok(funding);
      }
      if (request.path === "/api/v1/tokens/purchases/paypal") {
        return ok({
          available: true,
          minimum_dew: 100,
          maximum_dew: 5000,
          orders: [
            {
              id: "ab".repeat(16),
              status: payPalStatus,
              dew: 100,
              usd_cents: 591,
              created_at: "2026-12-23T10:00:00Z"
            },
            { id: "not an id", status: "credited", dew: 100, usd_cents: 591 }
          ]
        });
      }
      if (request.path === "/api/v1/tokens/purchases/monero/deposits") {
        return ok({
          deposits: [
            {
              amount_atomic: 50000000000,
              confirmations: 2,
              status: "confirming",
              first_seen_at: "2026-10-27T12:00:00Z"
            }
          ]
        });
      }
    }
    if (operation === "paypal") {
      payPalAsked = input.purchase;
      return pending();
    }
    if (operation === "paypal-status") {
      return payPalAnswer;
    }
    if (operation === "accept") {
      expect(
        input.owner === owner &&
          input.code === "TEST_CODE" &&
          input.platform === "play",
        "explicit review, owner, and source"
      );
      claims++;
      return pending();
    }
    if (operation === "referral-status") {
      return welcomeReceipt
        ? ok({
            status: "bound",
            referrer_id: inviter,
            welcome_units: 20000000,
            welcome_receipt_id: "fixture-welcome"
          })
        : pending();
    }
    if (operation === "claim") {
      return pending();
    }
    if (operation === "claim-status") {
      return ok({
        status: "done",
        reward: "fixture.reward",
        units: 5000000,
        balance: 26234567,
        credited: true
      });
    }
    throw new Error("Unexpected fixture operation " + operation);
  })
);

expect(
  JSON.parse(dew.service("balance")).units === -1,
  "a connected account has unknown balance until node data"
);
const direct = referralPrefill("/", {});
const topup = dew.topup(0, 500, direct);
expect(balanceText(topup.balance) === "1.234567", "ledger millionths display exactly");
expect(
  topup.intent !== undefined &&
    topup.intent.address === address &&
    topup.intent.minimumDew === 100,
  "personal address and Trocador floor"
);
expect(
  topup.intent?.monero === "monero:" + address + "?tx_amount=0.05&tx_description=Dew",
  "wallet amount uses rate"
);
expect(
  topup.intent?.trocador.includes("amount=0.05") === true,
  "other-coin handoff uses the same address and quote"
);
expect(topup.deposits?.[0].confirmations === 2, "node confirmation progress");
const copy = topupCopy("en");
const confirmations = fill(
  copy.confirmations,
  String(topup.funding?.confirmations),
  String((topup.funding?.confirmations ?? 0) * 2)
);
expect(
  confirmations ===
    "Dew arrives after 10 confirmations, about 20 minutes after you send.",
  "confirmation copy"
);
const rate = topup.funding?.rate ?? { atomic: 0, units: 0 };
expect(
  DewFormat(packAtomic(10000, rate), Piconero, "XMR") === "1 XMR",
  "node rate is 10,000 Dew per XMR"
);
expect(
  otherCoinMinimum({ atomic: 1000000000, units: 1000000 }) === 100,
  "100 Dew floor remains at a higher rate"
);
expect(
  dew.topup(1000, 99, direct).intent?.trocador === "",
  "below-minimum Trocador hidden"
);
expect(
  dew.topup(2000, 100, direct, "fixture").funding?.alias === "Fixture alias",
  "guest recipient lookup"
);

// PayPal: the price is rounded up, the outcome comes only from the node.
expect(
  topup.payPal?.payments.length === 1 &&
    topup.payPal.payments[0].day === "2026-12-23" &&
    topup.payPalState === "",
  "the PayPal offer lists valid payments"
);
expect(
  payPalCents(100, { rate, usdCents: 35460 }) === 355 &&
    payPalCents(500, { rate, usdCents: 35460 }) === 1773 &&
    payPalCents(5000, { rate, usdCents: 35460 }) === 17730 &&
    payPalCents(100, { rate, usdCents: 0 }) === -1,
  "PayPal prices match the node's"
);
dew.buyWithPayPal(99, "de");
dew.buyWithPayPal(5001, "de");
expect(payPalAsked === null, "amounts outside the PayPal range are not sent");
dew.buyWithPayPal(100, "de-DE");
expect(
  JSON.stringify(payPalAsked) === '{"dew":100,"usd_cents":591,"language":"de"}' &&
    dew.topup(2100, 100, direct).payPalState === "opening",
  "the purchase carries the shown price"
);
for (const [code, state] of [
  [201, ""],
  [409, "price"],
  [429, "limit"],
  [502, "failed"]
] as [number, string][]) {
  dew.buyWithPayPal(100, "de");
  payPalAnswer = { state: "done", code, body: null };
  expect(
    dew.topup(2200, 100, direct).payPalState === state,
    "PayPal answer " + String(code)
  );
}
const refreshed = refreshes;
payPalStatus = "credited";
expect(
  dew.topup(2300, 100, direct).payPal?.payments[0].status === "pending" &&
    refreshes === refreshed,
  "PayPal is not asked in every frame"
);
expect(
  dew.topup(30000, 100, direct).payPal?.payments[0].status === "credited" &&
    refreshes === refreshed + 1,
  "a settled payment refreshes the balance"
);
expect(
  dew.topup(30100, 100, referralPrefill("/", { platform: "play" })).payPal ===
    undefined && dew.topup(30200, 100, direct, "fixture").payPal === undefined,
  "no PayPal in store editions or for guests"
);

const store = referralPrefill("/invite/TEST_CODE", { app: "inbe", platform: "play" });
expect(
  !referralPrefill("/referrals", {}, store).fundingAllowed &&
    referralPrefill("/", { ref: "TEST_CODE" }).code === store.code,
  "query prefill and platform persistence"
);
const before = transfers;
expect(
  dew.topup(3000, 500, store).intent === undefined &&
    transfers === before &&
    claims === 0,
  "restricted source and prefill avoid payment and claim calls"
);
const review = dew.reviewReferral("TEST_CODE", store);
expect(review !== undefined && claims === 0, "manual review makes no claim");
if (!review) {
  throw new Error("No review");
}
expect(
  dew.acceptReferral({ ...review, code: "OTHER" }).status === "failed" && claims === 0,
  "mismatched review is declined"
);
expect(
  dew.acceptReferral(review).status === "pending" &&
    claims === 1 &&
    dew.pollReferral().receiptID === "",
  "pending has no gift"
);
expect(
  dew.acceptReferral(review).status === "pending" && claims === 1,
  "pending claim is sent once"
);
welcomeReceipt = true;
const receipt = dew.pollReferral();
expect(
  receipt.welcomeUnits === 20000000 &&
    receipt.receiptID === "fixture-welcome" &&
    refreshes > 0,
  "server receipt confirms the welcome gift"
);
expect(
  dew.reviewReferral("OTHER", store) === undefined && claims === 1,
  "confirmed referral binds this account once"
);
expect(
  balanceText(dew.balance()) === "1.234567",
  "Dew never adds receipt units locally"
);
nodeBalance = 21234567;
expect(
  balanceText(dew.topup(4000, 500, store).balance) === "21.234567",
  "updated balance comes from node JSON"
);
expect(
  JSON.parse(dew.service("claim:fixture.reward")).status === "pending",
  "reward queues through host"
);
expect(
  JSON.parse(dew.service("claim-status")).units === 5000000,
  "reward response is authoritative"
);
activeOwner = inviter;
expect(
  dew.pollReferral().receiptID === "" &&
    JSON.parse(dew.service("balance")).units === -1,
  "switch clears account-scoped state"
);

const prices = {
  products: [
    { id: "dew_10", price: "$1", micros: 1000000, currency: "USD" },
    { id: "dew_100", price: "$9", micros: 9000000, currency: "USD" },
    { id: "dew_500", price: "$40", micros: 40000000, currency: "USD" }
  ],
  package: "xyz.waozi.inbe",
  purchases: [{ product: "dew_100", token: "abcdefghijklmnop.Token-1_2" }]
};
expect(
  playSavings(prices, "dew_100") === 10 && playBest(prices) === "dew_500",
  "Play savings use actual local quotes"
);
expect(
  playVerification(prices)?.product_id === "dew_100" &&
    !playVerified(false, 503, "busy") &&
    playVerified(false, 400, "purchase already consumed"),
  "Play verification keeps purchases until the node approves"
);

// Parity checks ported from the legacy native model tests. All values are
// computed with IEEE doubles; the signed 64-bit overflow cases stay behind.
const thirdsRate = parseRates({
  xmr_atomic_units: 1000000000000,
  token_units: 3000000000,
  xmr_usd_cents: 0
})?.rate ?? { atomic: 0, units: 0 };
expect(
  parseRates({}) === undefined &&
    parseRates({ xmr_atomic_units: 1000000000000 }) === undefined,
  "incomplete rate JSON is rejected"
);
expect(
  parseRates({
    xmr_atomic_units: 1000000000000,
    token_units: 10000000000,
    xmr_usd_cents: 0
  })?.usdCents === 0,
  "a zero USD quote stays valid"
);
expect(
  packAtomic(1, thirdsRate) === 333333334,
  "one third of a piconero rounds up so no Monero is lost"
);
expect(
  packAtomic(0, thirdsRate) === -1 && packAtomic(10000000, thirdsRate) === -1,
  "pack sizes outside 1..9999999 Dew are rejected"
);
// Doubles boundary: 9999999 Dew at a third of a piconero exceeds 2^53.
expect(
  packAtomic(9999999, thirdsRate) === -1,
  "double overflow reports -1 instead of a wrong amount"
);
const flatRate = parseRates({
  xmr_atomic_units: 1000000000000,
  token_units: 10000000000,
  xmr_usd_cents: 0
})?.rate ?? { atomic: 0, units: 0 };
expect(
  dewAtLeast(10000000000, flatRate) === 100,
  "0.01 XMR buys exactly 100 Dew at 10,000 Dew per XMR"
);
expect(
  dewAtLeast(10000000001, flatRate) === 101,
  "dewAtLeast rounds up to the next whole Dew"
);
expect(
  typedDew("1234567") === 1234567 &&
    typedDew("12a") === 0 &&
    typedDew("12345678") === 0 &&
    typedDew("-5") === 0,
  "typed amounts are up to seven whole digits"
);
expect(
  usdValue(3000000000000000, 59078) === "$1772340.00" &&
    usdValue(1000000000000, 5) === "$0.05" &&
    usdValue(0, 59078) === "",
  "USD estimates format whole cents from the same node quote"
);
expect(
  fill("a%1b%2c%3", "1", "2", "3") === "a1b2c3" && fill("%4 stays", "x") === "%4 stays",
  "fill replaces the three markers and keeps unknown ones"
);

const fundingBody = {
  account_id: owner,
  asset_id: "waozi:token",
  network: "mainnet",
  address,
  rate: { xmr_atomic_units: 1000000000000, token_units: 10000000000 },
  confirmations_required: 10,
  minimum_atomic_amount: 1
};
const flatFunding = parseFunding(fundingBody, owner);
expect(flatFunding !== undefined, "well-formed funding parses");
if (!flatFunding) {
  throw new Error("No funding");
}
expect(
  parseFunding({ ...fundingBody, alias: "x".repeat(40) }, owner)?.alias === "" &&
    parseFunding(fundingBody, "")?.account === owner,
  "funding keeps exact aliases and accepts the account without an owner bound"
);
expect(
  parseFunding({ ...fundingBody, asset_id: "other:token" }, owner) === undefined &&
    parseFunding({ ...fundingBody, network: "stagenet" }, owner) === undefined &&
    parseFunding({ ...fundingBody, address: "4short" }, owner) === undefined &&
    parseFunding(fundingBody, inviter) === undefined,
  "funding requires the waozi asset, mainnet, a valid address and the owner"
);
const deIntent = topupIntent(flatFunding, 100, "de", true);
expect(
  deIntent !== undefined &&
    deIntent.monero === "monero:" + address + "?tx_amount=0.01&tx_description=Dew",
  "the German intent pays 0.01 XMR to the personal address"
);
expect(
  deIntent?.trocador ===
    "https://trocador.app/de/anonpay/?ticker_to=xmr&network_to=Mainnet&address=" +
      address +
      "&amount=0.01&name=Dew&description=100%20Dew&simple_mode=True&remove_direct_pay=True" +
      "&buttonbgcolor=2f9fc4&textcolor=ffffff",
  "the German locale keeps the localized Trocador handoff"
);
const emptyIntent = topupIntent(flatFunding, 0, "en", true);
expect(
  emptyIntent !== undefined &&
    emptyIntent.monero === "monero:" + address &&
    emptyIntent.trocador === "",
  "an unknown amount sends a plain wallet URI and hides Trocador"
);

const deposits = parseDeposits({
  deposits: [
    {
      amount_atomic: 100,
      confirmations: 1,
      status: "credited",
      credited_at: "2026-12-08T10:00:00Z"
    },
    {
      amount_atomic: 200,
      confirmations: 2,
      status: "confirming",
      first_seen_at: "2026-12-07T10:00:00Z"
    },
    {
      amount_atomic: -1,
      confirmations: 3,
      status: "credited",
      first_seen_at: "2026-12-06T10:00:00Z"
    },
    {
      amount_atomic: 300,
      confirmations: 4,
      status: "credited",
      first_seen_at: "not-a-date"
    },
    {
      amount_atomic: 400,
      confirmations: 5,
      status: "credited",
      first_seen_at: "2026-12-04T10:00:00Z"
    }
  ]
});
expect(
  deposits !== undefined &&
    deposits.length === 3 &&
    deposits[0].day === "2026-12-08" &&
    deposits[1].day === "2026-12-07" &&
    deposits[2].day === "",
  "deposits keep credited and confirming rows with UTC days, capped at three"
);
expect(
  parseDeposits({}) === undefined,
  "a funding response without deposits is rejected"
);
const accountBody = {
  account_id: owner,
  asset_id: "waozi:token",
  units_per_dew: 1000000,
  enabled: false,
  free_bytes: 100,
  used_bytes: 0,
  plan: { balance: 26234567, limit_bytes: 100, expires_at: 0 },
  plans: []
};
expect(
  parseAccount(JSON.parse(JSON.stringify(accountBody)) as unknown, owner) !== undefined,
  "a well-formed storage plan parses for the owner"
);
expect(
  parseAccount(
    JSON.parse(JSON.stringify({ ...accountBody, account_id: inviter })) as unknown,
    owner
  ) === undefined,
  "a storage plan for another account is rejected"
);
expect(
  balanceText({ connected: false, units: 5 }) === "\u2014" &&
    balanceText({ connected: true, units: -1 }) === "\u2014",
  "unknown and disconnected balances show the em dash"
);
expect(
  referralCode("https://dew.waozi.xyz/invite/TEST?x=1#f") === "TEST" &&
    referralCode("  TEST  ") === "TEST" &&
    referralCode("-") === "" &&
    referralCode("BAD/PATH") === "",
  "invite codes strip the canonical URL, query, hash and whitespace"
);
expect(
  directFunding("F-Droid") &&
    directFunding("Web") &&
    !directFunding("play") &&
    !directFunding(""),
  "direct funding covers the store-free platforms only"
);

const jpy = {
  products: [
    { id: "dew_10", price: "\u00a5100", micros: 100000000, currency: "JPY" },
    { id: "dew_100", price: "\u00a5900", micros: 900000000, currency: "JPY" }
  ],
  package: "xyz.waozi.inbe",
  purchases: []
};
expect(playSavings(jpy, "dew_100") === 10, "JPY quotes keep percentage savings");
expect(
  playSavings({ products: [jpy.products[0], jpy.products[0]] }, "dew_100") === 0,
  "duplicate dew_10 rows invalidate the quote"
);
expect(
  playSavings(
    { products: [{ id: "dew_10", price: "", micros: 1000000, currency: "USD" }] },
    "dew_100"
  ) === 0,
  "missing price strings invalidate the quote"
);
expect(
  playSavings(
    { products: [{ id: "dew_10", price: "$1", micros: "1000000", currency: "USD" }] },
    "dew_100"
  ) === 0,
  "string micros invalidate the quote"
);
const flatQuote = {
  products: [
    { id: "dew_10", price: "$1", micros: 1000000, currency: "USD" },
    { id: "dew_100", price: "$10", micros: 10000000, currency: "USD" },
    { id: "dew_500", price: "$50", micros: 50000000, currency: "USD" }
  ],
  package: "xyz.waozi.inbe",
  purchases: []
};
expect(playBest(flatQuote) === "", "flat pricing has no best pack");
const tieQuote = {
  products: [
    { id: "dew_10", price: "$1", micros: 1000000, currency: "USD" },
    { id: "dew_100", price: "$9", micros: 9000000, currency: "USD" },
    { id: "dew_500", price: "$45", micros: 45000000, currency: "USD" }
  ],
  package: "xyz.waozi.inbe",
  purchases: []
};
expect(playBest(tieQuote) === "dew_100", "ties prefer the smaller pack");
expect(
  playVerification({
    products: [],
    package: "xyz.waozi.inbe",
    purchases: [{ product: "dew_7", token: "abcdefghijklmnop.Token-1_2" }]
  }) === undefined,
  "unknown products are not verifiable"
);
expect(
  playVerification({
    products: [],
    package: "xyz.waozi.inbe",
    purchases: [{ product: "dew_100", token: "short" }]
  }) === undefined,
  "short purchase tokens are not verifiable"
);

// Silent success: any broken expectation above throws with its rule.
