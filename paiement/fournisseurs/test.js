"use strict";
// Fournisseur de TEST : aucun argent. Sert à essayer tout le parcours avant d'avoir une vraie API.
const choix = new Map();
module.exports = {
  nom: "Simulation (test)",
  variables: [],
  essai: () => true,
  async creer({ ref, urls }) { return { url: urls.site + "/api/paiement/test?ref=" + ref, jeton: ref }; },
  async verifier({ ref, montant }) { return { etat: choix.get(ref) || "en attente", montant, devise: "XOF", operateur: "", refFournisseur: "TEST", message: "simulation" }; },
  notification: () => ({}),
  choisir(ref, ok) { choix.set(ref, ok ? "payé" : "échoué"); }
};
