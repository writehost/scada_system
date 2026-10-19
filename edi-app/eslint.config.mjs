import tseslint from "typescript-eslint"

export default [
  { ignores: [".next/**", "node_modules/**", "components/flow/generated/**"] },
  {
    files: ["app/flow/**/*.ts", "app/flow/**/*.tsx", "components/flow/**/*.tsx", "lib/flow/**/*.ts"],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-debugger": "error", "no-constant-condition": "error", "no-duplicate-case": "error",
    },
  },
]
