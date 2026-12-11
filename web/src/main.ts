import { createApp } from "vue";
import App from "./App.vue";
import { desktop } from "./lib/store";
import "./style.css";

if (desktop) document.documentElement.classList.add("mac");
createApp(App).mount("#app");
