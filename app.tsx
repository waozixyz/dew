import { parseJson } from "ziran";
import { service } from "ziran/host";
import { createDewView } from "./ui";
import { hostFromCall } from "./host";
import { fields } from "./model";

// The Tao host injects the dew-host provider for the one installed Dew app.
const callHost = service("dew-host");
const host = hostFromCall((operation: string, data: unknown) => {
  const reply = callHost(JSON.stringify({ operation, data }));
  if (reply === undefined) {
    return null;
  }
  const parsed = parseJson(reply);
  return parsed.ok ? parsed.value : null;
});

function launchData() {
  const raw = callHost(JSON.stringify({ operation: "launch", data: null }));
  return fields(raw === undefined ? null : parseJson(raw).value);
}

const view = createDewView(host, launchData());
const App = view.App;

/** The API 1 service contract shared by every dependent app. */
export function DewService(request: string): string {
  return view.api(view.frameTime(), request);
}

export default (
  <window
    title="Dew"
    w={720}
    h={800}
    bg={
      view.appearance.result.value.state === "ready"
        ? view.appearance.result.value.theme.colors.window
        : undefined
    }
  >
    {App()}
  </window>
);
