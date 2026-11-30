import "./style.css";
import "./model-parameters.css";
import { runContentScript } from "../../src/content";
import { CONTENT_SCRIPT_MATCHES } from "../../src/hosts";

export default defineContentScript({
  matches:
    import.meta.env.MODE === "e2e"
      ? [...CONTENT_SCRIPT_MATCHES, "http://127.0.0.1/*"]
      : CONTENT_SCRIPT_MATCHES,
  runAt: "document_idle",
  main() {
    runContentScript();
  },
});
