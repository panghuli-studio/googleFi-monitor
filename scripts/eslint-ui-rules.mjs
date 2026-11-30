import { existsSync, readFileSync } from "node:fs";

const NATIVE = ["button", "input", "select", "textarea", "table", "label"];
const MESSAGE = "界面控件用 shadcn 组件（Button/Input/Select/Textarea/Table/Label），见 docs/design/COMPONENTS.md；图表用 components/ui/chart，不手写 <svg>。";

export const UI_RULE_MARK = "[ui-guard]";

const rule = [
  "error",
  {
    selector: `JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^(${NATIVE.join("|")})$/]`,
    message: `${UI_RULE_MARK} 禁止手写原生 <button>/<input>/<select>/<textarea>/<table>/<label>。${MESSAGE}`,
  },
  {
    selector: "JSXOpeningElement[name.type='JSXIdentifier'][name.name='svg']",
    message: `${UI_RULE_MARK} 禁止手写 <svg>。${MESSAGE}`,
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
