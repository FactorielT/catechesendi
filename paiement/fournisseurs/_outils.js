"use strict";
// Appel HTTP commun aux fournisseurs (délai maximum de 20 secondes, réponse JSON)
async function appel(url, opt = {}) {
  const r = await fetch(url, Object.assign({}, opt, { signal: AbortSignal.timeout(20000), headers: Object.assign({ "Content-Type": "application/json", "Accept": "application/json", "User-Agent": "CATECHESENDI/1.0" }, opt.headers || {}) }));
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
  if (!j) throw new Error("Réponse illisible du fournisseur (HTTP " + r.status + ")");
  return { http: r.status, j };
}
module.exports = { appel };
