// Rubrique « Modification des données » : ajouter, modifier ou supprimer une ligne d'une table.
// Chaque action et sa trace sont écrites dans la même transaction : l'une n'existe jamais sans l'autre.
// L'auteur vient de la session du serveur, jamais du navigateur. Aucune adresse ne permet de modifier ou d'effacer l'historique.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const KT = ["inscription", "preinscription", "historique_inscription", "historique_preinscription"];
const TABLES = new Set([...KT, "animateur", "formation_continue", "bureau_membre", "sacrement"]);
const LISTE = ["ENFANT", "JEUNE", "ADULTE"];
// colonnes gérées par l'application, jamais modifiables à la main
const FERMEES = new Set(["imp", "kind", "cak", "test", "photo", "pay", "ins", "avant", "hist", "archive", "cree", "modif", "decEntree", "resDate", "resOp", "nivDate", "nivOp", "id", "date", "op", "src", "preCopy", "preArch", "k", "v"]);
const DATES = new Set(["dn", "bdate", "cdate", "comdate", "mdate"]), IDENT = ["nom", "prenom", "dn", "lieu"], TEL = ["c1", "c2", "pc", "mc", "kc", "parc"];
const CLE = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/, INTERDIT = new Set(["constructor", "prototype", "toString", "valueOf", "hasOwnProperty"]);

module.exports = ({ route, pool, tx, upsert, getParam, saveParam, HttpError, needUser, estPrincipal }) => {
  const fail = (m, c = 400) => { throw new HttpError(c, m); };
  // comptes autorisés en plus du compte principal (séparés par des virgules)
  const AUTORISES = new Set(String(process.env.COMPTES_DONNEES === undefined ? "FE" : process.env.COMPTES_DONNEES).split(",").map(x => x.trim().toUpperCase()).filter(Boolean));
  const preparer = () => pool.query(fs.readFileSync(path.join(__dirname, "table.sql"), "utf8"));
  async function peut(db, u) { return !!u && (AUTORISES.has(u.login) || await estPrincipal(db, u)); }
  // l'accès est revérifié dans la base à chaque action : un compte désactivé perd ses droits tout de suite
  async function auteur(db, req) {
    const u = needUser(req); if (!(await peut(db, u))) fail("Vous n'avez pas accès à la modification des données", 403);
    const r = (await db.query("SELECT actif FROM utilisateur WHERE id=$1", [u.login])).rows[0];
    if (!r || r.actif === "0") fail("Ce compte est désactivé", 403);
    return u;
  }
  const txt = v => v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  const sansPhoto = d => { const o = Object.assign({}, d); if (o.photo) o.photo = "(photo)"; return o; };
  const mat = d => txt(d.mat || d.pid || d.code), nomDe = d => (txt(d.nom) + " " + txt(d.prenom)).trim().slice(0, 255);
  const trace = (db, u, action, t, id, d, x = {}) => db.query(
    "INSERT INTO historique_action_table (auteur,nom_auteur,groupe,action,table_modifiee,ligne_id,matricule,personne,annee,colonne,avant,apres,ligne) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
    [u.login, u.nom || null, u.groupe || null, action, t, id, mat(d).slice(0, 255) || null, nomDe(d) || null, txt(d.annee).slice(0, 20) || null, x.colonne || null, x.avant === undefined ? null : x.avant, x.apres === undefined ? null : x.apres, JSON.stringify(x.ligne || sansPhoto(d))]);
  // valeur saisie : même contrôle pour un ajout et pour une modification
  function valeur(t, k, v, ancien) {
    if (!CLE.test(k) || INTERDIT.has(k) || FERMEES.has(k)) fail("La colonne « " + k + " » n'est pas modifiable");
    if (v !== null && typeof v === "object") fail("Valeur invalide");
    v = txt(v).trim(); if (v.length > 2000) fail("Texte trop long");
    if (DATES.has(k) && v) {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v); if (m) v = m[3] + "-" + m[2] + "-" + m[1];
      const j = new Date(v + "T12:00:00Z"); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(j) || j.toISOString().slice(0, 10) !== v) fail("Date invalide : écrivez-la comme 25/12/2015");
    }
    if (k === "annee" && t !== "sacrement") { const m = /^(\d{4})-(\d{4})$/.exec(v); if (!m || +m[2] !== +m[1] + 1) fail("Année invalide : écrivez-la comme 2026-2027"); }
    if (k === "nom") { v = t === "bureau_membre" ? v : v.toUpperCase(); if (!v) fail("Le nom est obligatoire"); }
    if (KT.includes(t) && ["mat", "pid", "code"].includes(k)) { v = v.toUpperCase().replace(/\s+/g, ""); if (!v) fail("Un matricule ou un code ne peut pas être vidé"); }
    if (typeof ancien === "number" && v !== "" && !isNaN(+v)) return +v;
    return v;
  }
  async function ligne(db, t, id) {
    const r = (await db.query(`SELECT data FROM ${t} WHERE id=$1 FOR UPDATE`, [id])).rows[0];
    if (!r) fail("Cette ligne n'existe plus : elle a été supprimée ou déplacée. Rechargez la page.", 409);
    return JSON.parse(r.data);
  }
  const jumelle = t => t === "inscription" ? "preinscription" : t === "preinscription" ? "inscription" : null;
  const interne = (t, d) => t === "sacrement" ? d.v || {} : d;

  async function modifier(db, u, b) {
    const t = b.t, id = String(b.id || ""), k = String(b.champ || ""), D = await ligne(db, t, id), d = interne(t, D);
    if (k === "statut" && KT.includes(t)) fail("Le statut se change par l'inscription, pas dans cette table");
    if (t === "sacrement" && k === "mat") fail("Le matricule de cette table n'est pas modifiable");
    const vieux = d[k], v = valeur(t, k, b.valeur, vieux);
    if (vieux !== null && typeof vieux === "object") fail("Cette colonne n'est pas modifiable");
    if (txt(vieux) !== txt(b.avant)) fail("Cette case a changé entre-temps (« " + txt(vieux) + " »). Rechargez la page avant de la modifier.", 409);
    if (txt(vieux) === txt(v)) return { lignes: [{ t, id, d: D }] };
    const avantLigne = sansPhoto(d), out = { lignes: [] }, impCle = [d.mat || d.pid || "", d.annee || "", d.code || ""].join("|");
    if (KT.includes(t) && ["mat", "annee"].includes(k)) await doublon(db, t, id, Object.assign({}, d, { [k]: v }));
    // d'anciennes corrections enregistrées à part ne doivent pas revenir par-dessus la nouvelle valeur
    if (IDENT.includes(k)) for (const p of new Set([d.mat, d.pid, t === "sacrement" ? id : ""].map(txt).filter(Boolean))) {
      const c = (await db.query("SELECT data FROM correction_identite WHERE id=$1 FOR UPDATE", [p])).rows[0]; if (!c) continue;
      const o = JSON.parse(c.data); if (o.v && o.v[k]) { o.v[k] = ""; await upsert(db, "correction_identite", p, o); (out.corrections = out.corrections || []).push({ id: p, champ: k }); }
    }
    if (t === "historique_inscription" && d.imp) {
      const e = await getParam(db, "impEdits"); if (e && e[impCle] && k in e[impCle]) { delete e[impCle][k]; await saveParam(db, "impEdits", e); out.impEdits = { cle: impCle, champ: k }; }
    }
    d[k] = v; d.modif = new Date().toISOString();
    if (t === "animateur" && (k === "c1" || k === "annee")) d.cak = txt(d.c1).replace(/\D/g, "") + txt(d.annee);
    await upsert(db, t, id, D); out.lignes.push({ t, id, d: D });
    const j = jumelle(t); // une personne inscrite figure aussi, à l'identique, dans PRÉ-INSCRIPTION
    if (j && (await db.query(`SELECT 1 FROM ${j} WHERE id=$1`, [id])).rows.length) await upsert(db, j, id, D);
    await trace(db, u, "MODIFICATION", t, id, d, { colonne: k, avant: txt(vieux), apres: txt(v), ligne: avantLigne });
    return out;
  }
  async function doublon(db, t, id, d) {
    const m = mat(d); if (!m) return;
    for (const x of t === "inscription" || t === "preinscription" ? ["inscription", "preinscription"] : [t])
      if ((await db.query(`SELECT 1 FROM ${x} WHERE matricule=$1 AND annee=$2 AND id<>$3 LIMIT 1`, [m, txt(d.annee), id])).rows.length) fail("Le matricule " + m + " figure déjà dans cette table pour " + txt(d.annee), 409);
  }
  async function ajouter(db, u, b) {
    const t = b.t, src = b.valeurs && typeof b.valeurs === "object" && !Array.isArray(b.valeurs) ? b.valeurs : {}, d = {}, now = new Date().toISOString(), jour = now.slice(0, 10);
    if (Object.keys(src).length > 80) fail("Trop de colonnes");
    for (const [k, v] of Object.entries(src)) if (txt(v).trim() !== "" && !(k === "statut" && KT.includes(t))) d[k] = valeur(t, k, v);
    const manque = [["nom", "Nom"], ...(t === "bureau_membre" ? [["bureau", "Bureau"], ["fonction", "Fonction"]] : [["prenom", "Prénoms"]]), ["annee", "Année"], ...(KT.includes(t) ? [["mat", "Matricule"], ["cat", "Catégorie"], ["niv", "Niveau"]] : t === "animateur" ? [["code", "Code"], ["c1", "Contact 1"]] : [])].filter(([k]) => !d[k]).map(x => x[1]);
    if (manque.length) fail("Champs obligatoires : " + manque.join(", "));
    if (KT.includes(t) && !LISTE.includes(d.cat)) fail("Catégorie invalide");
    for (const k of TEL) if (d[k] && d[k].replace(/\D/g, "").length !== 10) fail("Un contact doit comporter exactement 10 chiffres");
    let id = Date.now().toString(36) + crypto.randomBytes(5).toString("hex"), D = d;
    if (KT.includes(t)) {
      d.pid = d.pid || d.mat; d.code = d.code || d.mat; await doublon(db, t, id, d);
      d.statut = t === "inscription" || t === "historique_inscription" ? "ins" : "pre"; d.cree = now;
      if (d.statut === "ins") d.ins = { type: "", ant: "", date: jour, op: u.login };
      if (t.startsWith("historique")) d.archive = jour;
    } else if (t === "animateur") {
      if ((await db.query("SELECT 1 FROM animateur WHERE code=$1 AND annee=$2 LIMIT 1", [d.code, d.annee])).rows.length) fail("Le code " + d.code + " figure déjà dans cette table pour " + d.annee, 409);
      Object.assign(d, { kind: "anim", statut: "ins", pid: d.pid || d.code, cak: d.c1.replace(/\D/g, "") + d.annee, cree: now, ins: { date: jour, op: u.login } });
    } else if (t === "sacrement") {
      id = txt(d.mat).toUpperCase().replace(/\s+/g, "") || "SAC-" + Date.now().toString(36).toUpperCase(); if (id.length > 120) fail("Matricule trop long");
      if ((await db.query("SELECT 1 FROM sacrement WHERE id=$1", [id])).rows.length) fail("Le matricule " + id + " figure déjà dans cette table", 409);
      Object.assign(d, { mat: d.mat ? id : "", op: u.login, modif: now }); D = { k: id, v: d };
    } else Object.assign(d, { id: (t === "bureau_membre" ? "BU" : "FC") + Date.now().toString(36).toUpperCase(), date: jour, op: u.login });
    if (t !== "sacrement") d._id = id;
    await upsert(db, t, id, D, true); if (t === "inscription") await upsert(db, "preinscription", id, D, true);
    await trace(db, u, "AJOUT", t, id, d, { apres: "Ligne ajoutée" });
    return { lignes: [{ t, id, d: D }] };
  }
  async function supprimer(db, u, b) {
    const t = b.t, id = String(b.id || ""), D = await ligne(db, t, id), d = interne(t, D);
    await db.query(`DELETE FROM ${t} WHERE id=$1`, [id]); const j = jumelle(t); if (j) await db.query(`DELETE FROM ${j} WHERE id=$1`, [id]);
    await trace(db, u, "SUPPRESSION", t, id, d, { avant: "Ligne supprimée", ligne: d }); // copie complète, photo comprise
    return { supprimees: [{ t, id }] };
  }
  const ACTIONS = { modifier, ajouter, supprimer };
  route("donnees", async (req, res) => {
    if (req.method === "POST") {
      const b = req.body || {}, f = Object.prototype.hasOwnProperty.call(ACTIONS, b.action) && ACTIONS[b.action]; if (!f) fail("Action inconnue");
      if (!TABLES.has(b.t)) fail("Table inconnue");
      const r = await tx(async db => f(db, await auteur(db, req), b)); return res.json(Object.assign({ ok: true }, r));
    }
    // lecture de l'historique : compte principal seulement
    const u = needUser(req); if (!(await estPrincipal(pool, u))) fail("Réservé au compte principal", 403);
    const q = req.query, w = [], a = [], N = 50, page = Math.min(Math.max(0, parseInt(q.page, 10) || 0), 1e6);
    if (q.ligne) { const r = (await pool.query("SELECT ligne FROM historique_action_table WHERE id=$1", [parseInt(q.ligne, 10) || 0])).rows[0]; return res.json({ ok: true, ligne: r ? JSON.parse(r.ligne || "{}") : null }); }
    if (q.action) { a.push(String(q.action)); w.push("action=$" + a.length); }
    if (q.table) { a.push(String(q.table)); w.push("table_modifiee=$" + a.length); }
    if (q.q) { a.push("%" + String(q.q).slice(0, 100).replace(/[\\%_]/g, "\\$&") + "%"); w.push("concat_ws(' ',auteur,nom_auteur,matricule,personne,annee,colonne,avant,apres) ILIKE $" + a.length); }
    const W = w.length ? " WHERE " + w.join(" AND ") : "";
    const total = +(await pool.query("SELECT count(*) AS n FROM historique_action_table" + W, a)).rows[0].n;
    const L = (await pool.query("SELECT id,to_char(date_action AT TIME ZONE 'Africa/Abidjan','DD/MM/YYYY HH24:MI:SS') AS quand,auteur,nom_auteur,groupe,action,table_modifiee,matricule,personne,annee,colonne,avant,apres FROM historique_action_table" + W + ` ORDER BY id DESC LIMIT ${N} OFFSET ${page * N}`, a)).rows;
    res.json({ ok: true, total, page, parPage: N, lignes: L });
  });
  return { preparer, peut };
};
