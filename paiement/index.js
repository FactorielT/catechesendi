"use strict";
// ============================================================
//  Paiement Mobile Money : cœur commun à tous les fournisseurs
//  Règle : une inscription n'est validée que si le fournisseur, interrogé par le serveur, confirme le paiement.
//  Réglages (variables d'environnement) : PAIEMENT_FOURNISSEUR = cinetpay | paydunya | wave | test, et les clés du fournisseur.
// ============================================================
const fs = require("fs"), path = require("path"), crypto = require("crypto"), express = require("express");
const REF = /^CAT[a-f0-9]{24}$/;

module.exports = function ({ app, pool, tx, upsert, getParam, HttpError }) {
  const fail = (m, c = 400) => { throw new HttpError(c, m); };
  const code = String(process.env.PAIEMENT_FOURNISSEUR || "").trim().toLowerCase();
  let F = null, erreur = "";
  if (code) {
    if (!/^[a-z0-9-]+$/.test(code) || !fs.existsSync(path.join(__dirname, "fournisseurs", code + ".js"))) erreur = "Fournisseur « " + code + " » inconnu";
    else { try { F = require("./fournisseurs/" + code); } catch (e) { erreur = "Fournisseur « " + code + " » illisible : " + e.message; } }
  }
  const manque = F ? F.variables.filter(v => !String(process.env[v] || "").trim()) : [];
  const actif = !!F && !manque.length;
  const essai = () => !!(F && F.essai && F.essai());
  const infoPublique = () => ({ actif, nom: F ? F.nom : "", essai: essai(), operateurs: (F && F.operateurs) || null });
  const site = req => String(process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || (req.protocol + "://" + req.get("host"))).replace(/\/+$/, "");
  const urlsDe = (req, ref) => ({ site: site(req), retour: site(req) + "/api/paiement/retour?ref=" + ref, notification: site(req) + "/api/paiement/notification/" + code });
  const montantDe = (cfg, cat) => { const v = Math.round(+((cfg && cfg.frais) || {})[cat] || +((cfg || {}).montant) || 0); return v > 0 ? v : 0; };
  const preparer = () => pool.query(fs.readFileSync(path.join(__dirname, "table.sql"), "utf8"));
  const heure = () => new Date().toLocaleString("fr-FR", { timeZone: "Africa/Abidjan" });

  // Redemande l'état au fournisseur, puis valide l'inscription une seule fois si le paiement est confirmé
  async function traiter(ref) {
    let p = (await pool.query("SELECT * FROM paiement WHERE id=$1", [ref])).rows[0];
    if (!p) return null;
    if (p.etat === "payé" || p.etat === "à vérifier" || !actif || p.fournisseur !== code) return p;
    const v = await F.verifier({ ref, jeton: p.jeton, montant: p.montant });
    return tx(async db => {
      p = (await db.query("SELECT * FROM paiement WHERE id=$1 FOR UPDATE", [ref])).rows[0];
      if (p.etat === "payé" || p.etat === "à vérifier") return p;
      let etat = v.etat, msg = v.message || "";
      if (etat === "payé") {
        if (v.montant < p.montant || (v.devise && v.devise !== "XOF")) { etat = "à vérifier"; msg = "Montant reçu : " + v.montant + " " + (v.devise || "") + " au lieu de " + p.montant + " XOF"; }
        else msg = await valider(db, p, v);
      }
      const r = await db.query("UPDATE paiement SET etat=$2::text, operateur=COALESCE(NULLIF($3::text,''),operateur), ref_fournisseur=NULLIF($4::text,''), message=$5::text, verifie=now(), paye_le=CASE WHEN $2::text='payé' THEN now() ELSE paye_le END WHERE id=$1 RETURNING *",
        [ref, etat, v.operateur || "", v.refFournisseur || "", msg.slice(0, 500)]);
      return r.rows[0];
    });
  }
  async function valider(db, p, v) {
    const r = (await db.query("SELECT id,data FROM preinscription WHERE matricule=$1 AND annee=$2 ORDER BY seq LIMIT 1 FOR UPDATE", [p.matricule, p.annee])).rows[0];
    if (!r) return "ATTENTION : payé, mais la pré-inscription est introuvable. À rapprocher par le bureau.";
    const d = JSON.parse(r.data);
    if (d.statut === "ins") return "ATTENTION : payé, mais la personne était déjà inscrite. Remboursement à étudier par le bureau.";
    const recu = (essai() ? "TEST-" : "MM-") + String(p.seq).padStart(5, "0");
    d.statut = "ins"; d.recu = recu; if (!d.ancien) d.decision = "ADMIS(E)";
    d.ins = { type: d.ancien ? "ANCIEN(NE)" : "NOUVEAU(ELLE)", ant: d.ancAnnee || "", date: new Date().toISOString().slice(0, 10), auto: "Mobile Money", op: "MOBILE MONEY (EN LIGNE)" };
    d.pay = { mode: "mobile", op: v.operateur || p.operateur || "", num: p.numero || "", montant: p.montant, st: "payé", ref: v.refFournisseur || p.id, date: heure() };
    await upsert(db, "preinscription", r.id, d); await upsert(db, "inscription", r.id, d);
    const h = "PAY" + p.id; await upsert(db, "historique_operation", h, { _id: h, t: heure(), u: "Paiement en ligne", a: "Inscription validée par Mobile Money (" + p.montant + " FCFA, reçu " + recu + ")", c: p.matricule });
    return "Inscription validée, reçu " + recu;
  }
  const tenter = ref => traiter(ref).catch(e => { console.error("Paiement " + ref + " : " + e.message); return null; });

  // ---------- démarrage d'un paiement (matricule + date de naissance d'une pré-inscription de l'année)
  async function payer(req, b, cur) {
    const mat = String(b.mat || "").trim(), dn = String(b.dn || "").trim(), op = String(b.op || "").slice(0, 60), num = String(b.num || "").replace(/\D/g, "");
    const cfg = await getParam(pool, "cfg");
    if (!actif || !cfg || cfg.mode !== "mobile") fail("Le paiement en ligne n'est pas disponible pour le moment.");
    if (!cur) fail("Aucune année catéchétique ouverte.");
    if (!mat || !/^\d{4}-\d{2}-\d{2}$/.test(dn)) fail("Requête invalide");
    if (!(cfg.ops || []).includes(op) || (F.operateurs && !F.operateurs.includes(op))) fail("Choisissez votre moyen de paiement.");
    if (num.length !== 10) fail("Saisissez un numéro Mobile Money valide (10 chiffres).");
    const r = (await pool.query("SELECT data FROM preinscription WHERE matricule=$1 AND annee=$2 AND date_naissance=$3 LIMIT 1", [mat, cur, dn])).rows[0];
    if (!r) fail("Pré-inscription introuvable.", 404);
    const d = JSON.parse(r.data); if (d.statut === "ins") fail("Cette personne est déjà inscrite pour " + cur + " : aucun paiement n'est nécessaire.");
    const montant = montantDe(cfg, d.cat); if (!montant) fail("Le montant pour cette catégorie n'est pas encore défini par l'administration.");
    const anciens = (await pool.query("SELECT id FROM paiement WHERE matricule=$1 AND annee=$2 AND etat<>'payé' AND cree>now()-interval '48 hours' ORDER BY seq DESC LIMIT 5", [mat, cur])).rows;
    for (const a of anciens) { const p = await tenter(a.id); if (p && (p.etat === "payé" || p.etat === "à vérifier")) return { deja: true, ref: a.id }; }
    const n = (await pool.query("SELECT count(*)::int n FROM paiement WHERE matricule=$1 AND cree>now()-interval '1 hour'", [mat])).rows[0].n;
    if (n >= 8) fail("Trop de tentatives. Réessayez dans une heure, ou réglez sur la paroisse.", 429);
    const ref = "CAT" + crypto.randomBytes(12).toString("hex");
    await pool.query("INSERT INTO paiement (id,matricule,annee,categorie,montant,fournisseur,operateur,numero) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [ref, mat, cur, d.cat || "", montant, code, op, num]);
    let c; try { c = await F.creer({ ref, montant, description: "Catechese " + cur + " matricule " + mat, operateur: op, numero: num, urls: urlsDe(req, ref) }); }
    catch (e) { console.error("Paiement " + ref + " : " + e.message); await pool.query("UPDATE paiement SET etat='échoué', message=$2 WHERE id=$1", [ref, String(e.message).slice(0, 500)]); fail("Le service de paiement ne répond pas. Votre pré-inscription est conservée : réessayez plus tard, ou réglez sur la paroisse.", 502); }
    await pool.query("UPDATE paiement SET jeton=$2, url=$3 WHERE id=$1", [ref, c.jeton || "", c.url || ""]);
    return { ref, url: c.url || "" };
  }
  // ---------- état d'un paiement (page de retour) : aucune donnée personnelle, la référence est impossible à deviner
  async function etat(b) {
    const ref = String(b.ref || ""); if (!REF.test(ref)) fail("Référence invalide");
    let p = (await pool.query("SELECT *, (verifie IS NULL OR verifie<now()-interval '4 seconds') AS relire FROM paiement WHERE id=$1", [ref])).rows[0]; if (!p) fail("Paiement introuvable", 404);
    if (p.relire && p.etat !== "payé") { await pool.query("UPDATE paiement SET verifie=now() WHERE id=$1", [ref]); p = (await tenter(ref)) || p; }
    return { etat: p.etat, montant: p.montant, matricule: p.matricule, annee: p.annee, inscrit: p.etat === "payé" && !/^ATTENTION/.test(p.message || ""), essai: p.fournisseur === "test" };
  }
  // ---------- suivi pour l'administration
  async function liste(req) {
    const r = await pool.query("SELECT p.id,p.matricule,p.annee,p.categorie,p.montant,p.fournisseur,p.etat,p.operateur,p.numero,p.ref_fournisseur,p.message,p.cree,p.paye_le,(SELECT max(i.nom||' '||i.prenoms) FROM preinscription i WHERE i.matricule=p.matricule AND i.annee=p.annee) AS nom FROM paiement p ORDER BY p.seq DESC LIMIT 200");
    return { fournisseur: Object.assign(infoPublique(), { code, erreur, manque, notification: site(req) + "/api/paiement/notification/" + (code || "FOURNISSEUR"), disponibles: fs.readdirSync(path.join(__dirname, "fournisseurs")).filter(f => /^[a-z0-9-]+\.js$/.test(f)).map(f => f.slice(0, -3)) }), paiements: r.rows };
  }
  // Paiements restés en attente (personne partie avant la fin, notification perdue) : nouvelle vérification automatique
  async function relancer() {
    if (!actif) return;
    const r = await pool.query("SELECT id FROM paiement WHERE etat='en attente' AND fournisseur=$1 AND cree>now()-interval '48 hours' AND cree<now()-interval '3 minutes' ORDER BY seq LIMIT 30", [code]);
    for (const x of r.rows) await tenter(x.id);
  }
  // Une fiche payée en ligne ne redevient jamais « pré-inscrite » à cause d'un écran ouvert avant le paiement
  async function proteger(db, d) {
    if (!d || d.statut === "ins" || !(d.mat || d.code)) return;
    const r = (await db.query("SELECT i.data FROM paiement p JOIN preinscription i ON i.matricule=p.matricule AND i.annee=p.annee WHERE p.matricule=$1 AND p.annee=$2 AND p.etat='payé' LIMIT 1", [d.mat || d.code, d.annee || ""])).rows[0];
    if (!r) return; const o = JSON.parse(r.data); if (o.statut === "ins") for (const k of ["statut", "ins", "recu", "pay", "decision"]) d[k] = o[k];
  }

  // ---------- adresses appelées par le fournisseur et par le navigateur au retour
  const corps = express.urlencoded({ extended: true, limit: "1mb" });
  app.all("/api/paiement/notification/:f", corps, async (req, res) => {
    try {
      if (actif && req.params.f === code) {
        const n = F.notification(req) || {}; let ref = REF.test(String(n.ref || "")) ? String(n.ref) : "";
        if (!ref && n.jeton) { const r = (await pool.query("SELECT id FROM paiement WHERE jeton=$1 AND fournisseur=$2 LIMIT 1", [String(n.jeton), code])).rows[0]; ref = r ? r.id : ""; }
        if (ref) await traiter(ref);
      }
      res.type("text/plain").send("OK");
    } catch (e) { console.error("Notification de paiement : " + e.message); res.status(503).type("text/plain").send("Réessayer"); }
  });
  app.all("/api/paiement/retour", (req, res) => { const ref = String(req.query.ref || ""); res.redirect(303, "/paiement-retour.html" + (REF.test(ref) ? "?ref=" + ref : "")); });
  if (code === "test") app.all("/api/paiement/test", corps, async (req, res) => {
    const ref = String(req.query.ref || ""); if (!REF.test(ref)) return res.status(400).send("Référence invalide");
    if (req.method === "POST") { F.choisir(ref, (req.body || {}).choix === "ok"); return res.redirect(303, "/api/paiement/retour?ref=" + ref); }
    const p = (await pool.query("SELECT montant,operateur,numero FROM paiement WHERE id=$1", [ref])).rows[0]; if (!p) return res.status(404).send("Paiement introuvable");
    const h = s => String(s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    res.send('<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Paiement de test</title><style>body{font:17px/1.5 system-ui,sans-serif;background:#fff6e2;margin:0;display:grid;place-items:center;min-height:100vh}form{background:#fff;padding:28px;border-radius:16px;max-width:380px;margin:16px;text-align:center}b.t{color:#7a4b00}button{width:100%;min-height:50px;margin-top:10px;border-radius:11px;border:1.5px solid #0000c0;font:700 1rem system-ui;background:#fff;color:#0000c0;cursor:pointer}button.o{background:#1f7a4d;border-color:#1f7a4d;color:#fff}</style><form method="post"><b class="t">MODE TEST : aucun argent n\'est débité</b><p>' + h(p.operateur) + " · " + h(p.numero) + "<br><b>" + p.montant.toLocaleString("fr-FR") + ' FCFA</b></p><button class="o" name="choix" value="ok">Simuler un paiement réussi</button><button name="choix" value="non">Simuler un échec</button></form></html>');
  });
  return { infoPublique, montantDe, preparer, payer, etat, liste, traiter, relancer, proteger, REF };
};
