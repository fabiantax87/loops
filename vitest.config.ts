import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    coverage: {
      provider: "v8",
      include: ["src/**"],
      // Screens are covered in the browser (e2e/); demo data is not shipped.
      exclude: ["src/**/*.test.*", "src/test/**", "src/dev/**"],
      reporter: ["text"],
    },
  },
});
