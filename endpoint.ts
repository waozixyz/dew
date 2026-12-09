import { parseJson } from "ziran";
import { service } from "ziran/host";
import { hostFromCall } from "./host";
import { fields } from "./model";
import { createDewService } from "./service";

export const callHost = service("dew-host");

const host = hostFromCall((operation: string, data: unknown) => {
  const reply = callHost(JSON.stringify({ operation, data }));
  if (reply === undefined) {
    return null;
  }
  const parsed = parseJson(reply);
  return parsed.ok ? parsed.value : null;
});

const launch = callHost(JSON.stringify({ operation: "launch", data: null }));
const core = createDewService(
  host,
  fields(launch === undefined ? null : parseJson(launch).value)
);

/** API 1 for the headless Dew installation on every platform. */
export function DewService(request: string): string {
  return core.api(0, request);
}
