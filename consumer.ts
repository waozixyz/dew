import { parseJson } from "ziran";
import { requestInstalledApp } from "ziran/app/installed";

/** Send an API 1 command to the one installed Dew instance. */
export function requestDew(command: string): unknown {
  const reply = requestInstalledApp("dew", 1, command);
  if (reply === undefined) {
    return undefined;
  }
  const parsed = parseJson(reply);
  return parsed.ok ? parsed.value : undefined;
}
