import { Route, Switch } from "wouter";
import { platformAccount, platformDirectory, platformPayments, platformSettings, platformSetup, platformSubscriptions } from "../shared/platform-paths";
import { NotFound } from "./components/not-found";
import PlatformReview from "./pages/platform/review";
import { PlatformSetup } from "./pages/platform/account";

export default function PlatformRoutes() {
  return <Switch>
    <Route path={platformSetup} component={PlatformSetup} />
    <Route path={platformAccount} component={PlatformReview} />
    <Route path={platformDirectory} component={PlatformReview} />
    <Route path={platformPayments} component={PlatformReview} />
    <Route path={platformSubscriptions} component={PlatformReview} />
    <Route path={platformSettings} component={PlatformReview} />
    <NotFound />
  </Switch>;
}
