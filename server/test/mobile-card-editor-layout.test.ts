import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const dialog = read("../../web/src/components/ui/dialog.tsx");
const editor = read("../../web/src/components/card-edit-dialog.tsx");
const shell = read("../../web/src/app/shell.css");
const layout = read("../../web/src/app/layout.tsx");
const globals = read("../../web/src/app/globals.css");

// This bounded source contract models settled translations, not computed styles,
// animation, keyboard behavior or rendered geometry. Unknown relevant syntax fails closed.
const openings = [...editor.matchAll(/<DialogContent\b([^>]*)>/g)];
assert.equal(openings.length, 1, "one card editor popup");
const attributes = openings[0][1].trim();
const literal = attributes.match(/^className="([\w\s-]+)"$/);
assert.ok(!attributes || literal, "editor props must be absent or a literal className");
const editorClasses = literal ? literal[1].trim().split(/\s+/) : [];
const popup = dialog.match(/<DialogPrimitive\.Popup\b([\s\S]*?)\n\s*>/);
assert.ok(popup, "shared popup opening element exists");
assert.match(dialog, /function DialogContent\(\{\s*className,/);
assert.match(popup[1], /data-slot="dialog-content"/);
const merged = popup[1].match(/className=\{cn\(\s*"([^"]+)",\s*className\s*\)\}/);
assert.ok(merged, "slot and merged caller className belong to the same popup element");
assert.match(popup[1], /\{\.\.\.props\}/);
const sharedClasses = merged[1].split(/\s+/);
const shared = {
  position: "fixed", top: "50%", left: "50%", width: "100%",
  translate: "-50% -50%", transform: "none", bottom: "auto",
};

const genericSelector = '[data-native-client] [data-slot="dialog-content"]';
const generic = {
  top: "auto", bottom: "0", transform: "translateX(-50%)",
  "max-width": "min(calc(100% - 24px),416px)",
  "max-height": "calc(100dvh - env(safe-area-inset-top) - 24px)",
  "overflow-y": "auto", "border-radius": "24px 24px 0 0",
  "padding-bottom": "calc(16px + env(safe-area-inset-bottom))",
};
type Rule = { selector: string; declarations: Record<string, string> };

function declarations(body: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of body.split(";").filter((value) => value.trim())) {
    const match = part.trim().match(/^([a-z-]+):\s*([^{};!]+)$/);
    assert.ok(match, `unsupported relevant declaration: ${part}`);
    result[match[1]] = match[2].trim();
  }
  return result;
}

function rules(css: string, nested = false): Rule[] {
  const result: Rule[] = [];
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let offset = 0;
  while (offset < source.length) {
    const open = source.indexOf("{", offset);
    if (open < 0) {
      assert.equal(source.slice(offset).trim(), "", "no unparsed CSS suffix");
      break;
    }
    const selector = source.slice(offset, open).trim();
    let end = open + 1;
    let depth = 1;
    while (end < source.length && depth) {
      if (source[end] === "{") depth++;
      if (source[end] === "}") depth--;
      end++;
    }
    assert.equal(depth, 0, "balanced CSS blocks");
    const body = source.slice(open + 1, end - 1);
    if (selector.startsWith("@")) {
      result.push(...rules(body, true));
    } else if (selector.includes('dialog-content') || editorClasses.some((name) => selector.includes(`.${name}`))) {
      assert.equal(nested, false, `conditional/layered dialog rules need a model update: ${selector}`);
      assert.ok(!body.includes("{"), "nested dialog syntax needs a model update");
      for (const item of selector.split(",")) {
        result.push({ selector: item.trim(), declarations: declarations(body) });
      }
    }
    offset = end;
  }
  return result;
}

function target(selector: string): { native: boolean; classes: string[]; specificity: number } | null {
  // These rules style descendants, not the panel; accepting arbitrary suffixes would hide errors.
  if (/^\[data-native-client\] \[data-slot="dialog-content"\] (?:input|\[data-slot="select-trigger"\])$/.test(selector)) return null;
  const match = selector.match(/^(\[data-native-client\]\s+)?\[data-slot="dialog-content"\]((?:\.[a-zA-Z_][\w-]*)*)$/);
  assert.ok(match, `unsupported dialog-element selector: ${selector}`);
  const classes = match[2] ? match[2].slice(1).split(".") : [];
  return { native: !!match[1], classes, specificity: 1 + Number(!!match[1]) + classes.length };
}

const dialogRules = rules(shell);
function compose(native: boolean, classes: string[], source = dialogRules): Record<string, string> {
  const result: Record<string, string> = { ...shared };
  const weights = new Map<string, number>();
  // Unlayered normal shell declarations outrank the shared layered Tailwind utilities.
  for (const rule of source) {
    const selector = target(rule.selector);
    if (!selector || (selector.native && !native) || !selector.classes.every((name) => classes.includes(name))) continue;
    for (const [property, value] of Object.entries(rule.declarations)) {
      if (selector.specificity >= (weights.get(property) ?? -1)) {
        result[property] = value;
        weights.set(property, selector.specificity);
      }
    }
  }
  return result;
}

function translation(style: Record<string, string>): [number, number] {
  const percent = (value: string) => {
    assert.match(value, /^(?:-?\d+(?:\.\d+)?%|0)$/);
    return parseFloat(value) / 100;
  };
  const individual = style.translate === "none" ? ["0", "0"] : style.translate.split(/\s+/);
  assert.equal(individual.length, 2, "explicit two-axis translate or none");
  const [x, y] = individual.map(percent);
  if (style.transform === "none") return [x, y];
  const transform = style.transform.match(/^translateX\((-?\d+(?:\.\d+)?%)\)$/);
  assert.ok(transform, `unsupported transform: ${style.transform}`);
  return [x + percent(transform[1]), y];
}

test("preserves shared centering, native sheet constraints and non-editor isolation", () => {
  for (const token of ["fixed", "top-1/2", "left-1/2", "w-full", "-translate-x-1/2", "-translate-y-1/2"]) {
    assert.ok(sharedClasses.includes(token), `shared utility retained: ${token}`);
  }
  const positioning = sharedClasses.filter((token) => /^(?:!?-?translate-|!?transform|!?inset-|!?top-|!?bottom-|!?left-|!?right-|!?fixed$|!?absolute$|!?relative$|!?sticky$|!?static$)/.test(token));
  assert.deepEqual(positioning.sort(), ["fixed", "top-1/2", "left-1/2", "-translate-x-1/2", "-translate-y-1/2"].sort());
  assert.ok(editorClasses.every((token) => !/^(?:-?translate-|transform|inset-|top-|bottom-|left-|right-|w-|max-w-)/.test(token)), "caller does not override modeled utilities");
  assert.match(layout, /import "\.\/globals\.css"\s*import "\.\/shell\.css"/);
  assert.match(globals, /^@import "tailwindcss";/);
  const nativeRules = dialogRules.filter((rule) => rule.selector === genericSelector);
  assert.equal(nativeRules.length, 1);
  assert.deepEqual(nativeRules[0].declarations, generic, "generic native rule remains unchanged");
  assert.deepEqual(compose(false, editorClasses), shared, "desktop editor receives no native override");
  assert.deepEqual(compose(false, []), shared, "desktop shared dialog remains centered");
  assert.deepEqual(compose(true, []), { ...shared, ...generic }, "native non-editor receives no editor override");
  const { translate: _translate, ...nativeEditor } = compose(true, editorClasses);
  assert.equal(typeof _translate, "string");
  const { translate: _sharedTranslate, ...nativeBaseline } = { ...shared, ...generic };
  assert.equal(typeof _sharedTranslate, "string");
  assert.deepEqual(nativeEditor, nativeBaseline, "editor keeps all native declarations except individual translate");
  assert.match(shell, /\[data-native-client\] \[data-slot="dialog-footer"\] \{ flex-direction: row; justify-content: flex-end; margin-bottom: calc\(-16px - env\(safe-area-inset-bottom\)\); padding-bottom: calc\(16px \+ env\(safe-area-inset-bottom\)\); \}/);
  const descendants = dialogRules.filter((rule) => target(rule.selector) === null);
  assert.equal(descendants.length, 2);
  for (const rule of descendants) assert.deepEqual(rule.declarations, { "font-size": "16px", "min-height": "48px" });
});

test("source model respects native ancestry, class matching, specificity and source order", () => {
  const scoped = `${genericSelector}.example`;
  const source = [
    { selector: scoped, declarations: { translate: "none" } },
    { selector: genericSelector, declarations: { translate: "-25% -25%" } },
    { selector: scoped, declarations: { bottom: "1px" } },
    { selector: scoped, declarations: { bottom: "0" } },
    { selector: `${genericSelector} input`, declarations: { translate: "10% 10%" } },
  ];
  assert.equal(compose(true, ["example"], source).translate, "none");
  assert.equal(compose(true, ["example"], source).bottom, "0");
  assert.equal(compose(true, [], source).translate, "-25% -25%");
  assert.deepEqual(compose(false, ["example"], source), shared);
  assert.throws(() => target(`${genericSelector}:is(.example)`), /unsupported dialog-element selector/);
  assert.throws(() => rules(`@media (max-width: 500px) { ${genericSelector} { translate: none; } }`), /conditional\/layered/);
  assert.throws(() => declarations("translate: none !important;"), /unsupported relevant declaration/);
});

for (const viewportHeight of [874, 500]) {
  test(`native card editor stays centered and bottom-anchored at 402x${viewportHeight} (source model)`, () => {
    const style = compose(true, editorClasses);
    const [x, y] = translation(style);
    assert.equal(x, -0.5, "individual translate composes with transform; total horizontal translation must be -50%, not -100%");
    assert.equal(y, 0, "bottom anchoring must not retain vertical centering translation");
    assert.equal(style.position, "fixed");
    assert.equal(style.left, "50%");
    assert.equal(style.top, "auto");
    assert.equal(style.bottom, "0");
    assert.equal(style.width, "100%");
    assert.equal(style["max-width"], generic["max-width"]);
    const viewportWidth = 402;
    const panelWidth = Math.min(viewportWidth - 24, 416);
    const left = viewportWidth / 2 + x * panelWidth;
    const right = viewportWidth - left - panelWidth;
    assert.equal(panelWidth, 378);
    assert.equal(left, 12, "modeled left gutter");
    assert.equal(right, 12, "modeled right gutter");
    // Panel height cancels out: bottom:0 plus zero vertical translation retains this edge.
    const modeledBottom = viewportHeight - Number(style.bottom);
    assert.equal(modeledBottom, viewportHeight);
  });
}
