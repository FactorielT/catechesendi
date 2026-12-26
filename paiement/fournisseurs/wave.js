"use strict";
// Wave Business (Checkout API) : paiement par Wave uniquement
// Documentation : https://docs.wave.com/checkout — WAVE_SIGNING_SECRET seulement si la signature des requêtes a été activée sur la clé
const crypto = require("crypto"), { appel } = require("./_outils");
const API = "https://api.wave.com/v1/checkout/sessions";
function entetes(corps) {
  const h = { Authorization: "Bearer " + process.env.WAVE_API_KEY }, s = process.env.WAVE_SIGNING_SECRET;
  if (s) { const t = Math.floor(Date.now() / 1000); h["Wave-Signature"] = "t=" + t + ",v1=" + crypto.createHmac("sha256", s).update(t + (corps || "")).digest("hex"); }
  return h;
}
module.exports = {
  nom: "Wave Business",
  variables: ["WAVE_API_KEY"],
  operateurs: ["Wave"],
  async creer({ ref, montant, urls }) {
    const corps = JSON.stringify({ amount: String(montant), currency: "XOF", client_reference: ref, success_url: urls.retour, error_url: urls.retour });
    const { http, j } = await appel(API, { method: "POST", headers: Object.assign(entetes(corps), { "Idempotency-Key": ref }), body: corps });
    if (http >= 300 || !j.wave_launch_url) throw new Error("Wave : " + (j.message || j.code || "HTTP " + http));
    return { url: j.wave_launch_url, jeton: j.id };
  },
  async verifier({ jeton }) {
    const { http, j } = await appel(API + "/" + encodeURIComponent(jeton), { headers: entetes("") });
    if (http >= 300) throw new Error("Wave : " + (j.message || j.code || "HTTP " + http));
    return { etat: j.payment_status === "succeeded" ? "payé" : j.checkout_status === "expired" ? "échoué" : "en attente", montant: +j.amount || 0, devise: j.currency || "", operateur: "Wave", refFournisseur: j.transaction_id || "", message: j.payment_status || j.checkout_status || "" };
  },
  notification: req => { const d = (req.body || {}).data || {}; return { ref: d.client_reference, jeton: d.id }; }
};
