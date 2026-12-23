import type { DewHost, Response } from "../host";

// A canned Dew host with node-shaped answers. It stands in for the embedding
// host in the native and browser behavior fixtures, so the shared screens run
// against realistic data without an installed Dew host.
export const fixtureOwner =
  "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
export const fixtureFriend =
  "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
export const fixtureAddress =
  "4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
export const fixtureGuestAddress =
  "8BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
export const fixtureUnits = 12345678;

const rates = {
  xmr_atomic_units: 1000000000,
  token_units: 5000000,
  xmr_usd_cents: 60000
};

type FixtureRates = {
  xmr_atomic_units: number;
  token_units: number;
  xmr_usd_cents: number;
};
type FixtureFunding = {
  account_id: string;
  asset_id: string;
  network: string;
  address: string;
  confirmations_required: number;
  minimum_atomic_amount: number;
  rate: FixtureRates;
  alias: string;
};

function funding(
  address: string,
  confirmations: number,
  alias: string
): FixtureFunding {
  return {
    account_id: fixtureOwner,
    asset_id: "waozi:token",
    network: "mainnet",
    address,
    confirmations_required: confirmations,
    minimum_atomic_amount: 1,
    rate: rates,
    alias
  };
}

function done(body: unknown): Response {
  return { state: "done", code: 200, body };
}

const personalFunding = funding(fixtureAddress, 12, "");
const guestFunding = funding(fixtureGuestAddress, 8, "Fixture recipient");

const referralSummary = {
  authority: "https://api.waozi.xyz",
  account_id: fixtureOwner,
  code: "FIXTURE_CODE",
  invite_url: "https://dew.waozi.xyz/invite/FIXTURE_CODE",
  referrer_id: "",
  accepted_count: 1,
  earned_units: 25000000,
  reversed_units: 0,
  pending_offset_units: 0
};

const referralPage = {
  next_cursor: "42",
  accepted: [
    {
      account_id: fixtureFriend,
      display_name: "Fixture friend",
      accepted_at: "2026-12-01"
    }
  ]
};

function referralPageFor(cursor: string) {
  if (cursor === "") {
    return referralPage;
  }
  return {
    next_cursor: "",
    accepted: [
      {
        account_id: fixtureThird,
        display_name: "Fixture second",
        accepted_at: "2026-12-02"
      }
    ]
  };
}

const fixtureThird = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

const receipt = {
  status: "bound",
  referrer_id: fixtureFriend,
  welcome_units: 20000000,
  welcome_receipt_id: "fixture-welcome"
};

let asked = 0;

export const fixtureHost: DewHost = {
  account: {
    profile: () => ({
      accountID: fixtureOwner,
      name: "Fixture profile",
      language: "en",
      platform: "web"
    }),
    signIn: () => {},
    openProfile: () => {},
    signedRequest: (_owner, request) => {
      if (request.path === "/api/v1/storage/plan") {
        return done({
          account_id: fixtureOwner,
          asset_id: "waozi:token",
          units_per_dew: 1000000,
          enabled: false,
          free_bytes: 100,
          used_bytes: 0,
          plan: { balance: fixtureUnits, limit_bytes: 100, expires_at: 0 },
          plans: []
        });
      }
      if (request.path === "/api/v1/tokens/purchases/monero/address") {
        return done(personalFunding);
      }
      if (request.path === "/api/v1/tokens/purchases/monero/deposits") {
        return done({
          deposits: [
            {
              amount_atomic: 10000000000,
              confirmations: 3,
              status: "confirming",
              first_seen_at: "2026-12-08T00:00:00Z"
            }
          ]
        });
      }
      if (request.path === "/api/v1/tokens/purchases/paypal") {
        return done({
          available: true,
          minimum_dew: 100,
          maximum_dew: 5000,
          orders: [
            {
              id: "0123456789abcdef0123456789abcdef",
              status: "credited",
              dew: 200,
              usd_cents: 2400,
              created_at: "2026-12-09T00:00:00Z"
            }
          ]
        });
      }
      return { state: "unavailable", code: 0, body: null };
    },
    payPal: (_owner, purchase) => {
      asked = purchase.dew;
      return { state: "pending", code: 0, body: null };
    },
    // The first try opens PayPal, a later one of 5000 Dew is over the limit.
    payPalStatus: () =>
      asked === 5000 ? { state: "done", code: 429, body: null } : done(null)
  },
  balance: {
    read: () => ({ connected: true, units: fixtureUnits }),
    refresh: () => {}
  },
  transfer: {
    request: (request) => {
      if (request.path === "/api/v1/rates") {
        return done(rates);
      }
      if (request.path === "/api/v1/tokens/purchases/monero/address/fixture") {
        return done(guestFunding);
      }
      return { state: "unavailable", code: 0, body: null };
    },
    open: () => {},
    copy: () => {}
  },
  claims: {
    referrals: (_owner, cursor) =>
      done({ summary: referralSummary, page: referralPageFor(cursor) }),
    accept: () => done(receipt),
    referralStatus: () => done(receipt),
    claim: () => done({ status: "pending" }),
    claimStatus: () =>
      done({
        status: "done",
        reward: "fixture.reward",
        units: 5000000,
        balance: 26234567,
        credited: true
      })
  }
};
