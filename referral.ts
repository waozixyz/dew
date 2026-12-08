import {
  accountID,
  amount,
  asciiLower,
  fields,
  lettersAndDigits,
  text,
  usesAlphabet
} from "./model";

export const WelcomeUnits = 20000000;
export const ReferralPercent = 5;
export type ReferralPrefill = {
  code: string;
  sourceApp: string;
  platform: string;
  requested: boolean;
  fundingAllowed: boolean;
};

export function referralCode(code: string): string {
  let start = 0;
  let end = code.length;
  while (start < end && code.charCodeAt(start) <= 32) {
    start++;
  }
  while (end > start && code.charCodeAt(end - 1) <= 32) {
    end--;
  }
  let value = code.slice(start, end);
  const canonical = "https://dew.waozi.xyz/invite/";
  if (value.slice(0, canonical.length) === canonical) {
    value = value.slice(canonical.length);
    const query = value.indexOf("?");
    if (query >= 0) {
      value = value.slice(0, query);
    }
    const hash = value.indexOf("#");
    if (hash >= 0) {
      value = value.slice(0, hash);
    }
  }
  return value !== "-" && usesAlphabet(value, lettersAndDigits + "_-", 1, 128)
    ? value
    : "";
}

export function directFunding(platform: string): boolean {
  return (
    "|web|direct|desktop|fdroid|f-droid|linux|windows|macos|".includes(
      "|" + asciiLower(platform) + "|"
    ) && !platform.includes("|")
  );
}

export function referralPrefill(
  path: string,
  query: { [name: string]: string | undefined },
  previous?: ReferralPrefill
): ReferralPrefill {
  const prior = previous || {
    code: "",
    sourceApp: "",
    platform: "web",
    requested: false,
    fundingAllowed: true
  };
  const supplied = path.slice(0, 8) === "/invite/" ? path.slice(8) : "";
  const pathCode =
    supplied.charAt(supplied.length - 1) === "/" ? supplied.slice(0, -1) : supplied;
  const validPath = pathCode !== "" && pathCode.indexOf("/") < 0;
  const explicit =
    validPath ||
    query.ref !== undefined ||
    query.code !== undefined ||
    query.referral !== undefined;
  const code = referralCode(
    explicit
      ? validPath
        ? pathCode
        : query.ref || query.code || query.referral || ""
      : prior.code
  );
  const sourceApp = (query.app ?? (explicit ? "" : prior.sourceApp)).slice(0, 128);
  const platform = asciiLower(
    query.platform || query.source_platform || (explicit ? "web" : prior.platform)
  );
  const fundingAllowed = directFunding(platform);
  const requested =
    explicit ||
    path === "/invite" ||
    path === "/invite/" ||
    path === "/referrals" ||
    path === "/referrals/" ||
    query.view === "referrals" ||
    code !== "" ||
    !fundingAllowed;
  return { code, sourceApp, platform, requested, fundingAllowed };
}

export type ReferralReview = {
  owner: string;
  code: string;
  sourceApp: string;
  platform: string;
};
export type ReferralReceipt = {
  status: string;
  welcomeUnits: number;
  receiptID: string;
};

export function referralReceipt(value: unknown): ReferralReceipt {
  const data = fields(value);
  const status = text(data.status);
  const receiptID = text(data.welcome_receipt_id);
  const units = amount(data.welcome_units);
  if (
    (status === "bound" || status === "already_bound") &&
    accountID(text(data.referrer_id)) &&
    receiptID.length > 0 &&
    receiptID.length < 256 &&
    units === WelcomeUnits
  ) {
    return { status, welcomeUnits: units, receiptID };
  }
  return { status: status || "failed", welcomeUnits: 0, receiptID: "" };
}
