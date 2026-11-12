// The Circuito Enzo competition's entry sheet (the DOM half; the rules, the copy, the key and the submit step are in comp-math.js).
// The runner loads this module with import() only behind its gate (track-math.js gateOpen): a visitor the track is hidden from,
// or one with no key while the track is still flagged hidden, never downloads it (qa/comp-graph-unit.mjs). The <dialog id="comp">
// is made here on first use and appended to the body, so ecosystem/index.html and every generated page stay as they were.
// Every way in (the stop sheet's, the lap sheet's and the Map card's buttons, ?enter=1) asks state() first, which is sheetState.
// No DOM is touched at the top level, so node imports this for qa/comp-wiring-unit.mjs.
import { COMP, LABELS, RULES, KEPT_NOTE, COPY, checkEntry, closeText, confirmLine, confirmFor, enteredLine, correctionsLine, elide, entryShown, entryBody, nextStep, sheetState, takePreview, previewOn, previewInit } from "./comp-math.js";
import { API, KEY_STORE, KEY_RE, deviceToken } from "./race-post.js";
import { visitorFlags } from "./track-math.js";

export { nextStep, entryBody, entryShown };

/** Set to "1" in localStorage once this device has an entry. */
export const COMP_FLAG = `eco-comp:${COMP.id}`;
const FIELDS = ["name", "x", "wallet", "follows", "adult"];

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const btn = (label, cls = "br-button br-button--secondary", type = "button") => el("button", { type, className: cls }, el("span", { className: "br-button-label", textContent: label }));
const setLabel = (b, label) => { b.querySelector(".br-button-label").textContent = label; };
const readFlag = () => { try { return localStorage.getItem(COMP_FLAG) === "1"; } catch { return false; } };
const writeFlag = (on) => { try { if (on) localStorage.setItem(COMP_FLAG, "1"); else localStorage.removeItem(COMP_FLAG); } catch {} };
const device = () => { try { return deviceToken(localStorage); } catch { return null; } };

/** The organiser's key: `#preview=<16 hex>` taken out of the address bar (path, query and the rest of the fragment kept) and
 *  kept for the tab under KEY_STORE, or the one kept already, or null. */
function readKey() {
  const taken = takePreview(location.hash);
  if (taken) {
    try { sessionStorage.setItem(KEY_STORE, taken.key); } catch { /* storage blocked: this page load only */ }
    try { history.replaceState(history.state, "", location.pathname + location.search + taken.hash); } catch {}
    return taken.key;
  }
  try { const k = sessionStorage.getItem(KEY_STORE); return k && KEY_RE.test(k) ? k : null; } catch { return null; }
}

/** `show` is the runner's show(dialog); `register(dialog)` adds the new sheet to the runner's list (pause, backdrop, data-close);
 *  `track()` is Circuito Enzo's track definition; `getName()` the board name last used here, `setName(name)` keeps the entry's
 *  name as the one laps post under; `setBoardKey` is race.js's, given the key when there is one. Returns { open, state, button }. */
export function initComp({ show, register, track, getName = () => "", setName = () => {}, setBoardKey = null }) {
  const key = readKey();
  const t = () => (typeof track === "function" ? track() : track);
  if (key && setBoardKey) setBoardKey((tr) => (previewOn(tr, key, visitorFlags()) ? key : null), previewInit);
  const reqInit = (init) => (previewOn(t(), key, visitorFlags()) ? previewInit(init, key) : init);

  let d = null, ui = null, opener = null;
  // The sheet's step and what the worker last said (nextStep); the saved address is known only in the page load that saved it
  let st = { step: "form", wallet: "", confirm: null, errors: {}, general: "", address: null };
  let editing = false, busy = false;
  const buttons = new Set(); // every way in made so far, relabelled when this device's entry changes

  function state() {
    return sheetState({ track: t(), flags: visitorFlags(), now: Date.now(), entered: readFlag(), key, storage: device() !== null });
  }
  const buttonLabel = (s) => (s === "entered" || s === "corrections" ? COPY.buttonEntered : COPY.button);
  function relabel() {
    const s = state();
    for (const b of buttons) if (b.isConnected) setLabel(b, buttonLabel(s)); else buttons.delete(b);
  }

  // ── The sheet, made once ──
  function field(k, input) {
    const id = `comp-${k}`;
    input.id = id;
    input.name = k;
    const err = el("p", { className: "entry-error", id: `${id}-error`, hidden: true });
    const wrap = el("div", { className: "br-field entry-field" }, el("label", { className: "br-field-label", htmlFor: id, textContent: LABELS[k] }), input, err);
    return { wrap, input, err };
  }
  function tick(k) {
    const id = `comp-${k}`;
    const input = el("input", { type: "checkbox", id, name: k });
    const err = el("p", { className: "entry-error", id: `${id}-error`, hidden: true });
    const wrap = el("div", { className: "entry-field" }, el("label", { className: "entry-tick", htmlFor: id }, input, el("span", { textContent: LABELS[k] })), err);
    return { wrap, input, err };
  }
  const text = (props) => el("input", { className: "br-input", type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: false, ...props });

  function build() {
    d = document.createElement("dialog");
    d.className = "sheet sheet-entry";
    d.id = "comp";
    d.setAttribute("aria-labelledby", "comp-title");
    const f = {
      name: field("name", text({ maxLength: 20, autocomplete: "nickname" })),
      x: field("x", text({ maxLength: 16 })),
      wallet: field("wallet", text({ maxLength: 108 })),
      follows: tick("follows"),
      adult: tick("adult"),
    };
    const rules = el("details", { className: "entry-rules" }, el("summary", { textContent: COPY.rules }), el("ol", {}, ...RULES.map((r) => el("li", { textContent: r }))));
    const editNote = el("p", { className: "muted entry-edit-note", textContent: COPY.editNote, hidden: true });
    const form = el("form", { className: "entry-form", id: "comp-form", noValidate: true });
    const upper = el("div", { className: "entry-upper" }, editNote, f.name.wrap, f.x.wrap);
    // The rules sit above the ticks, so the one that agrees to them comes after them
    const lower = el("div", { className: "entry-lower" }, f.wallet.wrap, rules, el("div", { className: "entry-ticks" }, f.follows.wrap, f.adult.wrap));
    // The handle's confirm step: it takes the form's place in this sheet, the question first
    const question = el("p", { className: "entry-question", id: "comp-question", textContent: COPY.confirmQ, tabIndex: -1 });
    const confirmLead = el("p", { className: "entry-confirm-lead", id: "comp-confirm-lead" });
    const address = el("p", { className: "entry-address", id: "comp-address" });
    const copyBtn = btn(COPY.copy);
    const confirmFields = el("p", { className: "muted entry-confirm-for" });
    const confirm = el("div", { className: "entry-confirm", hidden: true }, question, confirmLead, el("div", { className: "entry-address-row" }, address, copyBtn), confirmFields);
    form.append(upper, lower);
    // The entered and closed views, and the no-storage lines, in place of the form
    const done = el("div", { className: "entry-done", hidden: true });
    const noStore = el("div", { className: "entry-nostore", hidden: true }, el("p", { textContent: COPY.noStorage }), el("p", { className: "muted", textContent: COPY.noStorageHelp }));
    const kept = el("p", { className: "muted entry-kept", textContent: KEPT_NOTE });
    const general = el("p", { className: "entry-general", id: "comp-general", hidden: true, tabIndex: -1 });
    general.setAttribute("role", "alert");
    const live = el("p", { className: "sr-only" });
    live.setAttribute("role", "status");
    const save = btn(COPY.save, "br-button", "submit");
    save.setAttribute("form", "comp-form");
    const yes = btn(COPY.yes, "br-button"), change = btn(COPY.change);
    for (const b of [yes, change]) b.setAttribute("aria-describedby", "comp-confirm-lead comp-address");
    const close = btn(COPY.close);
    close.setAttribute("data-close", "");
    // The action row sits below the scrolling body, never over it (a sticky row covered the last tick at 375)
    const actions = el("div", { className: "sheet-actions" }, general, save, yes, change, close);
    const title = el("h2", { id: "comp-title" });
    const lede = el("p", { className: "entry-lede" });
    const how = el("p", { className: "muted entry-how", textContent: COPY.how });
    const body = el("div", { className: "entry-body" }, el("p", { className: "br-label", textContent: COPY.eyebrow }), title, lede, how, noStore, done, confirm, form, kept, live);
    d.append(body, actions);
    document.body.append(d);
    register(d);
    ui = { f, form, upper, lower, confirm, question, confirmLead, address, copyBtn, confirmFields, yes, change, done, noStore, rules, editNote, kept, general, live, save, title, lede, how, body };

    form.addEventListener("submit", (e) => { e.preventDefault(); if (st.step !== "confirm") submit(); }); // Enter in a field while confirming does not resend
    yes.addEventListener("click", () => submit(st.confirm?.address));
    change.addEventListener("click", () => {
      st = { ...st, step: "form", confirm: null };
      render();
      f.wallet.input.focus();
      f.wallet.input.select();
    });
    copyBtn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(st.confirm?.address ?? ""); setLabel(copyBtn, COPY.copied); } catch { getSelection()?.selectAllChildren(address); }
      setTimeout(() => setLabel(copyBtn, COPY.copy), 2000);
    });
    // A field's error clears as it is corrected
    for (const k of FIELDS) f[k].input.addEventListener(f[k].input.type === "checkbox" ? "change" : "input", () => { if (st.errors[k]) { const { [k]: _, ...rest } = st.errors; st = { ...st, errors: rest }; showErrors(); } });
    // Closing it by hand (its close button, Escape, the backdrop) gives back the sheet it was opened from (a lap sheet with its
    // lap still to post); a close the world makes (a race starting, a jump elsewhere) or another sheet taking over does not
    let byHand = false;
    close.addEventListener("click", () => { byHand = true; });
    d.addEventListener("cancel", () => { byHand = true; });
    d.addEventListener("click", (e) => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) byHand = true;
    });
    d.addEventListener("close", () => {
      const back = byHand ? opener : null;
      opener = null;
      byHand = false;
      if (back && !back.open && !document.querySelector("dialog[open]")) show(back);
    });
  }

  // ── Drawing a state ──
  function showErrors() {
    const { f, general } = ui;
    for (const k of FIELDS) {
      const msg = st.errors[k] || "";
      const { input, err } = f[k];
      err.textContent = msg;
      err.hidden = !msg;
      if (msg) { input.setAttribute("aria-invalid", "true"); input.setAttribute("aria-describedby", err.id); }
      else { input.removeAttribute("aria-invalid"); input.removeAttribute("aria-describedby"); }
    }
    general.textContent = st.general;
    general.hidden = !st.general;
  }
  function setBusy(on) {
    busy = on;
    const { save, yes, change } = ui;
    for (const b of [save, yes, change]) b.disabled = on;
    setLabel(save, on ? COPY.saving : COPY.save);
    setLabel(yes, on ? COPY.saving : COPY.yes);
    save.setAttribute("aria-busy", String(on));
  }

  function render() {
    const s = state();
    const { form, upper, lower, confirm, done, noStore, rules, editNote, kept, save, yes, change, title, lede, how, f, body } = ui;
    const showForm = s === "form" || ((s === "entered" || s === "corrections") && editing);
    const confirming = showForm && st.step === "confirm" && !!st.confirm;
    title.textContent = s === "closed" ? COPY.titleClosed : (s === "entered" || s === "corrections") && !editing ? COPY.titleEntered : COPY.title;
    lede.textContent = `${RULES[0]} ${closeText(Date.now())}`;
    how.hidden = s !== "form" || confirming;
    editNote.hidden = !(showForm && editing);
    noStore.hidden = s !== "nostore";
    form.hidden = !showForm || confirming;
    confirm.hidden = !confirming;
    kept.hidden = !showForm || confirming;
    save.hidden = !showForm || confirming;
    yes.hidden = change.hidden = !confirming;
    // The rules sit above the ticks in the form; with no form they follow the sheet's own lines
    if (showForm) { if (rules.parentElement !== lower) lower.insertBefore(rules, lower.lastElementChild); }
    else if (rules.parentElement !== body) body.insertBefore(rules, ui.kept);
    if (confirming) {
      ui.confirmLead.textContent = confirmLine(st.confirm.handle);
      ui.address.textContent = st.confirm.address;
      ui.confirmFields.textContent = confirmFor(f.name.input.value.replace(/\s+/gu, " ").trim(), f.x.input.value.trim());
    }
    done.hidden = !(s === "closed" || ((s === "entered" || s === "corrections") && !editing));
    if (!done.hidden) {
      const kids = [];
      if (s === "closed") kids.push(el("p", { className: "entry-done-line", textContent: COPY.closed }));
      else {
        kids.push(el("p", { className: "entry-done-line", textContent: s === "corrections" ? correctionsLine() : COPY.entered }));
        if (st.address) { // the sentence in the body face, the short address in the mono one
          const line = enteredLine(st.address), short = elide(st.address), at = line.indexOf(short);
          kids.push(el("p", {}, line.slice(0, at), el("span", { className: "entry-mono", textContent: short }), line.slice(at + short.length)));
        }
        if (s === "entered") kids.push(el("p", { className: "muted", textContent: COPY.enteredLaps }));
        const edit = btn(COPY.edit);
        edit.addEventListener("click", () => { editing = true; st = { ...st, step: "form", confirm: null, errors: {}, general: "" }; render(); f.name.input.focus(); });
        kids.push(el("div", { className: "entry-done-actions" }, edit));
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
    const dev = device();
    if (!dev) { render(); return; } // storage went away: the no-storage lines, nothing saved
    const v = values();
    const check = checkEntry(v);
    if (!check.ok) {
      st = { ...st, step: "form", confirm: null, errors: check.errors, general: "" };
      render();
      ui.f[FIELDS.find((k) => check.errors[k])].input.focus();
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
        body: JSON.stringify(entryBody({ device: dev, values: v, confirm: confirmAddress })),
      }, previewOn(t(), key, visitorFlags()) ? key : null));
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
      relabel();
    }
    render();
    // Where focus goes next: the confirm question, the first field the worker refused, the whole-form line, or the heading
    if (st.step === "confirm" && was !== "confirm") { ui.confirm.scrollIntoView?.({ block: "start" }); ui.question.focus(); }
    else if (Object.keys(st.errors).length) ui.f[FIELDS.find((k) => st.errors[k])].input.focus();
    else if (st.general) ui.general.focus();
    else if (st.step === "entered") {
      ui.live.textContent = [COPY.saved, COPY.entered, st.address ? enteredLine(st.address) : ""].join(" ").trim();
      ui.body.scrollTop = 0;
      ui.title.tabIndex = -1;
      ui.title.focus();
    }
  }

  // ── Ways in ──
  function open(from = null) {
    const s = state();
    if (s === "hidden") return false;
    if (!d) build();
    editing = false;
    opener = from && from !== d ? from : null;
    if (st.step !== "entered") st = { ...st, step: "form", confirm: null, errors: {}, general: "" };
    ui.live.textContent = "";
    if (!ui.f.name.input.value) ui.f.name.input.value = getName() || "";
    render();
    show(d);
    ui.body.scrollTop = 0;
    // A device with no flag here may have entered before (the flag cleared with the site's data, the token kept): ask once
    if (s === "form") syncEntered();
    return true;
  }
  let synced = false;
  async function syncEntered() {
    const dev = device();
    if (synced || !dev) return;
    synced = true;
    try {
      const res = await fetch(`${API}/comp/entered?comp=${encodeURIComponent(COMP.id)}&device=${dev}`, previewInit({ cache: "no-store" }, previewOn(t(), key, visitorFlags()) ? key : null));
      const body = res.ok ? await res.json() : null;
      if (body?.entered === true && !readFlag()) {
        writeFlag(true);
        relabel();
        const typed = ui.f.x.input.value || ui.f.wallet.input.value || ui.f.follows.input.checked || ui.f.adult.input.checked;
        if (d.open && !typed && !busy) render(); // nothing typed yet: show the entered view
      }
    } catch { synced = false; }
  }

  /** A button that opens the sheet for track `id` (the competition's only), or null when the view shows none (hidden, closed). */
  function button(id = COMP.track) {
    const s = state();
    if (!entryShown(s)) return null;
    if (id !== COMP.track) return null;
    const b = btn(buttonLabel(s));
    b.addEventListener("click", () => open(b.closest("dialog")));
    buttons.add(b);
    return b;
  }

  return { open, state, button };
}
