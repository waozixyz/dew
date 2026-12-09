import { parseJson, print } from "ziran";
import { callHost, DewService as requestDew } from "./endpoint";
import { amount, fields, text } from "./model";

// Dew-owned endpoint for the POSIX service registry: the registry runs this
// installed binary per request, so there is no bundled provider and no
// daemon. Exactly one UTF-8 DewService request arrives on standard input and
// reading continues to EOF; the single UTF-8 JSON reply line goes to standard
// output. The linked dew-host provider performs every operating-system step,
// including reading the request. Nothing links the theme or any other UI
// provider, so the image runs headless without a view.
/** One request per process: surrounding whitespace, including the trailing
    newline a caller sends before EOF, is not part of the request. */
function trimmed(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) <= 32) {
    start++;
  }
  while (end > start && value.charCodeAt(end - 1) <= 32) {
    end--;
  }
  return value.slice(start, end);
}

/** The installed-application entry point: the Android provider and every
    consumer of the shared installation call this export with one UTF-8
    request and read one UTF-8 JSON reply. */
export function DewService(request: string): string {
  return requestDew(request);
}

const raw = callHost(JSON.stringify({ operation: "stdin", data: null }));
const answer = fields(raw === undefined ? null : parseJson(raw).value);
const state = text(answer.state);
const request = trimmed(text(answer.body));

print(
  state === "done" && amount(answer.code) === 200 && request !== ""
    ? DewService(request)
    : state === "done" && amount(answer.code) === 413
      ? JSON.stringify({ status: "oversized" })
      : JSON.stringify({ status: "empty" })
);
