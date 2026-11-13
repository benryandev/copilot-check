// The load room's mark (13 Nov 2026): a small fixed line so the owner never mistakes the load room for the live one, shown once
// the load room's ok arrives, or a refusal when it never lets the page in. Loaded only then (peers.js, a dynamic import), so a
// visitor's page never carries it. Above the footer, centred: clear of the timer card and the buttons at 375 px and up.
export const showLoadRoom = () => mark("Load test room");
/** Two opens of the load room failed with no ok: the key was refused (or the room is closed). The page has stopped. */
export const showLoadRefused = () => mark("Load room key refused");
function mark(text) {
  let el = document.getElementById("load-room");
  if (!el) { el = document.createElement("div"); el.id = "load-room"; el.setAttribute("role", "status"); document.body.append(el); }
  el.textContent = text;
  Object.assign(el.style, { position: "fixed", left: "50%", bottom: "44px", transform: "translateX(-50%)", zIndex: "60", padding: "3px 10px", borderRadius: "6px", background: "#b91c1c", color: "#fff", font: "600 12px/1.4 system-ui, sans-serif", pointerEvents: "none", whiteSpace: "nowrap" });
}
