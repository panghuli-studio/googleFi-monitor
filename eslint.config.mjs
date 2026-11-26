import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { uiRules } from "./scripts/eslint-ui-rules.mjs";

export default tseslint.config(
  { ignores: ["web/**", "node_modules/**", "extension/.wxt/**", "extension/dist/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...uiRules(""),
);
