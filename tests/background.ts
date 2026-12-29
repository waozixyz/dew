import { parseJson, print } from "ziran";
import { callHost } from "../endpoint";
import { fields, text } from "../model";

// Run by background.py, whose node answers slowly. A window's calls return at
// once and a later poll reads the result. Without "background" they wait.
let slowest = 0;

function call(operation: string, data: unknown) {
  const start = Date.now();
  const reply = callHost(JSON.stringify({ operation, data }));
  slowest = Math.max(slowest, Date.now() - start);
  return fields(reply === undefined ? null : parseJson(reply).value);
}

function get(path: string) {
  return { method: "GET", path, body: "" };
}

function poll(operation: string, data: unknown) {
  const end = Date.now() + 20000;
  let answer = call(operation, data);
  let polls = 0;
  while (answer.state === "pending" && Date.now() < end) {
    const next = Date.now() + 20;
    while (Date.now() < next) {}
    answer = call(operation, data);
    polls++;
  }
  return JSON.stringify({
    state: answer.state,
    code: answer.code,
    body: answer.body,
    polls,
  });
}

const rates = { request: get("/api/v1/rates") };
print("direct " + JSON.stringify(call("public", rates)));
print("started " + text(call("background", null).state));
slowest = 0;

const owner = text(call("profile", null).accountID);
print("owner " + owner);
const plan = { owner, request: get("/api/v1/storage/plan") };
print("first " + text(call("public", rates).state));
print("rates " + poll("public", rates));
print("plan " + poll("signed", plan));
print("unknown " + JSON.stringify(call("balance", { owner })));
print("refresh " + text(call("refresh", { owner }).state));
print("page " + poll("referrals", { owner, cursor: "next" }));
print("known " + JSON.stringify(call("balance", { owner })));
print(
  "accept " +
    text(call("accept", { owner, code: "friend", sourceApp: "breeze" }).state),
);
print(
  "again " +
    JSON.stringify(
      call("accept", { owner, code: "friend", sourceApp: "breeze" }),
    ),
);
print("accepted " + poll("referral-status", { owner }));
print("kept " + poll("referral-status", { owner }));
print("claim " + text(call("claim", { owner, reward: "welcome" }).state));
print("claimed " + poll("claim-status", { owner }));
print("refused " + poll("public", { request: get("/api/v1/unlisted") }));
print("slowest " + slowest);
// The program ends during this request.
call("public", rates);
