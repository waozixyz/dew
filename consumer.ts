import { parseJson } from "ziran";
import { service } from "ziran/host";

const installedDew = service("dew");

/** Send an API 1 command to the one installed Dew instance. */
export function requestDew(command: string): unknown {
  const reply = installedDew(command);
  if (reply === undefined) {
    return undefined;
  }
  const parsed = parseJson(reply);
  return parsed.ok ? parsed.value : undefined;
}
