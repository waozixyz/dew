import { DewHost, Profile, Response, succeeded } from "./host";
import {
  Balance,
  Deposit,
  DewAccount,
  Funding,
  PayPal,
  Rates,
  TopupIntent,
  accountID,
  amount,
  balanceText,
  fields,
  lettersAndDigits,
  parseAccount,
  parseDeposits,
  parseFunding,
  parsePayPal,
  parseRates,
  payPalCents,
  text,
  topupIntent,
  usesAlphabet
} from "./model";
import {
  ReferralPrefill,
  ReferralReceipt,
  ReferralReview,
  directFunding,
  referralCode,
  referralReceipt
} from "./referral";

export type Topup = {
  profile: Profile;
  balance: Balance;
  account: DewAccount | undefined;
  rates: Rates | undefined;
  rateFailed: boolean;
  funding: Funding | undefined;
  deposits: Deposit[] | undefined;
  intent: TopupIntent | undefined;
  fundingAllowed: boolean;
  addressState: string;
  payPal: PayPal | undefined;
  /** "", "opening", "price", "limit" or "failed". */
  payPalState: string;
};
export type RewardStatus = {
  status: string;
  reward: string;
  units: number;
  balance: number;
  credited: boolean;
};
const addressPath = "/api/v1/tokens/purchases/monero/address";
const depositsPath = "/api/v1/tokens/purchases/monero/deposits";
const payPalPath = "/api/v1/tokens/purchases/paypal";
const planPath = "/api/v1/storage/plan";
const ratesPath = "/api/v1/rates";

function get(path: string) {
  return { method: "GET", path, body: "" };
}

export function createDew(host: DewHost) {
  let owner = "";
  let account: DewAccount | undefined = undefined;
  let rates: Rates | undefined = undefined;
  let funding: Funding | undefined = undefined;
  let deposits: Deposit[] | undefined = undefined;
  let credited = -1;
  let rewardName = "";
  let refreshedReward = false;
  let review: ReferralReview | undefined = undefined;
  let accepting = false;
  let addressState = "";
  let accountAt = 0;
  let fundingAt = 0;
  let depositsAt = 0;
  let ratesAt = 0;
  let rateFailed = false;
  let guestAt = 0;
  let guestReference = "";
  let guestFunding: Funding | undefined = undefined;
  let guestState = "";
  let retryWait = 10000;
  let payPal: PayPal | undefined = undefined;
  let payPalAt = 0;
  let payPalState = "";
  let payPalSettled = "";
  let receipt: ReferralReceipt = { status: "", welcomeUnits: 0, receiptID: "" };

  function profile(): Profile {
    const value = host.account.profile();
    const active = accountID(value.accountID) ? value.accountID : "";
    if (active !== owner) {
      owner = active;
      account = undefined;
      funding = undefined;
      deposits = undefined;
      credited = -1;
      review = undefined;
      accepting = false;
      rewardName = "";
      refreshedReward = false;
      receipt = { status: "", welcomeUnits: 0, receiptID: "" };
      accountAt = 0;
      fundingAt = 0;
      depositsAt = 0;
      addressState = "";
      retryWait = 10000;
      payPal = undefined;
      payPalAt = 0;
      payPalState = "";
      payPalSettled = "";
    }
    return value;
  }
  function balance(refreshUnknown = true): Balance {
    profile();
    if (owner === "") {
      return { connected: false, units: 0 };
    }
    const current = host.balance.read(owner);
    if (current.connected && amount(current.units) >= 0) {
      return current;
    }
    if (!account && refreshUnknown) {
      host.balance.refresh(owner);
    }
    return account ? account.balance : { connected: true, units: -1 };
  }
  function refresh(): string {
    profile();
    if (owner !== "") {
      host.balance.refresh(owner);
    }
    accountAt = 0;
    return "queued";
  }
  /** Reads the PayPal offer and the outcome of the payments made with it. */
  function pollPayPal(now: number): void {
    if (payPalState === "opening") {
      finishPayPal(host.account.payPalStatus(owner));
    }
    if (now < payPalAt) {
      return;
    }
    const response = host.account.signedRequest(owner, get(payPalPath));
    if (response.state === "pending") {
      return;
    }
    payPalAt = now + 20000;
    const latest = succeeded(response) ? parsePayPal(response.body) : undefined;
    if (!latest) {
      return;
    }
    const known = payPal !== undefined;
    let settled = "";
    for (let i = 0; i < latest.payments.length; i++) {
      settled += latest.payments[i].id + latest.payments[i].status + " ";
    }
    if (known && settled !== payPalSettled) {
      refresh();
    }
    payPal = latest;
    payPalSettled = settled;
  }
  function finishPayPal(answer: Response): void {
    if (answer.state === "pending") {
      return;
    }
    // A good answer has already sent the browser to PayPal.
    payPalState = succeeded(answer)
      ? ""
      : answer.code === 409
        ? "price"
        : answer.code === 429
          ? "limit"
          : "failed";
    if (answer.code === 409) {
      ratesAt = 0;
    }
    payPalAt = 0;
  }
  function buyWithPayPal(dew: number, language: string): void {
    profile();
    if (
      owner === "" ||
      payPalState === "opening" ||
      !rates ||
      !payPal ||
      !payPal.available ||
      dew < payPal.minimumDew ||
      dew > payPal.maximumDew
    ) {
      return;
    }
    payPalState = "opening";
    finishPayPal(
      host.account.payPal(owner, {
        dew,
        usd_cents: payPalCents(dew, rates),
        language: language.slice(0, 2)
      })
    );
  }
  function topup(
    now: number,
    dew: number,
    hint: ReferralPrefill,
    reference = ""
  ): Topup {
    const active = profile();
    const fundingAllowed =
      hint.fundingAllowed && (active.platform === "" || directFunding(active.platform));
    if (now >= ratesAt && fundingAllowed) {
      const response = host.transfer.request(get(ratesPath));
      const quote = succeeded(response) ? parseRates(response.body) : undefined;
      if (quote) {
        rates = quote;
      }
      if (response.state !== "pending") {
        rateFailed = !quote;
        ratesAt = now + (quote ? 600000 : 10000);
      }
    }
    if (owner !== "" && now >= accountAt) {
      const response = host.account.signedRequest(owner, get(planPath));
      const plan = succeeded(response) ? parseAccount(response.body, owner) : undefined;
      if (plan) {
        account = plan;
      }
      if (response.state !== "pending") {
        accountAt = now + (plan ? 30000 : 10000);
      }
    }
    if (owner !== "" && fundingAllowed && now >= fundingAt && !funding) {
      const response = host.account.signedRequest(owner, get(addressPath));
      funding = succeeded(response) ? parseFunding(response.body, owner) : undefined;
      addressState = funding
        ? "ready"
        : response.state === "pending"
          ? "loading"
          : "failed";
      if (!funding && response.state !== "pending") {
        fundingAt = now + retryWait;
        retryWait = Math.min(retryWait * 2, 300000);
      }
    }
    if (owner !== "" && funding && fundingAllowed && now >= depositsAt) {
      const response = host.account.signedRequest(owner, get(depositsPath));
      const latest = succeeded(response) ? parseDeposits(response.body) : undefined;
      if (latest) {
        deposits = latest;
        let newest = 0;
        for (let i = 0; i < latest.length; i++) {
          if (latest[i].status === "credited") {
            newest++;
          }
        }
        if (credited >= 0 && newest > credited) {
          refresh();
        }
        credited = newest;
      }
      if (response.state !== "pending") {
        depositsAt = now + 20000;
      }
    }
    const payPalAllowed =
      owner !== "" && reference === "" && fundingAllowed && active.platform === "web";
    if (payPalAllowed) {
      pollPayPal(now);
    }
    if (reference !== guestReference) {
      guestReference = reference;
      guestFunding = undefined;
      guestAt = 0;
      guestState = "";
    }
    if (reference !== "" && fundingAllowed && now >= guestAt && !guestFunding) {
      if (usesAlphabet(reference, lettersAndDigits + "._-", 1, 64)) {
        const response = host.transfer.request(get(addressPath + "/" + reference));
        guestFunding = succeeded(response)
          ? parseFunding(response.body, accountID(reference) ? reference : "")
          : undefined;
        guestState = guestFunding
          ? "ready"
          : response.state === "pending"
            ? "loading"
            : response.code === 404 || response.code === 400
              ? "invalid"
              : "failed";
        if (response.state !== "pending") {
          guestAt = now + 30000;
        }
      } else {
        guestState = "invalid";
      }
    }
    const recipient = fundingAllowed
      ? reference !== ""
        ? guestFunding
        : funding
      : undefined;
    return {
      profile: active,
      // The plan read above already owns polling and the retry interval.
      balance: balance(false),
      account,
      rates,
      rateFailed,
      funding: recipient,
      deposits: fundingAllowed && reference === "" ? deposits : undefined,
      intent: recipient
        ? topupIntent(recipient, dew, active.language, fundingAllowed)
        : undefined,
      fundingAllowed,
      addressState: reference !== "" ? guestState : addressState,
      payPal: payPalAllowed ? payPal : undefined,
      payPalState: payPalAllowed ? payPalState : ""
    };
  }
  function retry(): void {
    fundingAt = 0;
    ratesAt = 0;
    guestAt = 0;
    refresh();
  }
  function reviewReferral(
    code: string,
    hint: ReferralPrefill
  ): ReferralReview | undefined {
    profile();
    const normalized = referralCode(code);
    if (accepting || receipt.receiptID !== "") {
      return undefined;
    }
    review =
      owner !== "" && normalized !== ""
        ? {
            owner,
            code: normalized,
            sourceApp: hint.sourceApp,
            platform: hint.platform
          }
        : undefined;
    return review;
  }
  function applyReferral(answer: Response): ReferralReceipt {
    if (answer.state === "pending") {
      return { status: "pending", welcomeUnits: 0, receiptID: "" };
    }
    accepting = false;
    const result = succeeded(answer)
      ? referralReceipt(answer.body)
      : { status: "failed", welcomeUnits: 0, receiptID: "" };
    receipt = result;
    review = undefined;
    if (result.receiptID !== "") {
      refresh();
    }
    return result;
  }
  function acceptReferral(confirmed: ReferralReview): ReferralReceipt {
    profile();
    const pending = review;
    if (accepting) {
      return { status: "pending", welcomeUnits: 0, receiptID: "" };
    }
    if (
      !pending ||
      owner === "" ||
      confirmed.owner !== owner ||
      confirmed.code !== pending.code ||
      confirmed.platform !== pending.platform ||
      confirmed.sourceApp !== pending.sourceApp
    ) {
      return { status: "failed", welcomeUnits: 0, receiptID: "" };
    }
    accepting = true;
    return applyReferral(host.claims.accept(pending));
  }
  function pollReferral(): ReferralReceipt {
    profile();
    return accepting ? applyReferral(host.claims.referralStatus(owner)) : receipt;
  }
  function referrals(cursor: string): Response {
    profile();
    return owner !== ""
      ? host.claims.referrals(owner, cursor)
      : { state: "signin", code: 0, body: null };
  }
  function claim(reward: string): string {
    profile();
    if (owner === "") {
      return "signin";
    }
    if (!usesAlphabet(reward, lettersAndDigits + "._:-", 1, 64)) {
      return "failed";
    }
    const answer = host.claims.claim(owner, reward);
    const status = text(fields(answer.body).status) || answer.state;
    if (status === "pending") {
      rewardName = reward;
      refreshedReward = false;
    }
    return status === "pending" || status === "busy" || status === "signin"
      ? status
      : "failed";
  }
  function claimStatus(): RewardStatus {
    profile();
    const pending: RewardStatus = {
      status: "pending",
      reward: "",
      units: -1,
      balance: -1,
      credited: false
    };
    if (owner === "" || rewardName === "") {
      return pending;
    }
    const answer = host.claims.claimStatus(owner);
    if (answer.state === "pending") {
      return pending;
    }
    const result = fields(answer.body);
    const units = amount(result.units);
    const currentBalance = amount(result.balance);
    const status = text(result.status);
    if (status === "pending") {
      return pending;
    }
    if (
      succeeded(answer) &&
      result.reward === rewardName &&
      status === "done" &&
      units > 0 &&
      currentBalance >= 0 &&
      typeof result.credited === "boolean"
    ) {
      if (!refreshedReward) {
        refreshedReward = true;
        refresh();
      }
      return {
        status,
        reward: rewardName,
        units,
        balance: currentBalance,
        credited: result.credited
      };
    }
    return {
      status: status === "ineligible" ? status : "failed",
      reward: rewardName,
      units: -1,
      balance: -1,
      credited: false
    };
  }
  function service(request: string): string {
    if (request === "balance") {
      return JSON.stringify(balance());
    }
    if (request === "refresh") {
      return JSON.stringify({ status: refresh() });
    }
    if (request === "claim-status") {
      return JSON.stringify(claimStatus());
    }
    if (request.slice(0, 6) === "claim:") {
      return JSON.stringify({ status: claim(request.slice(6)) });
    }
    return JSON.stringify({ status: "unknown" });
  }
  return {
    profile,
    balance,
    refresh,
    topup,
    buyWithPayPal,
    retry,
    reviewReferral,
    acceptReferral,
    pollReferral,
    referrals,
    claim,
    claimStatus,
    service
  };
}
