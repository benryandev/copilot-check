// The load room's mark (13 Nov 2026): a small fixed line so the owner never mistakes the load room for the live one. Loaded
// only when the page joins that room (peers.js, a dynamic import), so a visitor's page never carries it.
export function showLoadRoom() {
  if (document.getElementById("load-room")) return;
  const el = document.createElement("div");
  el.id = "load-room";
  el.setAttribute("role", "status");
  el.textContent = "Load test room";
  Object.assign(el.style, { position: "fixed", left: "50%", bottom: "44px", transform: "translateX(-50%)", zIndex: "60", padding: "3px 10px", borderRadius: "6px", background: "#b91c1c", color: "#fff", font: "600 12px/1.4 system-ui, sans-serif", pointerEvents: "none", whiteSpace: "nowrap" });
  document.body.append(el);
}
