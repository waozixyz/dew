// Dew host provider: the real browser side of the installed Dew PWA. It
// receives the shared account through the Waozi account hub exactly like the
// released sites, keeps the account documents in this origin's storage, and
// performs the actual authenticated Mesh requests with the pinned FIPS 204
// ML-DSA-44 implementation. The exchanged protocol is the JSON operation
// contract in dew/host.ts; in-flight requests answer pending and the app
// polls, matching the documented host interface.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";

const ORIGIN = "https://api.waozi.xyz";
const HUB = "https://account.waozi.xyz";
const ENTITY = "https://entity.waozi.xyz/";
const PLAN_PATH = "/api/v1/storage/plan";
const ADDRESS_PATH = "/api/v1/tokens/purchases/monero/address";
const DEPOSITS_PATH = "/api/v1/tokens/purchases/monero/deposits";
const PAYPAL_PATH = "/api/v1/tokens/purchases/paypal";
const PAYPAL_PAGE = "https://www.paypal.com/";
const RATES_PATH = "/api/v1/rates";
const REFERRALS_PATH = "/api/v1/referrals";
const REWARDS_PATH = "/api/v1/rewards";
const TIMEOUT = 20000;
const BODY_MAX = 1048576;
const utf8 = new TextEncoder();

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

function isHex(value: string, length: number): boolean {
  return value.length === length && !/[^0-9a-f]/i.test(value);
}

// The stored document is the shared account-key-v1 recovery text, so the
// hub handover, Entity exports and Dew all read the same file format.
function readKeys(): Keys | undefined {
  const document = store("account.key");
  if (
    !document ||
    utf8.encode(document).length >= 8200 ||
    document.includes("\u0000")
  ) {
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
  if (bytesToHex(sha256(hexToBytes(publicKey))) !== accountId.toLowerCase()) {
    return undefined;
  }
  return { accountId: accountId.toLowerCase(), publicKey, privateKey };
}

function sign(privateKey: string, message: string): string {
  const secret = hexToBytes(privateKey);
  return bytesToHex(ml_dsa44.sign(utf8.encode(message), secret));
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
  const lifetime = new AbortController();
  let frame: HTMLIFrameElement | undefined;
  let hubReady: Promise<boolean> | undefined;
  let sequence = 0;
  const waiting = new Map<number, () => void>();
  const flights = new Set<string>();
  const results = new Map<string, Reply>();
  const balance = new Map<string, number>();
  const session = { owner: "", token: "", expiresAt: 0 };
  const logins = new Map<string, Promise<boolean>>();

  function storeSession(): void {
    keep("session", JSON.stringify(session));
  }

  function loadSession(): void {
    const saved = parse(store("session"));
    if (
      saved &&
      typeof saved["owner"] === "string" &&
      typeof saved["token"] === "string" &&
      typeof saved["expiresAt"] === "number"
    ) {
      session.owner = saved["owner"];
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
    if (data["initialized"] !== true) {
      return;
    }
    if (session.owner !== data["owner"] || !data["key"]) {
      session.owner = "";
      session.token = "";
      session.expiresAt = 0;
      storeSession();
      balance.clear();
      results.clear();
    }
    keep("account.key", data["key"]);
    keep("entity.json", text(data["profile"]));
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
        window.addEventListener(
          "message",
          (event: MessageEvent) => {
            if (
              event.origin !== HUB ||
              !frame ||
              event.source !== frame.contentWindow
            ) {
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
          },
          { signal: lifetime.signal }
        );
        // Ziran reconciles all body children on mount and every repaint.
        // Keep the account bridge alive outside that managed subtree.
        document.documentElement.appendChild(frame);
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

  function ensureLogin(keys: Keys): Promise<boolean> {
    if (
      session.owner === keys.accountId &&
      session.token &&
      session.expiresAt > Date.now()
    ) {
      return Promise.resolve(true);
    }
    // A new view requests the plan, address and dashboard together. Share
    // one challenge and login across those reads for the same account.
    const pending = logins.get(keys.accountId);
    if (pending) {
      return pending;
    }
    const started = login(keys).finally(() => logins.delete(keys.accountId));
    logins.set(keys.accountId, started);
    return started;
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
    const loginBytes = utf8.encode(loginBody);
    if (loginBytes.length >= 4096) {
      return false;
    }
    const message =
      "mesh-sync-v1\nPOST\n/api/v1/sync/login\n" +
      bytesToHex(sha256(loginBytes)) +
      "\n" +
      nonce +
      "\n";
    const signature = sign(keys.privateKey, message);
    if (!isHex(signature, 4840)) {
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
    if (disposed || !keysFor(keys.accountId)) {
      return false;
    }
    session.owner = keys.accountId;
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
    if (!(await ensureLogin(keys)) || session.owner !== keys.accountId) {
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
    if (reply.state === "done" && reply.code === 401 && keysFor(keys.accountId)) {
      if (headers[3][1] === "Bearer " + session.token) {
        session.token = "";
        storeSession();
      }
      if ((await ensureLogin(keys)) && session.owner === keys.accountId) {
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

  function exchange(key: string, run: () => Promise<Reply>): Reply {
    const finished = results.get(key);
    if (finished !== undefined) {
      results.delete(key);
      return finished;
    }
    if (flights.has(key)) {
      return pendingReply;
    }
    flights.add(key);
    void run()
      .then((reply) => results.set(key, reply))
      .catch(() => results.set(key, unavailableReply))
      .finally(() => flights.delete(key));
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
    const summary = await bearer(keys, "GET", REFERRALS_PATH + "/me", "");
    if (summary.code !== 200) {
      return summary;
    }
    const path =
      REFERRALS_PATH +
      "/accepted" +
      (cursor ? "?cursor=" + encodeURIComponent(cursor) : "");
    const page = await bearer(keys, "GET", path, "");
    return page.code === 200
      ? done(200, { summary: summary.body, page: page.body })
      : page;
  }

  async function runAccept(
    owner: string,
    code: string,
    source: string
  ): Promise<Reply> {
    const keys = keysFor(owner);
    if (!keys) {
      return unavailableReply;
    }
    const body = JSON.stringify({
      code,
      request_id: bytesToHex(sha256(utf8.encode(owner + ":" + code))),
      source_app_id:
        plainName(source, 64) && source !== "." && source !== ".." ? source : ""
    });
    return bearer(keys, "POST", REFERRALS_PATH + "/claim", body);
  }

  // The node creates the purchase and names PayPal's page for it. The browser
  // goes there in the same tab, and PayPal sends it back to Dew.
  async function runPayPal(owner: string, body: string): Promise<Reply> {
    const keys = keysFor(owner);
    if (!keys) {
      return unavailableReply;
    }
    const reply = await bearer(keys, "POST", PAYPAL_PATH, body);
    if (reply.state !== "done" || reply.code !== 201) {
      return reply;
    }
    const answer = (reply.body ?? {}) as Record<string, unknown>;
    const page = text(answer["pay_url"]);
    if (
      !page.startsWith(PAYPAL_PAGE) ||
      page.length > 2048 ||
      /[\u0000-\u0020\u007f-\uffff]/.test(page) ||
      disposed ||
      !keysFor(owner)
    ) {
      return unavailableReply;
    }
    location.assign(page);
    return done(201, null);
  }

  async function runClaim(owner: string, reward: string): Promise<Reply> {
    const keys = keysFor(owner);
    if (!keys) {
      return unavailableReply;
    }
    const reply = await bearer(keys, "POST", REWARDS_PATH, JSON.stringify({ reward }));
    if (reply.code === 403) {
      return done(403, { status: "ineligible" });
    }
    if (reply.code !== 200 || !reply.body || typeof reply.body !== "object") {
      return unavailableReply;
    }
    return done(200, { ...reply.body, status: "done" });
  }

  // Writes are submitted once. Status polling reads their terminal response,
  // including failures, and never triggers a second submission.
  function submit(key: string, run: () => Promise<Reply>): Reply {
    if (flights.has(key)) {
      return done(409, { status: "busy" });
    }
    results.delete(key);
    return exchange(key, run);
  }

  function immediate(operation: string, data: Record<string, unknown>): unknown {
    const owner = text(data["owner"]);
    if (operation === "launch") {
      const query: Record<string, string> = {};
      new URLSearchParams(location.search).forEach((value, key) => {
        if (key.length <= 64 && value.length <= 256) {
          query[key] = value;
        }
      });
      const referral = (
        window as Window & {
          DewReferral?: {
            requested: boolean;
            code: string;
            platform: string;
            sourceApp: string;
          };
        }
      ).DewReferral;
      if (referral?.requested) {
        query.view = "referrals";
        query.ref = referral.code;
        query.platform = referral.platform;
        query.app = referral.sourceApp;
        delete query.code;
        delete query.referral;
        // The landing script already decoded and validated the path code.
        return { path: "/referrals", query };
      }
      return { path: location.pathname, query };
    }
    if (operation === "profile") {
      const keys = readKeys();
      return {
        accountID: keys ? keys.accountId : "",
        name: keys ? profileName() : "",
        language: (navigator.language || "en").slice(0, 2).toLowerCase(),
        platform: "web"
      };
    }
    if (operation === "balance") {
      const keys = keysFor(owner);
      const units = keys && balance.has(owner) ? (balance.get(owner) as number) : -1;
      return { connected: keys !== undefined, units };
    }
    if (operation === "referral-status") {
      return results.get("accept:" + owner) ?? pendingReply;
    }
    if (operation === "paypal-status") {
      return results.get("paypal:" + owner) ?? pendingReply;
    }
    if (operation === "claim-status") {
      return results.get("claim:" + owner) ?? pendingReply;
    }
    return undefined;
  }

  function invoke(operation: string, data: Record<string, unknown>): unknown {
    const now = immediate(operation, data);
    if (now !== undefined) {
      return now;
    }
    const owner = text(data["owner"]);
    if (operation === "signin") {
      try {
        window.open(ENTITY, "_blank", "noopener");
      } catch {}
      askHub(5000);
      return done(0, null);
    }
    if (operation === "profile-open") {
      const target = text(data["owner"]);
      if (isHex(target, 64)) {
        try {
          window.open(ENTITY + "?account=" + target, "_blank", "noopener");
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
        (url.startsWith("https://trocador.app/") || url.startsWith("monero:")) &&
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
      const key = "signed:" + owner + ":" + PLAN_PATH;
      if (!flights.has(key)) {
        results.delete(key);
      }
      return exchange(key, () => runSigned(owner, "GET", PLAN_PATH));
    }
    if (operation === "signed") {
      const request = (data["request"] ?? {}) as Record<string, unknown>;
      const target = text(request["path"]);
      if (
        !isHex(owner, 64) ||
        text(request["method"]) !== "GET" ||
        text(request["body"]) !== "" ||
        ![PLAN_PATH, ADDRESS_PATH, DEPOSITS_PATH, PAYPAL_PATH].includes(target)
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
      return submit("accept:" + owner, () =>
        runAccept(owner, code, text(data["sourceApp"]))
      );
    }
    if (operation === "paypal") {
      const purchase = (data["purchase"] ?? {}) as Record<string, unknown>;
      const dew = integer(purchase["dew"], 1, 9999999);
      const cents = integer(purchase["usd_cents"], 1, 10000000);
      const language = text(purchase["language"]);
      if (!isHex(owner, 64) || dew < 0 || cents < 0 || !/^[a-z]{0,2}$/.test(language)) {
        return unavailableReply;
      }
      return submit("paypal:" + owner, () =>
        runPayPal(owner, JSON.stringify({ dew, usd_cents: cents, language }))
      );
    }
    if (operation === "claim") {
      const reward = text(data["reward"]);
      if (!isHex(owner, 64) || !plainName(reward, 64)) {
        return unavailableReply;
      }
      return submit("claim:" + owner, () => runClaim(owner, reward));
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
      lifetime.abort();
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
