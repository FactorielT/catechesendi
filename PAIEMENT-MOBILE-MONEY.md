# Activer le paiement Mobile Money

Tout le parcours est déjà en place : demande de paiement, vérification auprès du fournisseur, inscription automatique, reçu et suivi.
Il reste à choisir un fournisseur et à saisir ses clés sur Render. **Aucun code à modifier** pour CinetPay, PayDunya et Wave Business.

## 1. Essayer sans argent (facultatif)
1. Render › votre service › **Environment** : ajoutez `PAIEMENT_FOURNISSEUR` = `test`, puis enregistrez (le site redémarre).
2. Application › *Administration › Paramètres de paiement* : choisissez « Paiement par Mobile Money », puis Enregistrer.
3. Faites une pré-inscription avec une fiche inventée : une page « MODE TEST » simule un succès ou un échec.

⚠️ En mode test, une simulation réussie valide vraiment l'inscription (reçu `TEST-…`). N'y laissez pas le site ouvert aux familles, et supprimez les fiches d'essai ensuite.

## 2. Relier le vrai fournisseur
Sur Render › **Environment**, mettez `PAIEMENT_FOURNISSEUR` et les clés données par le fournisseur :

| Fournisseur | `PAIEMENT_FOURNISSEUR` | Clés à ajouter |
|---|---|---|
| CinetPay | `cinetpay` | `CINETPAY_APIKEY`, `CINETPAY_SITE_ID` |
| PayDunya | `paydunya` | `PAYDUNYA_MASTER_KEY`, `PAYDUNYA_PRIVATE_KEY`, `PAYDUNYA_TOKEN`, et `PAYDUNYA_MODE` = `live` pour encaisser réellement |
| Wave Business (Wave seulement) | `wave` | `WAVE_API_KEY`, et `WAVE_SIGNING_SECRET` si la signature des requêtes est activée |

Puis dans l'application, *Administration › Paramètres de paiement* :
1. vérifiez que le cadre « Fournisseur de paiement en ligne » est vert ;
2. si le fournisseur demande une adresse de notification (webhook), copiez celle qui est affichée ;
3. cochez les opérateurs acceptés par votre contrat ;
4. choisissez « Paiement par Mobile Money », puis Enregistrer ;
5. faites **un vrai paiement d'un petit montant** avant d'ouvrir aux familles.

🔒 Les clés se mettent **uniquement** sur Render. Jamais dans GitHub, ni dans l'application, ni dans un message.

## 3. Un autre fournisseur
Copiez `paiement/fournisseurs/_modele.js` sous le nom du fournisseur, complétez ses 3 fonctions avec sa documentation, puis mettez ce nom dans `PAIEMENT_FOURNISSEUR`. Le reste ne change pas.

## Bon à savoir
- La pré-inscription est enregistrée **avant** le paiement : rien n'est perdu si la personne abandonne. Elle peut payer plus tard depuis « Vérification de mon inscription ».
- Le montant vient des paramètres (Enfant, Jeune, Adulte). Il est calculé par le serveur, le navigateur ne peut pas le changer.
- L'inscription n'est validée que si le fournisseur, interrogé par le serveur, confirme le montant.
- État « à vérifier » ou message « ATTENTION » dans la liste : de l'argent a été reçu mais demande une action du bureau (montant différent, personne déjà inscrite…).
- Pour tout arrêter : remettez « Paiement sur la paroisse », ou videz `PAIEMENT_FOURNISSEUR`.
- La table `paiement` se crée toute seule au démarrage.
