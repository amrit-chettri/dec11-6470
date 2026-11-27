import { Route, Switch } from "wouter";
import Index from "./pages/index";
import Menu from "./pages/menu";
import Checkout from "./pages/checkout";
import OrderPlaced from "./pages/order-placed";
import AdminLogin from "./pages/admin/login";
import AdminSignup from "./pages/admin/signup";
import AdminRecover from "./pages/admin/recover";
import Billing from "./pages/admin/billing";
import PlatformReview from "./pages/platform/review";
import AdminAccount from "./pages/admin/account";
import RestaurantPicker from "./pages/admin/restaurants";
import { AdminAccess } from "./components/admin-access";
import Overview from "./pages/admin/overview";
import Orders from "./pages/admin/orders";
import Tables from "./pages/admin/tables";
import TableDetail from "./pages/admin/table-detail";
import Bill from "./pages/admin/bill";
import MenuAdmin from "./pages/admin/menu";
import Reports from "./pages/admin/reports";
import Settings from "./pages/admin/settings";
import Admins from "./pages/admin/admins";
import { Provider } from "./components/provider";
import { AgentFeedback } from "@runablehq/website-runtime";

function App() {
  return (
    <Provider>
      <Switch>
        <Route path="/" component={Index} />
        <Route path="/menu" component={Menu} />
        <Route path="/checkout" component={Checkout} />
        <Route path="/order/:id" component={OrderPlaced} />
        <Route path="/admin/login" component={AdminLogin} />
        <Route path="/admin/signup" component={AdminSignup} />
        <Route path="/admin/recover" component={AdminRecover} />
        <Route path="/admin/restaurants"><AdminAccess><RestaurantPicker /></AdminAccess></Route>
        <Route path="/platform/review" component={PlatformReview} />
        <Route path="/admin/billing"><AdminAccess requireRestaurant allowLocked><Billing /></AdminAccess></Route>
        <Route path="/admin/account"><AdminAccess><AdminAccount /></AdminAccess></Route>
        <Route path="/admin"><AdminAccess requireRestaurant><Overview /></AdminAccess></Route>
        <Route path="/admin/orders"><AdminAccess requireRestaurant><Orders /></AdminAccess></Route>
        <Route path="/admin/tables"><AdminAccess requireRestaurant><Tables /></AdminAccess></Route>
        <Route path="/admin/tables/:id"><AdminAccess requireRestaurant><TableDetail /></AdminAccess></Route>
        <Route path="/admin/bills/:sessionId"><AdminAccess requireRestaurant><Bill /></AdminAccess></Route>
        <Route path="/admin/menu"><AdminAccess requireRestaurant><MenuAdmin /></AdminAccess></Route>
        <Route path="/admin/reports"><AdminAccess requireRestaurant><Reports /></AdminAccess></Route>
        <Route path="/admin/settings"><AdminAccess requireRestaurant><Settings /></AdminAccess></Route>
        <Route path="/admin/admins"><AdminAccess requireRestaurant><Admins /></AdminAccess></Route>
        <Route>
          <div className="flex min-h-screen items-center justify-center p-8 text-center">
            <div>
              <p className="font-display text-3xl">Page not found</p>
              <a href="/" className="mt-3 inline-block text-sm font-semibold text-[#c8702a]">Go home</a>
            </div>
          </div>
        </Route>
      </Switch>
      {/* Do not remove — off by default, activated by parent iframe via postMessage */}
      {import.meta.env.DEV && <AgentFeedback />}
    </Provider>
  );
}

export default App;
