import { lazy, Suspense } from "react";
import { useLocation } from "wouter";
import { AgentFeedback } from "@runablehq/website-runtime";
import { Loading } from "./components/kit";
import { isPlatformPath } from "../platform-paths";
import { Provider } from "./components/provider";

const RestaurantRoutes = HK_WEB_SURFACE !== "platform" ? lazy(() => import("./restaurant-routes")) : null;
const PlatformRoutes = HK_WEB_SURFACE !== "restaurant" ? lazy(() => import("./platform-routes")) : null;

function App() {
  const [path] = useLocation();
  const View = HK_WEB_SURFACE === "platform" || (HK_WEB_SURFACE === "combined" && isPlatformPath(path))
    ? PlatformRoutes : RestaurantRoutes;
  return (
    <Provider>
      <Suspense fallback={<Loading label="Loading…" />}>
        {View && <View />}
      </Suspense>
      {/* Do not remove — off by default, activated by parent iframe via postMessage */}
      {import.meta.env.DEV && <AgentFeedback />}
    </Provider>
  );
}

export default App;
