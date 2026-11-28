import "./style.css";
import { runContentScript } from "../../src/content";

export default defineContentScript({
  matches: [
    "https://rating.chgk.info/tournament/*",
    "https://rating.chgk.info/tournaments/*",
    "https://rating.chgk.gg/b/tournament/*",
  ],
  runAt: "document_idle",
  main() {
    runContentScript();
  },
});
