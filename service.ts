import { parseJson, signal } from "ziran";
import { createDew } from "./client";
import { DewHost } from "./host";
import { balanceText, fields, text, typedDew } from "./model";
import { playBest, playSavings } from "./pricing";
import { ReferralReview, referralCode, referralPrefill } from "./referral";

/** The startup payload an embedding host supplies through its launch operation. */
export type DewLaunch = { [name: string]: unknown };

/** The installed Dew service: the shared controller plus the request state
    the visual view and the per-request endpoint both use. Building it never
    touches the theme, so a headless endpoint stays free of UI providers. */
export function createDewService(host: DewHost, launch: DewLaunch) {
  const dew = createDew(host);
  const path = text(launch.path);
  const query = fields(launch.query);
  const hint = referralPrefill(path, {
    ref: typeof query.ref === "string" ? query.ref : undefined,
    code: typeof query.code === "string" ? query.code : undefined,
    referral: typeof query.referral === "string" ? query.referral : undefined,
    app: text(query.app),
    platform: text(query.platform),
    source_platform: text(query.source_platform),
    view: text(query.view)
  });
  const reference = text(query.account);
  const referralsOpen = signal(hint.requested);
  const manual = signal(hint.code);
  const review = signal<ReferralReview | undefined>(undefined);

  /** The API 1 service contract shared by every dependent app. */
  function api(now: number, request: string): string {
    if (request === "api") {
      return JSON.stringify({ id: "dew", api: 1 });
    }
    if (request === "balance-text") {
      return JSON.stringify({ text: balanceText(dew.balance()) });
    }
    if (request.slice(0, 13) === "topup-intent:") {
      const size = typedDew(request.slice(13));
      if (size <= 0) {
        return JSON.stringify({ status: "invalid" });
      }
      const result = dew.topup(Math.max(0, now), size, hint, reference);
      if (!result.fundingAllowed) {
        return JSON.stringify({ status: "restricted" });
      }
      if (!result.intent) {
        return JSON.stringify({ status: result.addressState || "unavailable" });
      }
      return JSON.stringify({ status: "ready", intent: result.intent });
    }
    if (request === "topup") {
      referralsOpen.value = false;
      return JSON.stringify({ status: "ready" });
    }
    if (
      request === "referral" ||
      request === "referrals" ||
      request.slice(0, 9) === "referral:"
    ) {
      if (request.slice(0, 9) === "referral:") {
        manual.value = referralCode(request.slice(9));
        review.value = undefined;
      }
      referralsOpen.value = true;
      return JSON.stringify({ status: "ready" });
    }
    if (request.slice(0, 13) === "play-pricing:") {
      const parsed = parseJson(request.slice(13));
      if (!parsed.ok) {
        return JSON.stringify({ status: "invalid" });
      }
      const data = fields(parsed.value);
      return JSON.stringify({
        best: playBest(data.state),
        savings: playSavings(data.state, text(data.product))
      });
    }
    return dew.service(request);
  }

  return { dew, hint, reference, referralsOpen, manual, review, api };
}
