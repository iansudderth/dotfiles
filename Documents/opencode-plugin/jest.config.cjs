module.exports = {
  testMatch: ["<rootDir>/src/**/*.test.ts"],
  transform: { "^.+\\.ts$": ["@swc/jest", { module: { type: "commonjs" } }] },
};
