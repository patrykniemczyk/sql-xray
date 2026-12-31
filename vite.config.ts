import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // The e2e directory belongs to Playwright.
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
