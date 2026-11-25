import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["web/**", "node_modules/**", "extension/.wxt/**", "extension/.output/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
