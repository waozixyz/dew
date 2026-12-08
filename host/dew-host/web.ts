// Dew host provider: the real browser side of the installed Dew PWA. It
// receives the shared account through the Waozi account hub exactly like the
// released sites, keeps the account documents in this origin's storage, and
// performs the actual authenticated Mesh requests with the pinned FIPS 204
// ML-DSA-44 implementation. The exchanged protocol is the JSON operation
// contract in dew/host.ts; in-flight requests answer pending and the app
// polls, matching the documented host interface.
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { decodeHex, isHex } from "../../../../../modules/bytes/hex";
import { digestSha256, sha256 } from "../../../../../modules/crypto/sha256";
import { byteLength, encodeUtf8 } from "../../../../../modules/text/utf8";

const ORIGIN = "https://api.waozi.xyz";
const HUB = "https://account.waozi.xyz";
const ENTITY = "https://entity.waozi.xyz/?account=";
const PLAN_PATH = "/api/v1/storage/plan";
const ADDRESS_PATH = "/api/v1/tokens/purchases/monero/address";
const DEPOSITS_PATH = "/api/v1/tokens/purchases/monero/deposits";
const RATES_PATH = "/api/v1/rates";
const FRIENDS_PATH = "/api/v1/friends";
const REWARDS_PATH = "/api/v1/rewards";
const TIMEOUT = 20000;
const BODY_MAX = 1048576;

type Reply = { state: string; code: number; body: unknown };
type Keys = { accountId: string; publicKey: string; privateKey: string };

const pendingReply: Reply = { state: "pending", code: 0, body: null };
const unavailableReply: Reply = { state: "unavailable", code: 0, body: null };

function done(code: number, body: unknown): Reply {
  return { state: "done", code, body };
}

function parse(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function parseReply(input: string): Record<string, unknown> {
  const parsed = parse(input);
  return parsed ?? { operation: "", data: {} };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function integer(value: unknown, min: number, max: number): number {
  return typeof value === "number" &&
    value >= min &&
    value <= max &&
    Number.isInteger(value)
    ? value
    : -1;
}

function plainName(value: string, max: number): boolean {
  return value.length > 0 && value.length <= max && /^[A-Za-z0-9._:-]+$/.test(value);
}

function quote(text: string): string {
  let out = '"';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 34 || code === 92) {
      out += "\\" + text.charAt(i);
    } else if (code >= 32 && code <= 126) {
      out += text.charAt(i);
    } else {
      out +=
        "\\u00" +
        ((code >> 4) & 15).toString(16).toUpperCase() +
        (code & 15).toString(16).toUpperCase();
    }
  }
  return out + '"';
}

function store(name: string): string {
  try {
    return localStorage.getItem("dew-host:" + name) ?? "";
  } catch {
    return "";
  }
}

function keep(name: string, value: string): void {
  try {
    localStorage.setItem("dew-host:" + name, value);
  } catch {}
}

function publicId(publicKey: string): string | undefined {
  if (!isHex(publicKey, 2624)) {
    return undefined;
  }
  const bytes = decodeHex(publicKey);
  if (bytes === undefined) {
    return undefined;
  }
  const digest = digestSha256(bytes);
  return digest === undefined
    ? undefined
    : digest.map((b) => b.toString(16).padStart(2, "0")).join("");
}

// The stored document is the shared account-key-v1 recovery text, so the
// hub handover, Entity exports and Dew all read the same file format.
function readKeys(): Keys | undefined {
  const document = store("account.key");
  if (!document || byteLength(document) >= 8200 || document.includes("\u0000")) {
    return undefined;
  }
  const lines = document.split("\n");
  if (
    lines.length < 5 ||
    lines[0] !== "account-key-v1" ||
    lines[1] !== "algorithm=ML-DSA-44" ||
    !lines[2].startsWith("public_id=") ||
    !lines[3].startsWith("public_key=") ||
    !lines[4].startsWith("private_key=")
  ) {
    return undefined;
  }
  const accountId = lines[2].slice(10),
    publicKey = lines[3].slice(11).toLowerCase(),
    privateKey = lines[4].slice(12).toLowerCase();
  if (!isHex(accountId, 64) || !isHex(publicKey, 2624) || !isHex(privateKey, 5120)) {
    return undefined;
  }
  if (publicId(publicKey) !== accountId.toLowerCase()) {
    return undefined;
  }
  return { accountId: accountId.toLowerCase(), publicKey, privateKey };
}

function sign(privateKey: string, message: string): string | undefined {
  const secret = decodeHex(privateKey);
  if (secret === undefined) {
    return undefined;
  }
  const result = ml_dsa44.sign(secret, encodeUtf8(message));
  return result.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function profileText(): string {
  return store("entity.json");
}

function profileName(): string {
  const profile = parse(profileText());
  return profile ? text(profile["name"]) : "";
}

async function fetchResponse(
  method: string,
  url: string,
  headers: [string, string][],
  body: string
): Promise<Reply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    const response = await fetch(url, {
      method,
      headers,
      body: method === "GET" ? undefined : body,
      signal: controller.signal,
      redirect: "manual",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store"
    });
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    if (reader) {
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) {
            break;
          }
          if (length + part.value.length > BODY_MAX) {
            await reader.cancel();
            return unavailableReply;
          }
          chunks.push(part.value);
          length += part.value.length;
        }
      } finally {
        reader.releaseLock();
      }
    }
    const bytes = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    return done(response.status, parse(decoded) ?? null);
  } catch {
    return unavailableReply;
  } finally {
    clearTimeout(timer);
  }
}

export function prepare() {
  let disposed = false;
  let frame: HTMLIFrameElement | undefined;
  let hubReady: Promise<boolean> | undefined;
  let sequence = 0;
  const waiting = new Map<number, () => void>();
  const flights = new Map<string, Promise<void>>();
  const results = new Map<string, Reply>();
  const balance = new Map<string, number>();
  const receipts = new Map<string, Reply>();
  const claims = new Map<
    string,
    { reward: string; units: number; balance: number; credited: boolean }
  >();
  const session = { token: "", expiresAt: 0 };

  function storeSession(): void {
    keep("session", JSON.stringify(session));
  }

  function loadSession(): void {
    const saved = parse(store("session"));
    if (
      saved &&
      typeof saved["token"] === "string" &&
      typeof saved["expiresAt"] === "number"
    ) {
      session.token = saved["token"] as string;
      session.expiresAt = saved["expiresAt"] as number;
    }
  }

  function clientId(): string {
    let id = store("client-id");
    if (!isHex(id, 64)) {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      keep("client-id", id);
    }
    return id;
  }

  // The account hub hands over the shared key exactly as it does for the
  // released waozi.xyz sites; a hub that cannot be reached leaves the
  // locally stored account in place.
  function apply(answer: unknown): void {
    const data = answer as Record<string, unknown> | null;
    if (
      !data ||
      data["ok"] !== true ||
      typeof data["key"] !== "string" ||
      typeof data["owner"] !== "string"
    ) {
      return;
    }
    if (data["key"]) {
      keep("account.key", data["key"] as string);
    }
    if (typeof data["profile"] === "string" && data["profile"]) {
      keep("entity.json", data["profile"] as string);
    }
  }

  function open(): Promise<boolean> {
    if (!hubReady) {
      hubReady = new Promise<boolean>((resolve) => {
        frame = document.createElement("iframe");
        frame.src = HUB + "/hub";
        frame.title = "Waozi sign-in";
        frame.tabIndex = -1;
        frame.setAttribute("aria-hidden", "true");
        frame.style.display = "none";
        window.addEventListener("message", (event: MessageEvent) => {
          if (event.origin !== HUB || !frame || event.source !== frame.contentWindow) {
            return;
          }
          const data = event.data as Record<string, unknown> | null;
          if (!data) {
            return;
          }
          if (data["type"] === "ready") {
            resolve(true);
            return;
          }
          if (data["type"] === "changed") {
            apply(data);
            return;
          }
          const waitingCall = waiting.get(data["id"] as number);
          if (waitingCall) {
            waiting.delete(data["id"] as number);
            apply(data);
            waitingCall();
          }
        });
        (document.body || document.documentElement).appendChild(frame);
      });
    }
    return hubReady;
  }

  function askHub(timeout: number): void {
    const id = ++sequence;
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        waiting.delete(id);
      }
    }, timeout);
    open().then(
      () => {
        if (settled || !frame?.contentWindow) {
          clearTimeout(timer);
          return;
        }
        waiting.set(id, () => {
          settled = true;
          clearTimeout(timer);
        });
        frame.contentWindow.postMessage({ type: "get", id }, HUB);
      },
      () => clearTimeout(timer)
    );
  }

  function sessionValid(): boolean {
    return session.token.length > 0 && session.expiresAt > Date.now();
  }

  async function login(keys: Keys): Promise<boolean> {
    const challenge = await fetchResponse(
      "GET",
      ORIGIN + "/api/v1/sync/challenge?user_id=" + keys.accountId,
      [["Accept", "application/json"]],
      ""
    );
    if (challenge.state !== "done" || challenge.code !== 200) {
      return false;
    }
    const body = challenge.body as Record<string, unknown> | null;
    const nonce = body ? text(body["nonce"]) : "";
    if (!isHex(nonce, 64)) {
      return false;
    }
    const loginBody = JSON.stringify({
      user_id_hash: keys.accountId,
      client_id: clientId(),
      public_key: keys.publicKey
    });
    if (byteLength(loginBody) >= 4096) {
      return false;
    }
    const message =
      "mesh-sync-v1\nPOST\n/api/v1/sync/login\n" +
      sha256(loginBody) +
      "\n" +
      nonce +
      "\n";
    const signature = sign(keys.privateKey, message);
    if (signature === undefined || !isHex(signature, 4840)) {
      return false;
    }
    const accepted = await fetchResponse(
      "POST",
      ORIGIN + "/api/v1/sync/login",
      [
        ["Accept", "application/json"],
        ["Content-Type", "application/json"],
        ["X-Mesh-User", keys.accountId],
        ["X-Mesh-Signature", signature]
      ],
      loginBody
    );
    if (accepted.state !== "done" || accepted.code < 200 || accepted.code >= 300) {
      return false;
    }
    const value = accepted.body as Record<string, unknown> | null;
    const token = value ? text(value["auth_token"]) : "";
    if (!token.length || token.length >= 4096 || /[\u0000-\u001f\\]/.test(token)) {
      return false;
    }
    const lifetime = integer(value?.["expires_in_seconds"], 1, 2147483647);
    session.token = token;
    session.expiresAt = Date.now() + (lifetime > 0 ? lifetime : 3600) * 1000;
    storeSession();
    return true;
  }

  async function bearer(
    keys: Keys,
    method: string,
    path: string,
    body: string
  ): Promise<Reply> {
    if (!sessionValid() && !(await login(keys))) {
      return unavailableReply;
    }
    const headers: [string, string][] = [
      ["Accept", "application/json"],
      ["X-Mesh-User", keys.accountId],
      ["X-Mesh-Client", clientId()],
      ["Authorization", "Bearer " + session.token]
    ];
    if (body) {
      headers.push(["Content-Type", "application/json"]);
    }
    let reply = await fetchResponse(method, ORIGIN + path, headers, body);
    if (reply.state === "done" && reply.code === 401) {
      session.token = "";
      storeSession();
      if (await login(keys)) {
        headers[3] = ["Authorization", "Bearer " + session.token];
        reply = await fetchResponse(method, ORIGIN + path, headers, body);
      }
    }
    return reply;
  }

  function keysFor(owner: string): Keys | undefined {
    const keys = readKeys();
    return keys && keys.accountId === owner.toLowerCase() ? keys : undefined;
  }

  async function exchange(key: string, run: () => Promise<Reply>): Promise<Reply> {
    const finished = results.get(key);
    if (finished !== undefined) {
      results.delete(key);
      return finished;
    }
    if (flights.has(key)) {
      return pendingReply;
    }
    const flight = run()
      .then((reply) => results.set(key, reply))
      .catch(() => results.set(key, unavailableReply))
      .finally(() => flights.delete(key));
    flights.set(key, flight);
    return pendingReply;
  }

  async function runSigned(
    owner: string,
    method: string,
    path: string
  ): Promise<Reply> {
    const keys = keysFor(owner);
    if (!keys) {
      return unavailableReply;
    }
    const reply = await bearer(keys, method, path, "");
    if (reply.state === "done" && reply.code >= 200 && reply.code < 300) {
      const plan = reply.body as Record<string, unknown> | null;
      const inner = plan ? (plan["plan"] as Record<string, unknown> | null) : null;
      const units = integer(inner?.["balance"], 0, 9007199254740991);
      if (units >= 0) {
        balance.set(owner, units);
      }
    }
    return reply;
  }

  async function runPublic(method: string, path: string): Promise<Reply> {
    return fetchResponse(method, ORIGIN + path, [["Accept", "application/json"]], "");
  }

  async function runReferrals(owner: string, cursor: string): Promise<Reply> {
    const keys = keysFor(owner);
    if (!keys) {
      return unavailableReply;
    }
    const page = await bearer(
      keys,
      "GET",
      cursor ? FRIENDS_PATH + "?cursor=" + cursor : FRIENDS_PATH,
      ""
    );
    const summary = await bearer(
      keys,
      "GET",
      FRIENDS_PATH + "/stats?app=dew&practice=referrals&metric=referrals",
      ""
    );
    if (page.state !== "done" || summary.state !== "done") {
      return unavailableReply;
    }
    return done(page.code, { summary: summary.body, page: page.body });
  }

  async function runAccept(owner: string, code: string): Promise<Reply> {
    const keys = keysFor(owner);
    if (!keys) {
      return unavailableReply;
    }
    const reply = await bearer(
      keys,
      "POST",
      FRIENDS_PATH,
      '{"target":' + quote(code) + "}"
    );
    if (reply.state === "done") {
      receipts.set(owner, reply);
    }
    return reply;
  }

  async function runClaim(owner: string, reward: string): Promise<Reply> {
    const keys = keysFor(owner);
    if (!keys) {
      return unavailableReply;
    }
    const reply = await bearer(
      keys,
      "POST",
      REWARDS_PATH,
      '{"reward":' + quote(reward) + "}"
    );
    if (reply.state === "done" && reply.code >= 200 && reply.code < 300) {
      const value = reply.body as Record<string, unknown> | null;
      const units = integer(value?.["units"], 1, 9007199254740991);
      const account = integer(value?.["balance"], 0, 9007199254740991);
      if (units > 0 && account >= 0 && typeof value?.["credited"] === "boolean") {
        claims.set(owner, {
          reward,
          units,
          balance: account,
          credited: value["credited"] as boolean
        });
      }
    }
    return reply;
  }

  function immediate(
    operation: string,
    data: Record<string, unknown>
  ): Reply | undefined {
    const owner = text(data["owner"]);
    if (operation === "launch") {
      const query: Record<string, string> = {};
      new URLSearchParams(location.search).forEach((value, key) => {
        if (key.length <= 64 && value.length <= 256) {
          query[key] = value;
        }
      });
      return done(0, { path: location.pathname, query });
    }
    if (operation === "profile") {
      const keys = readKeys();
      return done(0, {
        accountID: keys ? keys.accountId : "",
        name: keys ? profileName() : "",
        language: (navigator.language || "en").slice(0, 2).toLowerCase(),
        platform: "web"
      });
    }
    if (operation === "balance") {
      const keys = keysFor(owner);
      const units = keys && balance.has(owner) ? (balance.get(owner) as number) : -1;
      return done(0, { connected: keys !== undefined, units });
    }
    if (operation === "referral-status") {
      return receipts.get(owner) ?? pendingReply;
    }
    if (operation === "claim-status") {
      const claim = claims.get(owner);
      return claim
        ? done(200, {
            status: "done",
            reward: claim.reward,
            units: claim.units,
            balance: claim.balance,
            credited: claim.credited
          })
        : pendingReply;
    }
    return undefined;
  }

  function invoke(operation: string, data: Record<string, unknown>): Reply {
    const now = immediate(operation, data);
    if (now !== undefined) {
      return now;
    }
    const owner = text(data["owner"]);
    if (operation === "signin") {
      try {
        window.open(HUB + "/", "_blank", "noopener");
      } catch {}
      askHub(5000);
      return done(0, null);
    }
    if (operation === "profile-open") {
      const target = text(data["owner"]);
      if (isHex(target, 64)) {
        try {
          window.open(ENTITY + target, "_blank", "noopener");
        } catch {}
        return done(0, null);
      }
      return unavailableReply;
    }
    if (operation === "open") {
      const url = text(data["url"]);
      if (
        url.length > 11 &&
        url.length <= 2048 &&
        (url.startsWith("https://") || url.startsWith("http://")) &&
        !/[\u0000-\u0020\u007f-\uffff]/.test(url)
      ) {
        try {
          window.open(url, "_blank", "noopener");
        } catch {}
        return done(0, null);
      }
      return unavailableReply;
    }
    if (operation === "copy") {
      const value = text(data["value"]);
      if (value.length > 0 && value.length <= 8192) {
        navigator.clipboard?.writeText(value).catch(() => {});
        return done(0, null);
      }
      return unavailableReply;
    }
    if (operation === "refresh") {
      if (!isHex(owner, 64)) {
        return unavailableReply;
      }
      return exchange("refresh:" + owner, async () => {
        const keys = keysFor(owner);
        return keys ? runSigned(owner, "GET", PLAN_PATH) : unavailableReply;
      });
    }
    if (operation === "signed") {
      const request = (data["request"] ?? {}) as Record<string, unknown>;
      const target = text(request["path"]);
      if (
        !isHex(owner, 64) ||
        text(request["method"]) !== "GET" ||
        text(request["body"]) !== "" ||
        ![PLAN_PATH, ADDRESS_PATH, DEPOSITS_PATH].includes(target)
      ) {
        return unavailableReply;
      }
      return exchange("signed:" + owner + ":" + target, () =>
        runSigned(owner, "GET", target)
      );
    }
    if (operation === "public") {
      const request = (data["request"] ?? {}) as Record<string, unknown>;
      const target = text(request["path"]);
      const code = target.startsWith(ADDRESS_PATH + "/")
        ? target.slice(ADDRESS_PATH.length + 1)
        : "";
      const validCode = /^[A-Za-z0-9._-]{1,64}$/.test(code);
      if (
        text(request["method"]) !== "GET" ||
        text(request["body"]) !== "" ||
        (target !== RATES_PATH && !validCode)
      ) {
        return unavailableReply;
      }
      return exchange("public:" + target, () => runPublic("GET", target));
    }
    if (operation === "referrals") {
      const cursor = text(data["cursor"]);
      if (!isHex(owner, 64) || (cursor && !/^[A-Za-z0-9._:-]{1,128}$/.test(cursor))) {
        return unavailableReply;
      }
      return exchange("referrals:" + owner + ":" + cursor, () =>
        runReferrals(owner, cursor)
      );
    }
    if (operation === "accept") {
      const code = text(data["code"]);
      if (!isHex(owner, 64) || !/^[A-Za-z0-9_-]{1,128}$/.test(code)) {
        return unavailableReply;
      }
      return exchange("accept:" + owner + ":" + code, () => runAccept(owner, code));
    }
    if (operation === "claim") {
      const reward = text(data["reward"]);
      if (!isHex(owner, 64) || !plainName(reward, 64)) {
        return unavailableReply;
      }
      return exchange("claim:" + owner + ":" + reward, () => runClaim(owner, reward));
    }
    return unavailableReply;
  }

  loadSession();
  askHub(2500);

  return {
    call: (input: string): string => {
      if (disposed || typeof input !== "string" || input.length > 16384) {
        return JSON.stringify(unavailableReply);
      }
      const request = parseReply(input);
      const operation = text(request["operation"]);
      const data = (request["data"] ?? {}) as Record<string, unknown>;
      return JSON.stringify(invoke(operation, data));
    },
    dispose: () => {
      disposed = true;
      flights.clear();
      results.clear();
      if (frame) {
        frame.remove();
        frame = undefined;
      }
    }
  };
}

/* The installed-application identity of this provider: the browser store
   verifies it against install.json before loading the module, mirroring
   the identity probe of the native per-revision service contract. */
export const identity = { id: "dew", api: 1 };

/* The one service binding this provider serves: the store child forwards
   exactly this binding to the module and never the reserved apps binding
   or any other service. */
export const binding = "dew-host";
