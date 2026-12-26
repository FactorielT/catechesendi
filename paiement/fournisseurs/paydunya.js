"use strict";
// PayDunya : page de paiement hébergée. PAYDUNYA_MODE=test (bac à sable, par défaut) ou live (argent réel)
// Documentation : https://developers.paydunya.com/doc/FR/http_json
const { appel } = require("./_outils");
const live = () => String(process.env.PAYDUNYA_MODE || "test").toLowerCase() === "live";
const API = () => "https://app.paydunya.com/" + (live() ? "api" : "sandbox-api") + "/v1/checkout-invoice/";
const entetes = () => ({ "PAYDUNYA-MASTER-KEY": process.env.PAYDUNYA_MASTER_KEY, "PAYDUNYA-PRIVATE-KEY": process.env.PAYDUNYA_PRIVATE_KEY, "PAYDUNYA-TOKEN": process.env.PAYDUNYA_TOKEN });
module.exports = {
  nom: "PayDunya",
  variables: ["PAYDUNYA_MASTER_KEY", "PAYDUNYA_PRIVATE_KEY", "PAYDUNYA_TOKEN"],
  essai: () => !live(),
  async creer({ ref, montant, description, urls }) {
    const { j } = await appel(API() + "create", { method: "POST", headers: entetes(), body: JSON.stringify({
      invoice: { total_amount: montant, description }, store: { name: "Catéchèse NDI Riviera Palmeraie" }, custom_data: { ref },
      actions: { cancel_url: urls.retour, return_url: urls.retour, callback_url: urls.notification } }) });
    if (j.response_code !== "00" || !j.token) throw new Error("PayDunya : " + (j.response_text || j.description || "code " + j.response_code));
    return { url: j.response_text, jeton: j.token };
  },
  async verifier({ jeton }) {
    const { j } = await appel(API() + "confirm/" + encodeURIComponent(jeton), { headers: entetes() });
    if (j.response_code !== "00") throw new Error("PayDunya : " + (j.response_text || "code " + j.response_code));
    const s = String(j.status || "").toLowerCase();
    return { etat: s === "completed" ? "payé" : /cancel|fail/.test(s) ? "échoué" : "en attente", montant: +((j.invoice || {}).total_amount) || 0, devise: "XOF", operateur: "", refFournisseur: jeton, message: j.fail_reason || s };
  },
  notification: req => { let d = (req.body || {}).data || {}; if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = {}; } } return { ref: (d.custom_data || {}).ref, jeton: (d.invoice || {}).token }; }
};
