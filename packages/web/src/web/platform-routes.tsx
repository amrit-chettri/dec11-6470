import { Redirect, Route, Switch } from "wouter";
import { NotFound } from "./components/not-found";
import PlatformReview from "./pages/platform/review";
import { PlatformSetup, platformAccount, platformDirectory, platformSetup } from "./pages/platform/account";

export default function PlatformRoutes() {
  return <Switch>
    <Route path="/"><Redirect to={platformDirectory} /></Route>
    <Route path={platformSetup} component={PlatformSetup} />
    <Route path={platformAccount} component={PlatformReview} />
    <Route path="/platform" component={PlatformReview} />
    <Route path="/platform/restaurants" component={PlatformReview} />
    <Route path="/platform/payments" component={PlatformReview} />
    <Route path="/platform/subscriptions" component={PlatformReview} />
    <Route path="/platform/settings" component={PlatformReview} />
    <Route path="/platform/review" component={PlatformReview} />
    <NotFound />
  </Switch>;
}
