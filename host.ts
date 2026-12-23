import { Balance, amount, fields, text } from "./model";
import { ReferralReview } from "./referral";

export type Profile = {
  accountID: string;
  name: string;
  language: string;
  platform: string;
};
export type Request = { method: string; path: string; body: string };
export type PayPalPurchase = { dew: number; usd_cents: number; language: string };
export type Response = { state: string; code: number; body: unknown };

export interface AccountProvider {
  profile: () => Profile;
  signIn: () => void;
  openProfile: (owner: string) => void;
  signedRequest: (owner: string, request: Request) => Response;
  /** Opens PayPal for a purchase. Only the browser host does it. */
  payPal: (owner: string, purchase: PayPalPurchase) => Response;
  payPalStatus: (owner: string) => Response;
}

export interface BalanceProvider {
  read: (owner: string) => Balance;
  refresh: (owner: string) => void;
}

export interface TransferProvider {
  request: (request: Request) => Response;
  open: (url: string) => void;
  copy: (value: string) => void;
}

export interface ClaimsClient {
  referrals: (owner: string, cursor: string) => Response;
  accept: (review: ReferralReview) => Response;
  referralStatus: (owner: string) => Response;
  claim: (owner: string, reward: string) => Response;
  claimStatus: (owner: string) => Response;
}

export type DewHost = {
  account: AccountProvider;
  balance: BalanceProvider;
  transfer: TransferProvider;
  claims: ClaimsClient;
};
export type CallHost = (operation: string, data: unknown) => unknown;
export const unavailable: Response = { state: "unavailable", code: 0, body: null };

export function succeeded(answer: Response): boolean {
  return answer.state === "done" && answer.code >= 200 && answer.code < 300;
}

function response(value: unknown): Response {
  const data = fields(value);
  return typeof data.state === "string" && amount(data.code) >= 0
    ? { state: data.state, code: amount(data.code), body: data.body }
    : unavailable;
}

export function hostFromCall(call: CallHost): DewHost {
  return {
    account: {
      profile: () => {
        const profile = fields(call("profile", null));
        return {
          accountID: text(profile.accountID),
          name: text(profile.name),
          language: text(profile.language),
          platform: text(profile.platform)
        };
      },
      signIn: () => {
        call("signin", null);
      },
      openProfile: (owner: string) => {
        call("profile-open", { owner });
      },
      signedRequest: (owner: string, request: Request) =>
        response(call("signed", { owner, request })),
      payPal: (owner: string, purchase: PayPalPurchase) =>
        response(call("paypal", { owner, purchase })),
      payPalStatus: (owner: string) => response(call("paypal-status", { owner }))
    },
    balance: {
      read: (owner: string) => {
        const balance = fields(call("balance", { owner }));
        return { connected: balance.connected === true, units: amount(balance.units) };
      },
      refresh: (owner: string) => {
        call("refresh", { owner });
      }
    },
    transfer: {
      request: (request: Request) => response(call("public", { request })),
      open: (url: string) => {
        call("open", { url });
      },
      copy: (value: string) => {
        call("copy", { value });
      }
    },
    claims: {
      referrals: (owner: string, cursor: string) =>
        response(call("referrals", { owner, cursor })),
      accept: (review: ReferralReview) => response(call("accept", review)),
      referralStatus: (owner: string) => response(call("referral-status", { owner })),
      claim: (owner: string, reward: string) =>
        response(call("claim", { owner, reward })),
      claimStatus: (owner: string) => response(call("claim-status", { owner }))
    }
  };
}
