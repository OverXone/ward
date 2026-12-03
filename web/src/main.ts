import { createApp, watchEffect } from "vue";
import App from "./App.vue";
import { installAudioUnlock } from "./alerts";
import { lang } from "./i18n";
import { start } from "./store";
import { installWakeLock } from "./wake";
import "./styles.css";

installAudioUnlock();
installWakeLock();
start();
watchEffect(() => (document.documentElement.lang = lang()));
createApp(App).mount("#app");
