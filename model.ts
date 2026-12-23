export const DewUnits = 1000000;
export const DewNode = "https://api.waozi.xyz";
export const Piconero = 1000000000000;
export const PackSizes = [10, 100, 500, 1000, 5000];
const OtherCoinAtomic = 10000000000;
const MaxExact = 9007199254740991;

export type Fields = { [key: string]: unknown };

export function fields(value: unknown): Fields {
  return value !== null && typeof value === "object" ? (value as Fields) : {};
}

export function amount(value: unknown): number {
  return typeof value === "number" &&
    value >= 0 &&
    value <= MaxExact &&
    Math.floor(value) === value
    ? value
    : -1;
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function usesAlphabet(
  value: string,
  alphabet: string,
  min: number,
  max: number
): boolean {
  if (value.length < min || value.length > max) {
    return false;
  }
  for (let i = 0; i < value.length; i++) {
    if (alphabet.indexOf(value.charAt(i)) < 0) {
      return false;
    }
  }
  return true;
}

export function asciiLower(value: string): string {
  let lower = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    lower +=
      code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : value.charAt(i);
  }
  return lower;
}

export const lettersAndDigits =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function accountID(value: string): boolean {
  return usesAlphabet(value, "0123456789abcdef", 64, 64);
}

export function DewFormat(units: number, divisor = DewUnits, suffix = ""): string {
  if (amount(units) < 0 || amount(divisor) <= 0) {
    return "";
  }
  let shown = String(Math.floor(units / divisor));
  let remainder = units % divisor;
  if (remainder !== 0) {
    shown += ".";
    for (
      let factor = Math.floor(divisor / 10);
      factor > 0;
      factor = Math.floor(factor / 10)
    ) {
      shown += String(Math.floor(remainder / factor));
      remainder %= factor;
      if (remainder === 0) {
        break;
      }
    }
  }
  return suffix === "" ? shown : shown + " " + suffix;
}

export type Balance = { connected: boolean; units: number };

export function balanceText(balance: Balance): string {
  return balance.connected && amount(balance.units) >= 0
    ? DewFormat(balance.units)
    : "—";
}

export type StorageOffer = {
  size: string;
  limitBytes: number;
  monthlyUnits: number;
  yearlyUnits: number;
};
export type DewAccount = {
  balance: Balance;
  storageEnabled: boolean;
  usedBytes: number;
  limitBytes: number;
  expiresAt: number;
  freeBytes: number;
  planSize: string;
  plans: StorageOffer[];
};

export function parseAccount(value: unknown, owner: string): DewAccount | undefined {
  const data = fields(value);
  const plan = fields(data.plan);
  const units = amount(plan.balance);
  const usedBytes = amount(data.used_bytes);
  const limitBytes = amount(plan.limit_bytes);
  const expiresAt = amount(plan.expires_at);
  const freeBytes = amount(data.free_bytes);
  if (
    !accountID(owner) ||
    data.account_id !== owner ||
    data.asset_id !== "waozi:token" ||
    data.units_per_dew !== DewUnits ||
    typeof data.enabled !== "boolean" ||
    !Array.isArray(data.plans) ||
    units < 0 ||
    usedBytes < 0 ||
    limitBytes < 0 ||
    expiresAt < 0 ||
    freeBytes < 0
  ) {
    return undefined;
  }
  const plans: StorageOffer[] = [];
  const knownPlans = ["1gb", "5gb"];
  const rawPlans = data.plans as unknown[];
  for (let i = 0; i < knownPlans.length; i++) {
    const size = knownPlans[i];
    let offer: StorageOffer | undefined = undefined;
    for (let j = 0; j < rawPlans.length; j++) {
      const raw = fields(rawPlans[j]);
      if (raw.size !== size) {
        continue;
      }
      const limit = amount(raw.limit_bytes);
      const monthly = amount(raw.monthly_units);
      const yearly = amount(raw.yearly_units);
      if (limit < 0 || monthly < 0 || yearly < 0) {
        return undefined;
      }
      offer = { size, limitBytes: limit, monthlyUnits: monthly, yearlyUnits: yearly };
    }
    if (
      data.enabled &&
      (!offer ||
        offer.limitBytes <= freeBytes ||
        offer.monthlyUnits === 0 ||
        offer.yearlyUnits === 0)
    ) {
      return undefined;
    }
    if (offer) {
      plans.push(offer);
    }
  }
  return {
    balance: { connected: true, units },
    storageEnabled: data.enabled,
    usedBytes,
    limitBytes,
    expiresAt,
    freeBytes,
    planSize: plan.size === "1gb" || plan.size === "5gb" ? (plan.size as string) : "",
    plans
  };
}

export type Rate = { atomic: number; units: number };
export type Rates = { rate: Rate; usdCents: number };
export type Funding = {
  account: string;
  alias: string;
  address: string;
  rate: Rate;
  confirmations: number;
  minimumAtomic: number;
};

export function parseRates(value: unknown): Rates | undefined {
  const data = fields(value);
  const atomic = amount(data.xmr_atomic_units);
  const units = amount(data.token_units);
  const usdCents = amount(data.xmr_usd_cents);
  return atomic > 0 && units > 0 && usdCents >= 0
    ? { rate: { atomic, units }, usdCents }
    : undefined;
}

export type PayPalPayment = {
  id: string;
  status: string;
  dew: number;
  cents: number;
  day: string;
};
export type PayPal = {
  available: boolean;
  minimumDew: number;
  maximumDew: number;
  payments: PayPalPayment[];
};

export function parsePayPal(value: unknown): PayPal | undefined {
  const data = fields(value);
  const minimumDew = amount(data.minimum_dew);
  const maximumDew = amount(data.maximum_dew);
  if (!Array.isArray(data.orders) || minimumDew <= 0 || maximumDew < minimumDew) {
    return undefined;
  }
  const payments: PayPalPayment[] = [];
  const orders = data.orders as unknown[];
  for (let i = 0; i < orders.length && i < 3; i++) {
    const order = fields(orders[i]);
    const id = text(order.id);
    const dew = amount(order.dew);
    const cents = amount(order.usd_cents);
    if (usesAlphabet(id, "0123456789abcdef", 32, 32) && dew > 0 && cents > 0) {
      payments.push({
        id,
        status: text(order.status),
        dew,
        cents,
        day: isoDay(text(order.created_at))
      });
    }
  }
  return { available: data.available === true, minimumDew, maximumDew, payments };
}

/** The Dew's price in whole US cents, rounded up like the node does. */
export function payPalCents(dew: number, rates: Rates): number {
  const atomic = packAtomic(dew, rates.rate);
  if (atomic <= 0 || rates.usdCents <= 0) {
    return -1;
  }
  const common = divisor(rates.usdCents, Piconero);
  return ceilProduct(atomic, rates.usdCents / common, Piconero / common);
}

export function parseFunding(value: unknown, owner: string): Funding | undefined {
  const data = fields(value);
  const account = text(data.account_id);
  const address = text(data.address);
  const rate = fields(data.rate);
  const atomic = amount(rate.xmr_atomic_units);
  const units = amount(rate.token_units);
  const confirmations = amount(data.confirmations_required);
  const minimumAtomic = amount(data.minimum_atomic_amount);
  if (
    !accountID(account) ||
    (owner !== "" && account !== owner) ||
    data.asset_id !== "waozi:token" ||
    data.network !== "mainnet" ||
    (address.charAt(0) !== "4" && address.charAt(0) !== "8") ||
    !usesAlphabet(
      address,
      "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz",
      95,
      95
    ) ||
    atomic <= 0 ||
    units <= 0 ||
    confirmations <= 0 ||
    confirmations > 2147483647 ||
    minimumAtomic <= 0
  ) {
    return undefined;
  }
  const alias = text(data.alias);
  return {
    account,
    alias: alias.length < 40 ? alias : "",
    address,
    rate: { atomic, units },
    confirmations,
    minimumAtomic
  };
}

export type Deposit = {
  atomic: number;
  units: number;
  confirmations: number;
  status: string;
  day: string;
};

/** The day of an ISO time, or nothing. */
function isoDay(stamp: string): string {
  const day = stamp.slice(0, 10);
  const valid =
    day.charAt(4) === "-" &&
    day.charAt(7) === "-" &&
    usesAlphabet(day.slice(0, 4) + day.slice(5, 7) + day.slice(8), "0123456789", 8, 8);
  return valid ? day : "";
}

export function parseDeposits(value: unknown): Deposit[] | undefined {
  const data = fields(value);
  if (!Array.isArray(data.deposits)) {
    return undefined;
  }
  const result: Deposit[] = [];
  const rawDeposits = data.deposits as unknown[];
  for (let i = 0; i < rawDeposits.length; i++) {
    const raw = fields(rawDeposits[i]);
    const atomic = amount(raw.amount_atomic);
    const confirmations = amount(raw.confirmations);
    const status = text(raw.status);
    if (atomic < 0 || confirmations < 0 || status.length === 0 || status.length >= 24) {
      continue;
    }
    const units = amount(raw.token_units);
    let stamp = text(raw.credited_at);
    if (stamp.length < 10) {
      stamp = text(raw.first_seen_at);
    }
    result.push({
      atomic,
      units: Math.max(0, units),
      confirmations,
      status,
      day: isoDay(stamp)
    });
    if (result.length === 3) {
      break;
    }
  }
  return result;
}

function divisor(a: number, b: number): number {
  while (b > 0) {
    const rest = a % b;
    a = b;
    b = rest;
  }
  return a;
}

function ratio(rate: Rate): Rate | undefined {
  if (amount(rate.atomic) <= 0 || amount(rate.units) <= 0) {
    return undefined;
  }
  const common = divisor(rate.atomic, rate.units);
  const atomic = (rate.atomic / common) * DewUnits;
  if (amount(atomic) <= 0) {
    return undefined;
  }
  const units = rate.units / common;
  const reduced = divisor(atomic, units);
  return { atomic: atomic / reduced, units: units / reduced };
}

function ceilProduct(value: number, scale: number, by: number): number {
  const product = value * scale;
  if (amount(product) < 0) {
    return -1;
  }
  const remainder = product % by;
  return (product - remainder) / by + (remainder > 0 ? 1 : 0);
}

export function packAtomic(dew: number, rate: Rate): number {
  const reduced = ratio(rate);
  if (!reduced || amount(dew) <= 0 || dew > 9999999) {
    return -1;
  }
  return ceilProduct(dew, reduced.atomic, reduced.units);
}

export function dewAtLeast(atomic: number, rate: Rate): number {
  const reduced = ratio(rate);
  return reduced && amount(atomic) > 0
    ? ceilProduct(atomic, reduced.units, reduced.atomic)
    : -1;
}

export function otherCoinMinimum(rate: Rate): number {
  const minimum = dewAtLeast(OtherCoinAtomic, rate);
  return minimum < 0 ? -1 : Math.max(100, minimum);
}

export function typedDew(value: string): number {
  return usesAlphabet(value, "0123456789", 1, 7) ? Number(value) : 0;
}

export function usdValue(atomic: number, usdCents: number): string {
  if (atomic <= 0 || usdCents <= 0 || usdCents > 100000000) {
    return "";
  }
  const common = divisor(usdCents, Piconero);
  const cents = Math.floor((atomic * (usdCents / common)) / (Piconero / common));
  return cents > 0 ? dollars(cents) : "";
}

export function dollars(cents: number): string {
  return (
    "$" +
    String(Math.floor(cents / 100)) +
    "." +
    (cents % 100 < 10 ? "0" : "") +
    String(cents % 100)
  );
}

export type TopupIntent = {
  address: string;
  rate: Rate;
  confirmations: number;
  atomic: number;
  minimumDew: number;
  monero: string;
  trocador: string;
};

export function topupIntent(
  funding: Funding,
  dew: number,
  language: string,
  paymentAllowed: boolean
): TopupIntent | undefined {
  if (!paymentAllowed || !usesAlphabet(funding.address, lettersAndDigits, 95, 106)) {
    return undefined;
  }
  const atomic = packAtomic(dew, funding.rate);
  const minimumDew = otherCoinMinimum(funding.rate);
  const decimal = DewFormat(atomic, Piconero);
  const address = funding.address;
  const locale = language === "de" || language === "es" ? language + "/" : "";
  const monero =
    "monero:" +
    address +
    (atomic > 0 ? "?tx_amount=" + decimal + "&tx_description=Dew" : "");
  const trocador =
    atomic >= OtherCoinAtomic && minimumDew > 0 && dew >= minimumDew
      ? "https://trocador.app/" +
        locale +
        "anonpay/?ticker_to=xmr&network_to=Mainnet&address=" +
        address +
        "&amount=" +
        decimal +
        "&name=Dew&description=" +
        String(dew) +
        "%20Dew&simple_mode=True&remove_direct_pay=True&buttonbgcolor=2f9fc4&textcolor=ffffff"
      : "";
  return {
    address,
    rate: funding.rate,
    confirmations: funding.confirmations,
    atomic,
    minimumDew,
    monero,
    trocador
  };
}
