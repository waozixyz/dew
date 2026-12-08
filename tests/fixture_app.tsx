import { createDewView } from "../ui";
import { fixtureHost } from "./fixture_host";

// The standalone behavior fixture: the shared Dew view with the canned host.
// It has no host service, so the current pipeline builds it for native UI runs
// and for the browser fixture without an installed Dew host.
const view = createDewView(fixtureHost, { path: "/", query: {} });
const App = view.App;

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
