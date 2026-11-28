import "./style.css";
import { runContentScript } from "../../src/content";

const productionMatches = [
  "https://rating.chgk.info/tournament/*",
  "https://rating.chgk.info/tournaments/*",
  "https://rating.chgk.gg/b/tournament/*",
];

export default defineContentScript({
  matches:
    import.meta.env.MODE === "e2e"
      ? [...productionMatches, "http://127.0.0.1/*"]
      : productionMatches,
  runAt: "document_idle",
  main() {
    runContentScript();
  },
});
