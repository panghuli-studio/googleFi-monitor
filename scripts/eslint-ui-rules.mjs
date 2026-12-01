import { existsSync, readFileSync } from "node:fs";

const NATIVE = ["button", "input", "select", "textarea", "table", "label"];
const MESSAGE = "Use shadcn components for UI controls (Button/Input/Select/Textarea/Table/Label), see docs/design/COMPONENTS.md; use components/ui/chart for charts instead of hand-written <svg>.";

export const UI_RULE_MARK = "[ui-guard]";

const rule = [
  "error",
  {
    selector: `JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^(${NATIVE.join("|")})$/]`,
    message: `${UI_RULE_MARK} Do not hand-write native <button>/<input>/<select>/<textarea>/<table>/<label>. ${MESSAGE}`,
  },
  {
    selector: "JSXOpeningElement[name.type='JSXIdentifier'][name.name='svg']",
    message: `${UI_RULE_MARK} Do not hand-write <svg>. ${MESSAGE}`,
  },
];

const BASELINE = new URL("../eslint.ui-baseline.json", import.meta.url);

/** `prefix` is the directory of the eslint config relative to the repository root, such as "web/"; pass "" for the root. */
export function uiRules(prefix, uiDir) {
  const baseline = existsSync(BASELINE) ? Object.keys(JSON.parse(readFileSync(BASELINE, "utf8"))) : [];
  const legacy = baseline.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
  return [
    { files: ["**/*.{tsx,jsx}"], rules: { "no-restricted-syntax": rule } },
    ...(uiDir ? [{ files: [`${uiDir}/**`], rules: { "no-restricted-syntax": "off" } }] : []),
    // Files in the baseline are only warned about; scripts/lint-baseline.mjs keeps their counts from growing.
    ...(legacy.length ? [{ files: legacy, rules: { "no-restricted-syntax": ["warn", ...rule.slice(1)] } }] : []),
  ];
}
