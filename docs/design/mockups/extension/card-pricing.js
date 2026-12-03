const prices = new Map([["main", 150], ["a", 15], ["b", 25], ["c", 0], ["d", 90], ["e", 20]]);
const limits = { a: 20, b: 10, c: 5, d: 3, m2: 30, e: 5 };
for (const card of D.cards) if (limits[card.id]) card.limit = limits[card.id];
const nextCyclePaid = new Set(["b"]);
const originalPricingRender = render;
let activeEditor = null;
let renderingPricing = 0;
const editorSelector = (editor) => `.inline-input[data-field="${editor.field}"][data-card="${editor.cardId}"]`;
function focusEditor(select = false) {
  if (!activeEditor) return;
  const input = document.querySelector(editorSelector(activeEditor));
  input?.focus(); if (select) input?.select();
}
function editable(card, field) {
  if (activeEditor?.cardId === card.id && activeEditor.field === field) return editorView(card, activeEditor);
  const button = document.createElement("button"); button.type = "button"; button.className = "inline-edit";
  button.dataset.edit = field; button.dataset.card = card.id;
  button.textContent = field === "limit" ? `${card.limit} GB` : prices.has(card.id) ? t("pricing.perMonth", { amount: prices.get(card.id) }) : t("pricing.unset");
  button.setAttribute("aria-label", t("pricing.editLabel", { value: button.textContent, field: t(field === "limit" ? "pricing.allowance" : "pricing.monthlyFee"), name: card.name }));
  button.title = t(field === "limit" ? "pricing.allowanceTip" : "pricing.feeTip");
  button.addEventListener("click", () => {
    activeEditor = { cardId: card.id, field, value: field === "limit" ? String(card.limit) : prices.has(card.id) ? String(prices.get(card.id)) : "", error: null, badInput: false };
    window.render(); focusEditor(true);
  }); return button;
}
function finishEdit(card, editor, save, focus = false) {
  if (activeEditor !== editor) return;
  const value = Number(editor.value);
  const invalid = editor.badInput || (editor.field === "limit" ? !Number.isFinite(value) || value <= 0 : editor.value !== "" && (!Number.isFinite(value) || value < 0 || Math.round(value * 100) / 100 !== value));
  if (save && invalid) {
    editor.error = editor.field === "limit" ? "pricing.allowanceError" : "pricing.feeError";
    window.render(); focusEditor(); return;
  }
  if (save) {
    if (editor.field === "limit") card.limit = value;
    else if (editor.value === "") prices.delete(card.id);
    else prices.set(card.id, value);
  }
  activeEditor = null; window.render();
  if (focus) document.querySelector(`[data-edit="${editor.field}"][data-card="${card.id}"]`)?.focus();
  if (save) {
    const message = editor.field === "limit" ? "pricing.allowanceSaved" : "pricing.feeSaved";
    toastMsg(t(message));
    [...document.querySelectorAll(".toast")].at(-1).dataset.pricingMessage = message;
  }
}
function editorView(card, editor) {
  const field = editor.field;
  const wrapper = document.createElement("span"); wrapper.className = "inline-control";
  const input = document.createElement("input"); input.className = "inline-input"; input.type = "number";
  input.dataset.field = field; input.dataset.card = card.id; input.value = editor.value;
  input.setAttribute("aria-label", t(field === "limit" ? "pricing.allowanceInput" : "pricing.feeInput"));
  input.min = "0"; input.step = field === "limit" ? "any" : "0.01";
  if (field === "price") input.placeholder = t("pricing.feePlaceholder");
  input.addEventListener("input", () => { editor.value = input.value; editor.badInput = input.validity.badInput; });
  input.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); finishEdit(card, editor, event.key === "Enter", true); } });
  input.addEventListener("blur", () => { if (!renderingPricing) finishEdit(card, editor, true); });
  wrapper.append(input);
  if (editor.error) {
    input.setAttribute("aria-invalid", "true");
    const error = document.createElement("span"); error.className = "inline-error"; error.setAttribute("role", "alert"); error.textContent = t(editor.error); wrapper.append(error);
  }
  return wrapper;
}
window.render = function () {
  const restoreEditorFocus = Boolean(activeEditor && document.activeElement?.matches(".inline-input"));
  renderingPricing++;
  try {
  originalPricingRender();
  for (const progress of document.querySelectorAll(".pbar")) {
    const details = document.createElement("span"); details.className = "account-meter-details";
    details.innerHTML = progress.dataset.tipHtml;
    const meter = progress.querySelector(".bar");
    const amount = details.querySelector("b");
    const percent = amount.textContent.match(/(\d+)%/)?.[1] ?? "0";
    amount.textContent = amount.textContent.split(/[（(]/)[0].trim();
    const meterRow = document.createElement("span"); meterRow.className = "account-meter-row";
    const percentage = document.createElement("span"); percentage.className = "muted"; percentage.textContent = `${percent}%`;
    meterRow.append(meter, percentage); amount.after(meterRow);
    progress.append(details); progress.classList.add("account-meter");
    progress.removeAttribute("data-tip-id"); progress.removeAttribute("data-tip-click"); progress.removeAttribute("data-tip-html");
  }

  for (const [index, row] of [...document.querySelectorAll(".ctgroup tbody tr")].entries()) {
    const contact = D.contacts[index];
    row.querySelectorAll('[data-act="edit-contact-full"], [data-act="edit-contact"], [data-act="edit-tg"]').forEach(button => button.remove());
    row.classList.add("contact-edit-row"); row.tabIndex = 0;
    row.setAttribute("aria-label", t("pricing.contact.editRow", { name: contact.name })); row.title = t("pricing.contact.editRow", { name: contact.name });
    row.addEventListener("dblclick", event => { if (!event.target.closest("button, a, input, select")) editContactFullDialog(contact); });
    row.addEventListener("keydown", event => { if (event.target === row && event.key === "Enter") { event.preventDefault(); editContactFullDialog(contact); } });
  }
  for (const table of document.querySelectorAll(".table.cards")) {
    if (table.classList.contains("pricing-table")) continue;
    table.classList.add("pricing-table");
    const header = document.createElement("th"); header.className = "c-price"; header.scope = "col";
    const accessibleHeader = document.createElement("span"); accessibleHeader.className = "thi"; accessibleHeader.textContent = t("pricing.feeColumn"); header.append(accessibleHeader);
    table.querySelector("thead tr")?.insertBefore(header, table.querySelector("thead th:nth-child(3)"));
    table.querySelector("thead .c-ct")?.remove();
    const paymentHeader = document.createElement("th"); paymentHeader.className = "c-payment";
    paymentHeader.innerHTML = `<span class="sr">${t("pricing.payment.column")}</span>`;
    table.querySelector("thead tr").insertBefore(paymentHeader, table.querySelector("thead .c-cn"));
    const removeHeader = table.querySelector("thead .c-cn");
    if (removeHeader) { removeHeader.className = "c-remove"; removeHeader.innerHTML = `<span class="sr">${t("card.remove")}</span>`; }
    for (const row of table.querySelectorAll("tbody tr[data-card]")) {
      const card = D.cards.find((item) => item.id === row.dataset.card); if (!card) continue;
      const contactCell = row.querySelector("td.hide-sm");
      const select = contactCell?.querySelector("select");
      if (select) {
        const associated = Boolean(contactOf(card));
        const candidate = Boolean(tgOf(card));
        const state = associated ? "linked" : candidate ? "candidate" : "unset";
        const label = t(`pricing.contact.${state}`, { name: contactOf(card)?.name ?? tgOf(card) ?? card.name });
        const control = document.createElement("span"); control.className = `contact-control contact-${state}`; control.title = label;
        control.innerHTML = ic(associated ? "usercheck" : "userplus");
        select.className = "contact-picker"; select.setAttribute("aria-label", label); select.title = label;
        control.append(select); row.querySelector("td.nm .rec")?.remove(); row.querySelector("td.nm").append(control);
      }
      contactCell?.remove();
      const identity = document.createElement("span"); identity.className = "card-identity";
      const nameCell = row.querySelector("td.nm");
      while (nameCell.firstChild) identity.append(nameCell.firstChild);
      nameCell.append(identity);

      const usage = row.children[1]; usage.classList.add("usage-cell");
      const compact = document.createElement("div"); compact.className = "usage-compact";
      if (activeEditor?.cardId === card.id && activeEditor.field === "limit") compact.classList.add("usage-editing");
      while (usage.firstChild) compact.append(usage.firstChild); usage.append(compact);
      const value = compact.querySelector(".row > span"); value.textContent = `${card.used.toFixed(2)} / `; value.append(editable(card, "limit"));
      const price = document.createElement("td"); price.className = "price-cell";
      price.append(editable(card, "price")); row.insertBefore(price, row.children[2]);
      const actionsCell = row.querySelector("td.cn");
      const actions = actionsCell?.querySelector(".cg");
      if (actions) { actions.classList.add("usage-actions"); compact.querySelector(".row").insertBefore(actions, compact.querySelector(".row > span:last-child")); }
      const percentage = compact.querySelector(".row > span:last-child");
      const meter = document.createElement("div"); meter.className = "usage-meter";
      const bar = compact.querySelector(":scope > .bar");
      if (bar) { meter.append(bar, percentage); compact.append(meter); }
      actionsCell?.remove();
      const paymentCell = document.createElement("td"); paymentCell.className = "payment-cell";
      const payment = document.createElement("button"); payment.type = "button"; payment.className = `btn icon ghost payment-toggle ${nextCyclePaid.has(card.id) ? "tone-ok" : "tone-off"}`;
      const paymentLabel = t(nextCyclePaid.has(card.id) ? "pricing.payment.paid" : "pricing.payment.unpaid");
      payment.setAttribute("aria-label", `${paymentLabel}: ${card.name}`); payment.title = paymentLabel; payment.setAttribute("aria-pressed", String(nextCyclePaid.has(card.id)));
      payment.innerHTML = ic(nextCyclePaid.has(card.id) ? "check" : "clipboard");
      payment.addEventListener("click", () => { if (nextCyclePaid.has(card.id)) nextCyclePaid.delete(card.id); else nextCyclePaid.add(card.id); window.render(); document.querySelector(`tr[data-card="${card.id}"] .payment-toggle`)?.focus(); });
      paymentCell.append(payment); row.append(paymentCell);
      if (card.role === "data") {
        const remove = document.createElement("td"); remove.className = "remove-cell";
        remove.innerHTML = ibtn("trash", `${t("card.remove")} ${esc(card.name)}`, "remove-card", `data-k="${card.id}"`, "ghost");
        row.append(remove);
      } else { const slot = document.createElement("td"); slot.className = "remove-cell"; row.append(slot); }

    }
  }
  } finally { renderingPricing--; }
  for (const notice of document.querySelectorAll("[data-pricing-message]")) notice.textContent = t(notice.dataset.pricingMessage);
  if (restoreEditorFocus) focusEditor();
};
S.set({ accts: "2", host: "web", setup: "done", hosting: "off" });
window.render();
