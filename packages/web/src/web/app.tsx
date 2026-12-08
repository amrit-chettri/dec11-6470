// Managed React entrypoint. The routing and UI live in ../frontend.
import { AgentFeedback } from "@runablehq/website-runtime";
import FrontendApp from "../frontend/app";

export default function App() {
  // Feedback is off by default and activated by the parent iframe via postMessage.
  return <FrontendApp>{import.meta.env.DEV && <AgentFeedback />}</FrontendApp>;
}
