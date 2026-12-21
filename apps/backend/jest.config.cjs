/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  // Type-check test files only. Several source modules carry pre-existing type
  // errors (e.g. pino calls passing a message before the fields object) that
  // would otherwise stop any suite importing them from running. `yarn typecheck`
  // still reports those errors for source files.
  //
  // `compiler` points ts-jest at the TypeScript 5 installation in the backend's
  // own node_modules, overriding the TypeScript 7 root installation which is
  // incompatible with ts-jest ≤ 29.x (ts-jest requires typescript <7).
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      {
        diagnostics: { exclude: ["**/*.ts", "!**/*.test.ts"] },
        compiler: require.resolve("typescript", { paths: [__dirname] }),
      },
    ],
  },
  testEnvironment: "node",
  roots: ["<rootDir>/src"],
  // Backend tests are written in Jest syntax and named `*.test.ts`.
  testMatch: ["**/*.test.ts"],
  clearMocks: true,
  // Inject required env vars BEFORE any module is loaded (env.ts validates at import time)
  setupFiles: ["<rootDir>/jest.setup.ts"],
};
