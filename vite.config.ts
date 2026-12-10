import { gui } from "@opencode/plugin/gui/vite";
import { defineConfig } from "vite";

// Builds the `./gui-experimental` bundle: src/gui.tsx -> dist/gui-experimental.cjs.
export default defineConfig({ plugins: [gui()] });
