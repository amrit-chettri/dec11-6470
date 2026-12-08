import { lazy, Suspense, type PropsWithChildren } from "react";
import { useLocation } from "wouter";
import { Loading } from "./components/kit";
import { isPlatformPath } from "../shared/platform-paths";
import { Provider } from "./components/provider";

const RestaurantRoutes = HK_WEB_SURFACE !== "platform" ? lazy(() => import("./restaurant-routes")) : null;
const PlatformRoutes = HK_WEB_SURFACE !== "restaurant" ? lazy(() => import("./platform-routes")) : null;

function App({ children }: PropsWithChildren) {
  const [path] = useLocation();
  const View = HK_WEB_SURFACE === "platform" || (HK_WEB_SURFACE === "combined" && isPlatformPath(path))
    ? PlatformRoutes : RestaurantRoutes;
  return (
    <Provider>
      <Suspense fallback={<Loading label="Loading…" />}>
        {View && <View />}
      </Suspense>
      {children}
    </Provider>
  );
}

export default App;
