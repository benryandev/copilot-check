// The Circuito Enzo competition's entry sheet (the DOM half; the rules, the copy and the submit step are in comp-math.js).
// The <dialog id="comp"> is made here on first use and appended to the body, so ecosystem/index.html and every generated page
// stay as they were: while the track is hidden nothing a visitor can see names the competition. Every way in (the stop sheet's,
// the lap sheet's and the Map card's buttons, ?enter=1) asks state() first, which is compState: 'hidden' makes no button and
// opens nothing. No DOM is touched at the top level, so node imports this for qa/comp-wiring-unit.mjs.
import { COMP, LABELS, RULES, KEPT_NOTE, COPY, checkEntry, compState, closeText, elide, confirmLine, enteredLine, correctionsLine, entryShown, entryBody, nextStep } from "./comp-math.js";
import { API, deviceToken, previewInit } from "./race-post.js";
import { previewKey } from "./preview.js";
import { visitorFlags } from "./track-math.js";

export { nextStep, entryBody, entryShown };

/** Set to "1" in localStorage once this device has an entry. */
export const COMP_FLAG = `eco-comp:${COMP.id}`;
const FIELDS = ["name", "x", "wallet", "follows", "adult"];

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (label, cls = "br-button br-button--secondary", type = "button") => el("button", { type, className: cls }, el("span", { className: "br-button-label", textContent: label }));
const readFlag = () => { try { return localStorage.getItem(COMP_FLAG) === "1"; } catch { return false; } };
const writeFlag = (on) => { try { if (on) localStorage.setItem(COMP_FLAG, "1"); else localStorage.removeItem(COMP_FLAG); } catch {} };

/** `show` is the runner's show(dialog); `register(dialog)` adds the new sheet to the runner's list (pause, backdrop, data-close);
 *  `track()` is Circuito Enzo's track definition; `getName()` the board name last used here, `setName(name)` keeps the entry's
 *  name as the one laps post under. Returns { open, state, button }. */
export function initComp({ show, register, track, getName = () => "", setName = () => {} }) {
  let d = null, ui = null;
  // The sheet's step and what the worker last said (nextStep); the saved address is known only in the page load that saved it
  let st = { step: "form", wallet: "", confirm: null, errors: {}, general: "", address: null };
  let editing = false, busy = false;

  const t = () => (typeof track === "function" ? track() : track);
  const pk = () => previewKey(t());
  function state() {
    return compState(t(), visitorFlags(), Date.now(), readFlag(), pk() !== null);
  }

  // ── The sheet, made once ──
  function field(key, input, hint) {
    const id = `comp-${key}`;
    input.id = id;
    input.name = key;
    const err = el("p", { className: "comp-error", id: `${id}-error`, hidden: true });
    const wrap = el("div", { className: "br-field comp-field" }, el("label", { className: "br-field-label", htmlFor: id, textContent: LABELS[key] }));
    if (hint) { const h = el("p", { className: "br-field-hint", id: `${id}-hint`, textContent: hint }); wrap.append(h); input.setAttribute("aria-describedby", h.id); }
    wrap.append(input, err);
    return { wrap, input, err };
  }
  function tick(key) {
    const id = `comp-${key}`;
    const input = el("input", { type: "checkbox", id, name: key });
    const err = el("p", { className: "comp-error", id: `${id}-error`, hidden: true });
    const wrap = el("div", { className: "comp-field" }, el("label", { className: "comp-tick", htmlFor: id }, input, el("span", { textContent: LABELS[key] })), err);
    return { wrap, input, err };
  }
  const text = (props) => el("input", { className: "br-input", type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: false, ...props });

  function build() {
    d = document.createElement("dialog");
    d.className = "sheet sheet-comp";
    d.id = "comp";
    d.setAttribute("aria-labelledby", "comp-title");
    const f = {
      name: field("name", text({ maxLength: 20, autocomplete: "nickname" })),
      x: field("x", text({ maxLength: 16, inputMode: "text" })),
      wallet: field("wallet", text({ maxLength: 108 })),
      follows: tick("follows"),
      adult: tick("adult"),
    };
    const form = el("form", { className: "comp-form", id: "comp-form", noValidate: true });
    const upper = el("div", { className: "comp-upper" }, f.name.wrap, f.x.wrap);
    const lower = el("div", { className: "comp-lower" }, f.wallet.wrap, f.follows.wrap, f.adult.wrap);
    // The handle's confirm step: it takes the lower half's place, in this sheet
    const confirm = el("div", { className: "comp-confirm", hidden: true });
    const confirmLead = el("p", { className: "comp-confirm-lead" });
    const confirmShort = el("p", { className: "comp-address" });
    const fullId = "comp-full";
    const full = el("input", { className: "br-input comp-full", id: fullId, type: "text", readOnly: true });
    const copyBtn = btn(COPY.copy);
    const yes = btn(COPY.yes, "br-button"), change = btn(COPY.change);
    confirm.append(
      confirmLead, confirmShort,
      el("div", { className: "br-field comp-field" }, el("label", { className: "br-field-label", htmlFor: fullId, textContent: COPY.fullAddress }), el("div", { className: "race-row" }, full, copyBtn)),
      el("p", { className: "comp-question", textContent: COPY.confirmQ }),
      el("div", { className: "comp-confirm-actions" }, yes, change),
    );
    form.append(upper, lower, confirm);
    // The entered and closed views, and the no-storage line, in place of the form
    const done = el("div", { className: "comp-done", hidden: true });
    const noStore = el("p", { className: "comp-nostore", textContent: COPY.noStorage, hidden: true });
    const rules = el("details", { className: "comp-rules" }, el("summary", { textContent: COPY.rules }), el("ol", {}, ...RULES.map((r) => el("li", { textContent: r }))));
    const kept = el("p", { className: "muted comp-kept", textContent: KEPT_NOTE });
    const general = el("p", { className: "comp-general", id: "comp-general", hidden: true });
    general.setAttribute("role", "alert");
    const save = btn(COPY.save, "br-button", "submit");
    save.setAttribute("form", "comp-form");
    const close = btn(COPY.close);
    close.setAttribute("data-close", "");
    const actions = el("div", { className: "sheet-actions" }, general, save, close); // a refusal for the whole form sits beside Save, in view
    const title = el("h2", { id: "comp-title" });
    const lede = el("p", { className: "comp-lede" });
    const how = el("p", { className: "muted comp-how", textContent: COPY.how });
    d.append(el("p", { className: "br-label", textContent: COPY.eyebrow }), title, lede, how, noStore, done, form, rules, kept, actions);
    document.body.append(d);
    register(d);
    ui = { f, form, upper, lower, confirm, confirmLead, confirmShort, full, copyBtn, yes, change, done, noStore, rules, kept, general, save, title, lede, how };

    form.addEventListener("submit", (e) => { e.preventDefault(); if (st.step !== "confirm") submit(); }); // Enter in a field while confirming does not resend
    yes.addEventListener("click", () => submit(st.confirm?.address));
    change.addEventListener("click", () => {
      st = { ...st, step: "form", confirm: null };
      render();
      f.wallet.input.focus();
      f.wallet.input.select();
    });
    copyBtn.addEventListener("click", async () => {
      const label = copyBtn.querySelector(".br-button-label");
      try { await navigator.clipboard.writeText(full.value); label.textContent = COPY.copied; } catch { full.focus(); full.select(); }
      setTimeout(() => { label.textContent = COPY.copy; }, 2000);
    });
    // A field's error clears as it is corrected
    for (const k of FIELDS) f[k].input.addEventListener(f[k].input.type === "checkbox" ? "change" : "input", () => { if (st.errors[k]) { const { [k]: _, ...rest } = st.errors; st = { ...st, errors: rest }; showErrors(); } });
  }

  // ── Drawing a state ──
  function showErrors() {
    const { f, general } = ui;
    for (const k of FIELDS) {
      const msg = st.errors[k] || "";
      const { input, err } = f[k];
      err.textContent = msg;
      err.hidden = !msg;
      const hint = input.getAttribute("aria-describedby")?.split(" ").filter((id) => !id.endsWith("-error")) ?? [];
      if (msg) { input.setAttribute("aria-invalid", "true"); input.setAttribute("aria-describedby", [...hint, err.id].join(" ")); }
      else { input.removeAttribute("aria-invalid"); if (hint.length) input.setAttribute("aria-describedby", hint.join(" ")); else input.removeAttribute("aria-describedby"); }
    }
    general.textContent = st.general;
    general.hidden = !st.general;
  }
  function setBusy(on) {
    busy = on;
    const { save, yes, change } = ui;
    for (const b of [save, yes, change]) b.disabled = on;
    save.querySelector(".br-button-label").textContent = on ? COPY.saving : COPY.save;
    yes.querySelector(".br-button-label").textContent = on ? COPY.saving : COPY.yes;
    save.setAttribute("aria-busy", String(on));
  }

  function render() {
    const s = state();
    const device = (() => { try { return deviceToken(localStorage); } catch { return null; } })();
    const { form, lower, confirm, done, noStore, rules, kept, save, title, lede, how, f } = ui;
    const showForm = !!device && (s === "open" || ((s === "entered" || s === "corrections") && editing));
    title.textContent = s === "closed" ? COPY.titleClosed : (s === "entered" || s === "corrections") && !editing ? COPY.titleEntered : COPY.title;
    lede.textContent = `${RULES[0]} ${closeText(Date.now())}`;
    how.hidden = !showForm;
    noStore.hidden = !!device || s === "closed";
    form.hidden = !showForm;
    const confirming = showForm && st.step === "confirm" && !!st.confirm;
    lower.hidden = confirming;
    confirm.hidden = !confirming;
    for (const k of ["name", "x"]) f[k].input.readOnly = confirming;
    kept.hidden = !showForm || confirming;
    save.hidden = !showForm || confirming;
    rules.hidden = false;
    if (confirming) {
      ui.confirmLead.textContent = confirmLine(st.confirm.handle);
      ui.confirmShort.textContent = elide(st.confirm.address);
      ui.full.value = st.confirm.address;
    }
    // The entered view (and after the close, the corrections view; once closed, the closed line)
    done.hidden = showForm || !device && s !== "closed";
    if (!done.hidden) {
      const kids = [];
      if (s === "closed") kids.push(el("p", { className: "comp-done-line", textContent: COPY.closed }));
      else {
        kids.push(el("p", { className: "comp-done-line", textContent: s === "corrections" ? correctionsLine() : COPY.entered }));
        if (st.address) { // the sentence in the body face, the short address in the mono one
          const line = enteredLine(st.address), short = elide(st.address), at = line.indexOf(short);
          kids.push(el("p", { className: "comp-address-line" }, line.slice(0, at), el("span", { className: "comp-mono", textContent: short }), line.slice(at + short.length)));
        }
        const edit = btn(COPY.edit);
        edit.addEventListener("click", () => { editing = true; st = { ...st, step: "form", confirm: null, errors: {}, general: "" }; render(); f.name.input.focus(); });
        kids.push(el("div", { className: "comp-done-actions" }, edit));
      }
      done.replaceChildren(...kids);
    }
    showErrors();
  }

  // ── Saving ──
  function values() {
    const { f } = ui;
    return { name: f.name.input.value, x: f.x.input.value, wallet: f.wallet.input.value, follows: f.follows.input.checked, adult: f.adult.input.checked };
  }
  async function submit(confirmAddress) {
    if (busy) return;
    let device = null;
    try { device = deviceToken(localStorage); } catch {}
    if (!device) { render(); return; } // storage went away: the no-storage line, nothing saved
    const v = values();
    const check = checkEntry(v);
    if (!check.ok) {
      st = { ...st, step: "form", confirm: null, errors: check.errors, general: "" };
      render();
      const first = FIELDS.find((k) => check.errors[k]);
      ui.f[first].input.focus();
      return;
    }
    st = { ...st, wallet: v.wallet, errors: {}, general: "" };
    showErrors();
    setBusy(true);
    let reply;
    try {
      const res = await fetch(`${API}/comp/enter`, previewInit({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entryBody({ device, values: v, confirm: confirmAddress })),
      }, pk()));
      reply = { status: res.status, body: await res.json().catch(() => null) };
    } catch {
      reply = { network: true };
    }
    setBusy(false);
    const was = st.step;
    st = nextStep(st, reply);
    if (st.step === "entered") {
      writeFlag(true);
      editing = false;
      setName(v.name.replace(/\s+/gu, " ").trim());
    }
    render();
    // Where the eye should go next: the confirm question, the first field the worker refused, or the sheet's heading
    if (st.step === "confirm" && was !== "confirm") ui.yes.focus();
    else if (Object.keys(st.errors).length) ui.f[FIELDS.find((k) => st.errors[k])].input.focus();
    else if (st.step === "entered") { ui.title.tabIndex = -1; ui.title.focus(); }
  }

  // ── Ways in ──
  function open() {
    const s = state();
    if (s === "hidden") return false;
    if (!d) build();
    editing = false;
    if (st.step !== "entered") st = { ...st, step: "form", confirm: null, errors: {}, general: "" };
    const { f } = ui;
    if (!f.name.input.value) f.name.input.value = getName() || "";
    render();
    show(d);
    // A device with no flag here may have entered before (the flag cleared with the site's data, the token kept): ask once
    if (s === "open") syncEntered();
    return true;
  }
  let synced = false;
  async function syncEntered() {
    if (synced) return;
    let device = null;
    try { device = deviceToken(localStorage); } catch {}
    if (!device) return;
    synced = true;
    try {
      const res = await fetch(`${API}/comp/entered?comp=${encodeURIComponent(COMP.id)}&device=${device}`, previewInit({ cache: "no-store" }, pk()));
      const body = res.ok ? await res.json() : null;
      if (body?.entered === true && !readFlag()) {
        writeFlag(true);
        const typed = ui.f.x.input.value || ui.f.wallet.input.value || ui.f.follows.input.checked || ui.f.adult.input.checked;
        if (d.open && !typed && !busy) render(); // nothing typed yet: show the entered view
      }
    } catch { synced = false; }
  }

  /** A secondary button that opens the sheet, or null when the state shows none (hidden, or closed). */
  function button(label) {
    const s = state();
    if (!entryShown(s)) return null;
    const b = btn(label || (s === "open" ? COPY.button : COPY.buttonEntered));
    b.addEventListener("click", () => open());
    return b;
  }

  return { open, state, button };
}
