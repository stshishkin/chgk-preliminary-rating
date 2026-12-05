import "../content/style.css";
import "../content/model-parameters.css";
import "./style.css";
import { runContentScript } from "../../src/content";

runContentScript({ demoMode: true });
