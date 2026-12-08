import { amount, fields, text, usesAlphabet } from "./model";

export const PlayProducts = ["dew_10", "dew_100", "dew_500", "dew_1000", "dew_5000"];
export const PlayVerifyPath = "/api/v1/tokens/purchases/google/verify";

export function playPackSize(id: string): number {
  if (id === "dew_10") {
    return 10;
  }
  if (id === "dew_100") {
    return 100;
  }
  if (id === "dew_500") {
    return 500;
  }
  if (id === "dew_1000") {
    return 1000;
  }
  return id === "dew_5000" ? 5000 : 0;
}

export function playSavings(state: unknown, id: string): number {
  const size = playPackSize(id);
  const data = fields(state);
  if (size <= 10 || !Array.isArray(data.products)) {
    return 0;
  }
  const products = data.products as unknown[];
  let small = 0;
  let selected = 0;
  let smallCurrency = "";
  let selectedCurrency = "";
  for (let i = 0; i < products.length && i < 8; i++) {
    const product = fields(products[i]);
    if (product.id !== "dew_10" && product.id !== id) {
      continue;
    }
    const currency = text(product.currency);
    const price = text(product.price);
    const micros = amount(product.micros);
    if (
      !usesAlphabet(currency, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", 3, 3) ||
      price.length === 0 ||
      price.length >= 64 ||
      micros <= 0
    ) {
      return 0;
    }
    if (product.id === "dew_10") {
      if (small > 0) {
        return 0;
      }
      small = micros;
      smallCurrency = currency;
    } else {
      if (selected > 0) {
        return 0;
      }
      selected = micros;
      selectedCurrency = currency;
    }
  }
  const reference = small * (size / 10);
  if (
    selected <= 0 ||
    selected >= reference ||
    smallCurrency !== selectedCurrency ||
    amount(reference * 100) < 0
  ) {
    return 0;
  }
  return Math.floor(((reference - selected) * 100) / reference);
}

export function playBest(state: unknown): string {
  let best = "";
  let most = 0;
  for (let i = 0; i < PlayProducts.length; i++) {
    const id = PlayProducts[i];
    const savings = playSavings(state, id);
    if (savings > most) {
      best = id;
      most = savings;
    }
  }
  return best;
}

export type PlayVerification = {
  app_id: string;
  package_name: string;
  product_id: string;
  purchase_token: string;
};

export function playVerification(state: unknown): PlayVerification | undefined {
  const data = fields(state);
  if (!Array.isArray(data.purchases)) {
    return undefined;
  }
  const purchases = data.purchases as unknown[];
  const purchase = fields(purchases[0]);
  const packageName = text(data.package);
  const product = text(purchase.product);
  const token = text(purchase.token);
  if (
    packageName.length === 0 ||
    playPackSize(product) === 0 ||
    !usesAlphabet(
      token,
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.-_",
      16,
      1023
    )
  ) {
    return undefined;
  }
  return {
    app_id: "entity",
    package_name: packageName,
    product_id: product,
    purchase_token: token
  };
}

export function playVerified(
  accepted: boolean,
  status: number,
  response: string
): boolean {
  return accepted || (status === 400 && response.indexOf("already consumed") >= 0);
}
