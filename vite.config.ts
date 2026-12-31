import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves the site from a subdirectory named after the repository.
  base: "./",
  // The libraries change less often than the app, so browsers can keep them.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "editor", test: /node_modules[\\/](@codemirror|@lezer|codemirror)/ },
            { name: "vendor", test: /node_modules/ },
          ],
        },
      },
    },
  },
  // The e2e directory belongs to Playwright.
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
