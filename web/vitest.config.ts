import { mergeConfig } from "vite";
import { defineConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default mergeConfig(viteConfig, defineConfig({ test: { environment: "happy-dom", include: ["test/**/*.test.ts"] } }));
