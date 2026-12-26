"use strict";
// MODÈLE pour relier un autre fournisseur.
// 1. Copiez ce fichier sous le nom du fournisseur, en minuscules (ex. « monfournisseur.js ») dans ce même dossier.
// 2. Complétez les 3 fonctions avec sa documentation.
// 3. Sur Render, onglet Environment : PAIEMENT_FOURNISSEUR=monfournisseur, plus les clés listées dans « variables ».
// Rien d'autre à modifier : enregistrement, vérification, inscription, reçu et suivi sont déjà gérés par paiement/index.js.
const { appel } = require("./_outils");
module.exports = {
  nom: "Nom affiché",
  variables: ["MONFOURNISSEUR_CLE"],            // variables d'environnement obligatoires
  // operateurs: ["Orange Money"],              // facultatif : seulement si le fournisseur n'accepte pas tous les opérateurs
  // essai: () => true,                         // facultatif : vrai en bac à sable, pour afficher « MODE TEST »

  // Démarre un paiement. Renvoie url = page où envoyer la personne, ou url = "" si elle valide directement sur son téléphone.
  async creer({ ref, montant, description, operateur, numero, urls }) {
    const { j } = await appel("https://api.exemple.com/paiements", { method: "POST", headers: { Authorization: "Bearer " + process.env.MONFOURNISSEUR_CLE },
      body: JSON.stringify({ reference: ref, montant, devise: "XOF", description, operateur, telephone: "225" + numero, retour: urls.retour, notification: urls.notification }) });
    return { url: j.lien || "", jeton: j.id || "" };
  },

  // Demande au fournisseur l'état RÉEL du paiement. etat : "payé", "échoué" ou "en attente". montant et devise sont contrôlés.
  async verifier({ ref, jeton, montant }) {
    const { j } = await appel("https://api.exemple.com/paiements/" + jeton, { headers: { Authorization: "Bearer " + process.env.MONFOURNISSEUR_CLE } });
    return { etat: j.statut === "SUCCES" ? "payé" : j.statut === "ECHEC" ? "échoué" : "en attente", montant: +j.montant, devise: j.devise, operateur: j.operateur || "", refFournisseur: j.id || "", message: j.message || "" };
  },

  // Retrouve la référence dans la notification (webhook). Son contenu n'est jamais cru : l'état est toujours redemandé avec verifier().
  notification: req => ({ ref: (req.body || {}).reference })
};
