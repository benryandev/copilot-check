// The Circuito Enzo competition's entry sheet (the DOM half; the rules, the copy, the key and the submit step are in comp-math.js).
// The runner loads this module with import() only behind its gate (track-math.js gateOpen): a visitor the track is hidden from,
// or one with no key while the track is still flagged hidden, never downloads it (qa/comp-graph-unit.mjs). The <dialog id="comp">
// is made here on first use and appended to the body, so ecosystem/index.html and every generated page stay as they were.
// Every way in (the stop sheet's, the lap sheet's and the Map card's buttons, ?enter=1) asks state() first, which is sheetState.
// No DOM is touched at the top level, so node imports this for qa/comp-wiring-unit.mjs.
import { COMP, LABELS, RULES, KEPT_NOTE, COPY, checkEntry, closeText, confirmLine, confirmFor, doneLines, lapNote, enteredLine, elide, entryShown, entryBody, nextStep, sheetState, previewOn, previewInit, afterNotEntered, NUDGE, nudgeOk } from "./comp-math.js";
import { API, deviceToken } from "./race-post.js";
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
// When this device last saved an entry, and when the worker first said it holds none (the stale-read rule, comp-math.js afterNotEntered)
const SAVED_AT = `${COMP_FLAG}:saved`, NO_AT = `${COMP_FLAG}:no`;
const readTime = (k) => { try { const v = Number(localStorage.getItem(k)); return Number.isFinite(v) && v > 0 ? v : null; } catch { return null; } };
const writeTime = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch {} };
const device = () => { try { return deviceToken(localStorage); } catch { return null; } };

/** `show` is the runner's show(dialog); `register(dialog)` adds the new sheet to the runner's list (pause, backdrop, data-close);
 *  `track()` is Circuito Enzo's track definition; `getName()` the board name last used here, `setName(name)` keeps the entry's
 *  name as the one laps post under; `key` the organiser's key the page holds (race-post.js heldKey) or null; `setBoardKey` is
 *  race.js's, given the key when there is one; `busy()` is true while something else holds the screen (a sheet, a lap under
 *  way, another card), for the nudge. Returns { open, state, button }. */
export function initComp({ show, register, track, key = null, getName = () => "", setName = () => {}, setBoardKey = null, busy: screenBusy = () => false }) {
  const t = () => (typeof track === "function" ? track() : track);
  if (key && setBoardKey) setBoardKey((tr) => (previewOn(tr, key, visitorFlags()) ? key : null), previewInit);
  const reqInit = (init) => (previewOn(t(), key, visitorFlags()) ? previewInit(init, key) : init);

  let d = null, ui = null, opener = null;
  // The sheet's step and what the worker last said (nextStep); the saved address is known only in the page load that saved it
  let st = { step: "form", wallet: "", confirm: null, errors: {}, general: "", address: null };
  // This device's entry as the worker last told it (GET /comp/entered: the board name and the address elided), or as just saved;
  // kept in the page only, never stored
  let mine = null;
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
  function field(k, input, hintText = "") {
    const id = `comp-${k}`;
    input.id = id;
    input.name = k;
    const err = el("p", { className: "entry-error", id: `${id}-error`, hidden: true });
    const hint = hintText ? el("p", { className: "muted entry-hint", id: `${id}-hint`, textContent: hintText }) : null;
    if (hint) input.setAttribute("aria-describedby", hint.id);
    const wrap = el("div", { className: "br-field entry-field" }, el("label", { className: "br-field-label", htmlFor: id, textContent: LABELS[k] }), input, ...(hint ? [hint] : []), err);
    return { wrap, input, err, hint };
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
      wallet: field("wallet", text({ maxLength: 108 }), COPY.walletHint), // a public address is enough: said where the address is asked for
      follows: tick("follows"),
      adult: tick("adult"),
    };
    const rules = el("details", { className: "entry-rules" }, el("summary", { textContent: COPY.rulesSummary }), el("ol", {}, ...RULES.map((r) => el("li", { textContent: r }))));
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
    const leave = el("p", { className: "muted entry-leave", textContent: COPY.confirmLeave, hidden: true }); // under the confirm step's buttons
    // The action row sits below the scrolling body, never over it (a sticky row covered the last tick at 375)
    const actions = el("div", { className: "sheet-actions" }, general, save, yes, change, close, leave);
    const title = el("h2", { id: "comp-title" });
    const lede = el("p", { className: "entry-lede" });
    const organiser = el("p", { className: "entry-byline", textContent: COPY.organiser }); // who runs it, under the prize and the close
    const winner = el("p", { className: "entry-winner", textContent: COPY.winner }); // how the winner is chosen, without opening the rules
    const how = el("p", { className: "muted entry-how", textContent: COPY.how });
    const body = el("div", { className: "entry-body" }, el("p", { className: "br-label", textContent: COPY.eyebrow }), title, lede, organiser, winner, how, noStore, done, confirm, form, kept, live);
    d.append(body, actions);
    document.body.append(d);
    register(d);
    ui = { closeBtn: close, f, form, upper, lower, confirm, question, confirmLead, address, copyBtn, confirmFields, yes, change, leave, done, noStore, rules, editNote, kept, general, live, save, title, lede, how, body };
    // A shadow over the action row while the body has more below, so a phone shows there is more to scroll to
    const more = () => d.classList.toggle("entry-more", body.scrollTop + body.clientHeight < body.scrollHeight - 2);
    body.addEventListener("scroll", more, { passive: true });
    addEventListener("resize", more);
    ui.more = more;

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
    d.addEventListener("cancel", (e) => { if (busy) { e.preventDefault(); return; } byHand = true; }); // the sheet stays open while it saves
    // and a backdrop click: this capture listener runs before the runner's own (registerSheet) and stops it, on this sheet only
    d.addEventListener("click", (e) => { if (busy && e.target === d) e.stopImmediatePropagation(); }, { capture: true });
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
      const hint = f[k].hint?.id;
      const by = [hint, msg ? err.id : null].filter(Boolean).join(" ");
      if (msg) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
      if (by) input.setAttribute("aria-describedby", by); else input.removeAttribute("aria-describedby");
    }
    general.textContent = st.general;
    general.hidden = !st.general;
  }
  function setBusy(on) {
    busy = on;
    const { save, yes, change, form, confirm } = ui;
    for (const b of [save, yes, change]) b.disabled = on;
    ui.closeBtn.disabled = on; // and cannot be closed, so the end of the save is seen and heard
    form.inert = confirm.inert = on; // nothing to change while it saves
    setLabel(save, on ? COPY.saving : COPY.save);
    setLabel(yes, on ? COPY.saving : COPY.yes);
    save.setAttribute("aria-busy", String(on));
    yes.setAttribute("aria-busy", String(on));
  }

  function render() {
    const s = state();
    const { form, upper, lower, confirm, done, noStore, rules, editNote, kept, save, yes, change, title, lede, how, f, body } = ui;
    const showForm = s === "form" || ((s === "entered" || s === "corrections") && editing);
    const confirming = showForm && st.step === "confirm" && !!st.confirm;
    const closedEntered = s === "closed" && readFlag();
    title.textContent = closedEntered ? COPY.titleEntered : s === "closed" ? COPY.titleClosed : (s === "entered" || s === "corrections") && !editing ? COPY.titleEntered : COPY.title;
    lede.textContent = `${RULES[0]} ${closeText(Date.now())}`;
    how.hidden = s !== "form" || confirming;
    editNote.hidden = !(showForm && editing);
    noStore.hidden = s !== "nostore";
    form.hidden = !showForm || confirming;
    confirm.hidden = !confirming;
    kept.hidden = !showForm || confirming;
    save.hidden = !showForm || confirming;
    yes.hidden = change.hidden = ui.leave.hidden = !confirming;
    // The rules sit above the ticks in the form; with no form they follow the sheet's own lines
    if (showForm) { if (rules.parentElement !== lower) lower.insertBefore(rules, lower.lastElementChild); }
    else if (rules.parentElement !== body) body.insertBefore(rules, ui.kept);
    if (confirming) {
      ui.confirmLead.textContent = confirmLine(st.confirm.handle);
      const a = st.confirm.address; // its first and last eight in bold, the parts a wallet app shows, so it can be checked by eye
      ui.address.replaceChildren(el("b", { textContent: a.slice(0, 8) }), a.slice(8, -8), el("b", { textContent: a.slice(-8) }));
      ui.confirmFields.textContent = confirmFor(f.name.input.value.replace(/\s+/gu, " ").trim(), f.x.input.value.trim());
    }
    done.hidden = !(s === "closed" || ((s === "entered" || s === "corrections") && !editing));
    if (!done.hidden) {
      // Who is entered, where the prize goes and when it is sent, after a reload too (mine, from the worker; comp-math.js doneLines)
      const kids = doneLines({ view: s, entered: readFlag(), name: mine?.name ?? null, wallet: mine?.wallet ?? null, lap: mine?.lap ?? null, now: Date.now() }).map((l, i) => {
        const cls = i === 0 ? "entry-done-line" : l.muted ? "muted" : "";
        if (!l.mono) return el("p", { className: cls, textContent: l.text });
        const at = l.text.indexOf(l.mono); // the sentence in the body face, the short address in the mono one
        return el("p", { className: cls }, l.text.slice(0, at), el("span", { className: "entry-mono", textContent: l.mono }), l.text.slice(at + l.mono.length));
      });
      if (s === "entered" || s === "corrections") {
        const edit = btn(COPY.edit);
        edit.addEventListener("click", () => { editing = true; st = { ...st, step: "form", confirm: null, errors: {}, general: "" }; render(); f.name.input.focus(); });
        kids.push(el("div", { className: "entry-done-actions" }, edit));
      }
      done.replaceChildren(...kids);
    }
    showErrors();
    requestAnimationFrame(ui.more);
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
      writeTime(SAVED_AT, Date.now()); writeTime(NO_AT, null);
      editing = false;
      setName(v.name.replace(/\s+/gu, " ").trim());
      mine = { name: v.name.replace(/\s+/gu, " ").trim(), wallet: st.address ? elide(st.address) : null, lap: mine?.lap ?? null };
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
    if (s === "form" || s === "entered" || s === "corrections" || (s === "closed" && readFlag())) syncEntered();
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
      const typed = ui.f.x.input.value || ui.f.wallet.input.value || ui.f.follows.input.checked || ui.f.adult.input.checked;
      if (body?.entered === true) {
        mine = { name: typeof body.name === "string" ? body.name : null, wallet: typeof body.wallet === "string" ? body.wallet : null, lap: typeof body.lap === "boolean" ? body.lap : null };
        writeTime(NO_AT, null);
        const was = readFlag();
        if (!was) { writeFlag(true); relabel(); }
        // the entered view, now with the name and where the prize goes; from the form only when nothing has been typed yet
        if (d.open && !busy && (was ? !editing : !typed)) render();
      } else if (body?.entered === false && readFlag()) {
        // The worker holds no entry for this device (deleted, as after the organiser's preview): the form again, but only once
        // the answer has held for two minutes and never just after a save here (entries live in KV, which can read stale)
        const decision = afterNotEntered({ now: Date.now(), savedAt: readTime(SAVED_AT), noAt: readTime(NO_AT) });
        writeTime(NO_AT, decision.noAt);
        if (decision.clear) { writeFlag(false); mine = null; relabel(); if (d.open && !busy && !editing) render(); }
        else synced = false; // ask again on the next opening
      }
    } catch { synced = false; }
  }

  /** The lap sheet's eyebrow as it was before a button named the lap's track on it, unless the track has changed it since. */
  function restoreEyebrow() {
    document.querySelectorAll("[data-eyebrow-was]").forEach((e) => { if (e.textContent === COPY.eyebrow) e.textContent = e.dataset.eyebrowWas; delete e.dataset.eyebrowWas; });
  }
  // A note from an earlier lap sheet goes with its button, and the eyebrow it set comes back; not while the lap sheet is open,
  // when the call is the Map card's redraw (a posted lap redraws the board) and the open sheet's note must stay (2 Dec 2026)
  function clearLapExtras() {
    if (document.getElementById("race")?.open) return;
    document.querySelectorAll(".entry-lap-note").forEach((n) => n.remove());
    restoreEyebrow();
  }
  /** A button that opens the sheet for track `id` (the competition's only), or null when the view shows none (hidden, closed). */
  function button(id = COMP.track) {
    clearLapExtras();
    const s = state();
    if (!entryShown(s)) return null;
    if (id !== COMP.track) return null;
    const b = btn(buttonLabel(s));
    b.addEventListener("click", () => open(b.closest("dialog")));
    buttons.add(b);
    if (s === "form") b.dataset.promote = "1"; // race.js makes it the lap sheet's main button once the lap is posted
    // On the lap sheet (race.js puts the button in place as soon as this returns), one line beside it: posting a lap does not
    // enter, or this device is entered. Made here, so nothing the plain visitor loads says it
    const note = lapNote(s);
    queueMicrotask(() => {
      const sheet = b.isConnected ? b.closest("#race") : null;
      if (!sheet) return;
      if (note) b.after(el("p", { className: "muted entry-lap-note", textContent: note }));
      if (s === "form") sheet.addEventListener("close", nudgeSoon, { once: true }); // a lap done here and no entry: the reminder card
      // The eyebrow names the lap's track (a Map "Post my best" lap sheet otherwise names the track the car is on)
      const eb = sheet.querySelector("[data-track-name]");
      if (eb && !eb.dataset.eyebrowWas) { eb.dataset.eyebrowWas = eb.textContent; eb.textContent = COPY.eyebrow; }
    });
    return b;
  }

  // ── The nudge: after a lap sheet here closes with no entry on this device, a card like the live race invite (Ben, 2 Dec
  // 2026). Enter opens the sheet; Not now ends it for this page load; otherwise it goes after NUDGE.forMs or when a sheet,
  // a lap or another card takes the screen, and comes back after the next lap.
  let nudgeCard = null, nudgeNo = false, nudgeTimer = 0, nudgeWatch = 0;
  const otherCard = () => [...document.querySelectorAll(".hud-prompt")].some((c) => c !== nudgeCard && !c.hidden);
  const busyNow = () => screenBusy() || !!document.querySelector("dialog[open]") || otherCard();
  function hideNudge() {
    clearTimeout(nudgeTimer);
    clearInterval(nudgeWatch);
    if (nudgeCard) nudgeCard.hidden = true;
  }
  function buildNudge() {
    const go = el("button", { type: "button", className: "chip chip--fill", textContent: NUDGE.go });
    const no = el("button", { type: "button", className: "chip", textContent: NUDGE.no });
    go.addEventListener("click", () => { hideNudge(); open(); });
    no.addEventListener("click", () => { nudgeNo = true; hideNudge(); });
    nudgeCard = el("div", { className: "hud hud-prompt race-invite", id: "comp-nudge", hidden: true },
      el("div", { className: "prompt-card race-invite-card" },
        el("span", { className: "prompt-text" }, el("span", { className: "prompt-eyebrow", textContent: COPY.eyebrow }), el("span", { className: "prompt-name", textContent: NUDGE.text })),
        el("span", { className: "race-invite-actions" }, go, no)));
    nudgeCard.setAttribute("role", "status");
    document.body.append(nudgeCard);
  }
  function nudgeSoon() {
    hideNudge();
    nudgeTimer = setTimeout(() => {
      if (!nudgeOk({ state: state(), dismissed: nudgeNo, busy: busyNow() })) return;
      if (!nudgeCard) buildNudge();
      nudgeCard.hidden = false;
      const until = Date.now() + NUDGE.forMs;
      nudgeWatch = setInterval(() => { if (busyNow() || Date.now() > until || state() !== "form") hideNudge(); }, 400);
    }, NUDGE.afterMs);
  }

  return { open, state, button };
}
