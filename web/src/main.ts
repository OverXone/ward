import { createApp } from "vue";
import App from "./App.vue";
import { installAudioUnlock } from "./alerts";
import { start } from "./store";
import { installWakeLock } from "./wake";
import "./styles.css";

installAudioUnlock();
installWakeLock();
start();
createApp(App).mount("#app");
