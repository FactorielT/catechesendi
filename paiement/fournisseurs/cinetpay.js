"use strict";
// CinetPay : page de paiement hébergée (Orange Money, MTN MoMo, Moov Money, Wave selon votre contrat)
// Documentation : https://docs.cinetpay.com/api/1.0-fr/checkout/initialisation
const { appel } = require("./_outils");
const API = "https://api-checkout.cinetpay.com/v2/payment";
module.exports = {
  nom: "CinetPay",
  variables: ["CINETPAY_APIKEY", "CINETPAY_SITE_ID"],
  async creer({ ref, montant, description, urls }) {
    const { j } = await appel(API, { method: "POST", body: JSON.stringify({
      apikey: process.env.CINETPAY_APIKEY, site_id: process.env.CINETPAY_SITE_ID, transaction_id: ref, amount: montant, currency: "XOF",
      description: description.replace(/[#/$_&]/g, " "), notify_url: urls.notification, return_url: urls.retour, channels: "MOBILE_MONEY", lang: "fr", metadata: ref }) });
    if (String(j.code) !== "201" || !j.data || !j.data.payment_url) throw new Error("CinetPay : " + (j.description || j.message || "code " + j.code));
    return { url: j.data.payment_url, jeton: j.data.payment_token || "" };
  },
  async verifier({ ref }) {
    const { j } = await appel(API + "/check", { method: "POST", body: JSON.stringify({ transaction_id: ref, site_id: process.env.CINETPAY_SITE_ID, apikey: process.env.CINETPAY_APIKEY }) });
    const d = j.data || {}, s = String(d.status || "").toUpperCase();
    const etat = String(j.code) === "00" && s === "ACCEPTED" ? "payé" : /REFUSED|CANCEL/.test(s) ? "échoué" : "en attente";
    return { etat, montant: +d.amount || 0, devise: d.currency || "", operateur: d.payment_method || "", refFournisseur: d.operator_id || "", message: j.message || "" };
  },
  notification: req => ({ ref: (req.body || {}).cpm_trans_id })
};
