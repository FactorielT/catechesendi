// ============================================================
//  CATECHESENDI — serveur Node.js (Express) + PostgreSQL
//  Sert le site et l'application (dossier public/) et l'API (/api/...)
// ============================================================
"use strict";
require("dotenv").config();
const path = require("path");
const express = require("express");
const session = require("express-session");
const PgStore = require("connect-pg-simple")(session);
const compression = require("compression");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const TABLES = require("./tables");

const CATE = ["inscription", "preinscription", "historique_inscription", "historique_preinscription"];
const PUB = new Set(["inscription", "preinscription", "animateur", "historique_operation", "correction_identite"]);
const pool = new Pool({
  host: process.env.PGHOST || "localhost", port: +(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || "catechesendi", user: process.env.PGUSER, password: process.env.PGPASSWORD,
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined, max: 10
});
const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
app.use(compression());
app.use(express.json({ limit: "25mb" }));
app.use(session({
  store: new PgStore({ pool, tableName: "session", createTableIfMissing: true }),
  name: "KTNDI", secret: process.env.SESSION_SECRET || "a-changer-dans-le-fichier-.env",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", maxAge: 12 * 3600 * 1000 }
}));

// ---------- outils
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (msg, code = 400) => { throw new HttpError(code, msg); };
const userOf = req => (req.session && req.session.ktUser) || null;
const isSA = u => !!u && u.groupe === "SuperAdmin";
const needUser = req => { const u = userOf(req); if (!u) fail("Connexion requise", 401); return u; };
// ---------- compte principal : seul à pouvoir gérer année, paiements, matricules, importation, historique des opérations, comptes, archives et modification des données
const PRINCIPAL = String(process.env.COMPTE_PRINCIPAL || "FACTORIEL").trim().toUpperCase();
async function estPrincipal(db, u) {
  if (!isSA(u)) return false;
  if (u.login === PRINCIPAL) return true;
  // première installation : tant que le compte principal n'existe pas, un SuperAdmin peut le créer
  return !(await db.query("SELECT 1 FROM utilisateur WHERE id=$1", [PRINCIPAL])).rows.length;
}
const CFG_PRINC = ["frais", "mode", "ops", "montant", "mat", "histSeeded", "saDefDel"];
const T_PRINC = new Set(["annee_catechetique", "archivage", "historique_inscription", "historique_preinscription"]);
const DEL_PRINC = new Set(["inscription", "preinscription", "animateur", "sacrement", "historique_operation"]);
const enc = v => JSON.stringify(v === undefined ? null : v);
// Valeur d'une colonne lisible : 'a|b' = première valeur non vide, 'v.x' = imbriqué, '#x' = chiffres, '@x' = texte long
function jget(d, p) {
  let digits = false, long = false;
  if (p[0] === "#") { digits = true; p = p.slice(1); }
  if (p[0] === "@") { long = true; p = p.slice(1); }
  for (const alt of p.split("|")) {
    let cur = d;
    for (const k of alt.split(".")) { if (cur && typeof cur === "object" && k in cur) cur = cur[k]; else { cur = null; break; } }
    if (cur === null || cur === undefined || cur === "") continue;
    if (typeof cur === "boolean") cur = cur ? "1" : "0";
    if (typeof cur === "object") cur = JSON.stringify(cur);
    let s = String(cur);
    if (digits) s = s.replace(/\D+/g, "");
    return long ? s : s.slice(0, 255);
  }
  return null;
}
// Majuscules sans accents ni ponctuation (comparaisons nom / prénoms)
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
// Prénoms séparés (sans accents ni apostrophes) : même règle que dans les pages
const preToks = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/['’`]/g, "").split(/[^A-Z0-9]+/).filter(x => x.length > 1);
// Règle des prénoms : 1 ou 2 prénoms enregistrés -> au moins 1 exact ; 3 et plus -> au moins 2 exacts (accents, majuscules et ordre ignorés, un prénom composé compte pour un)
const preOk = (base, saisi) => {
  const S = new Set(preToks(saisi)), L = [...new Set(String(base || "").split(/\s+/).map(x => preToks(x).join(" ")).filter(Boolean))];
  return L.filter(x => x.split(" ").every(y => S.has(y))).length >= (L.length > 2 ? 2 : 1);
};
// Informations personnelles modifiables par la famille ; ainsi que le jour de cours ; tout le reste (catégorie, niveau, année, matricule, paiement, statut…) est protégé
const PERSO = ["jour", "civ", "nom", "prenom", "dn", "lieu", "c1", "c2", "prof", "hab", "sm", "pn", "pp", "po", "pprof", "prel", "pc", "mn", "mp", "mo", "mprof", "mrel", "mc", "kn", "kp", "kc", "kl", "bap", "bnum", "bdate", "blieu", "parr", "parn", "parc"];
const JOURS = ["Mercredi 15H", "Mercredi 19H", "Samedi 10H", "Samedi 15H", "Samedi 17H", "Dimanche 8H", "Dimanche 9H"]; // même liste que dans les pages
const PERSO_TEL = { c1: "Contact 1", c2: "Contact 2", pc: "Contact père", mc: "Contact mère", kc: "Contact du correspondant", parc: "Contact parrain" };
const q = n => '"' + n + '"';
async function upsert(db, t, id, d, insertOnly = false) {
  const names = ["id"], vals = [id];
  for (const [c, p] of Object.entries(TABLES[t])) { names.push(c); vals.push(jget(d, p)); }
  if (t === "utilisateur") {
    const pw = String(d.mdp || ""); d = Object.assign({}, d); delete d.mdp;
    if (pw) { names.push("mot_de_passe_hash"); vals.push(await bcrypt.hash(pw, 10)); }
  }
  names.push("data"); vals.push(enc(d));
  const ph = names.map((_, i) => "$" + (i + 1)).join(",");
  const sql = insertOnly
    ? `INSERT INTO ${t} (${names.map(q).join(",")}) VALUES (${ph}) ON CONFLICT (id) DO NOTHING`
    : `INSERT INTO ${t} (${names.map(q).join(",")}) VALUES (${ph}) ON CONFLICT (id) DO UPDATE SET maj=CURRENT_TIMESTAMP,` +
      names.filter(n => n !== "id").map(n => `${q(n)}=EXCLUDED.${q(n)}`).join(",");
  await db.query(sql, vals);
}
async function getParam(db, k) {
  const r = await db.query("SELECT valeur FROM parametres WHERE cle=$1", [k]);
  if (!r.rows.length) return null;
  try { const j = JSON.parse(r.rows[0].valeur); return j && "v" in j ? j.v : null; } catch (e) { return null; }
}
async function saveParam(db, k, v) {
  if (k === "cfg" && v && typeof v === "object") { // les compteurs de matricules ne reculent jamais
    const old = await getParam(db, "cfg");
    if (old && typeof old === "object") {
      if (!v.mat || typeof v.mat !== "object") v.mat = {};
      v.mat.next = Math.max(+((old.mat || {}).next) || 1, +v.mat.next || 1, 1);
      v.anNext = Math.max(+old.anNext || 1, +v.anNext || 1, 1);
    }
  }
  await db.query("INSERT INTO parametres (cle,valeur) VALUES ($1,$2) ON CONFLICT (cle) DO UPDATE SET valeur=EXCLUDED.valeur, maj=CURRENT_TIMESTAMP", [k, enc({ v })]);
}
const rawRows = async (db, sql, args = []) => (await db.query(sql, args)).rows.map(r => r.data);
const list = a => "[" + a.join(",") + "]";
// Correction d'identité d'un ancien : appliquée à toutes ses fiches
async function applyFix(db, pid, fx) {
  if (!fx || typeof fx !== "object") return;
  const F = ["nom", "prenom", "dn", "lieu"];
  for (const t of CATE) {
    const r = await db.query(`SELECT id,data FROM ${t} WHERE matricule=$1`, [pid]);
    for (const row of r.rows) { let d; try { d = JSON.parse(row.data); } catch (e) { continue; } F.forEach(k => { if (fx[k]) d[k] = String(fx[k]); }); await upsert(db, t, row.id, d); }
  }
  const s = await db.query("SELECT id,data FROM sacrement WHERE id=$1", [pid]);
  if (s.rows.length) { let d; try { d = JSON.parse(s.rows[0].data); } catch (e) { d = null; } if (d && d.v) { F.forEach(k => { if (fx[k]) d.v[k] = String(fx[k]); }); await upsert(db, "sacrement", s.rows[0].id, d); } }
}
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query("BEGIN"); const r = await fn(c); await c.query("COMMIT"); return r; }
  catch (e) { try { await c.query("ROLLBACK"); } catch (x) {} throw e; }
  finally { c.release(); }
}
const route = (name, handler) => app.all(["/api/" + name, "/api/" + name + ".php"], (req, res) => {
  res.set("Cache-Control", "no-store");
  Promise.resolve(handler(req, res)).catch(e => {
    if (e instanceof HttpError) return res.status(e.code).json({ ok: false, error: e.message });
    console.error(e); res.status(500).json({ ok: false, error: "Erreur serveur : " + e.message });
  });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PAIE = require("./paiement")({ app, pool, tx, upsert, getParam, HttpError });
const DONNEES = require("./donnees")({ route, pool, tx, upsert, getParam, saveParam, HttpError, needUser, estPrincipal });
// ---------- preuve d'identité exigée des visiteurs avant de lire ou de modifier un dossier existant
const ISO = /^\d{4}-\d{2}-\d{2}$/, DOSSIER = ["historique_inscription", "inscription", "preinscription"];
async function dossier(db, mat, sauf = "") {
  let out = [];
  if (mat) for (const t of DOSSIER) out = out.concat((await db.query(`SELECT nom,prenoms,date_naissance,lieu_naissance,annee FROM ${t} WHERE matricule=$1 AND id<>$2`, [mat, t === "preinscription" ? sauf : ""])).rows);
  return out;
}
const sansDate = rows => rows.length > 0 && !rows.some(r => ISO.test(r.date_naissance || ""));
// La date de naissance enregistrée ; à défaut de toute date dans le dossier (anciens imports), le nom exact et les prénoms
function prouve(rows, p) {
  if (!rows.length || !p) return false;
  if (!sansDate(rows)) return ISO.test(p.dn || "") && rows.some(r => r.date_naissance === p.dn);
  return !!norm(p.nom) && rows.some(r => norm(r.nom) === norm(p.nom) && preOk(r.prenoms, p.pre));
}
// Essais répétés sur un même matricule : 10 erreurs au maximum par quart d'heure
const ESSAIS = new Map(), QUART = 15 * 60000;
function frein(req, mat) {
  const k = req.ip + "|" + mat, now = Date.now(); if (ESSAIS.size > 5000) for (const [c, v] of ESSAIS) if (now - v.t > QUART) ESSAIS.delete(c);
  let e = ESSAIS.get(k); if (!e || now - e.t > QUART) { e = { n: 0, t: now }; ESSAIS.set(k, e); }
  if (e.n >= 10) fail("Trop d'essais pour ce matricule. Réessayez dans 15 minutes, ou contactez le bureau de la catéchèse.", 429);
  return async () => { e.n++; await sleep(800); };
}
// Visiteur du site : une pré-inscription n'est jamais « inscrite » ni « payée » par le navigateur ; le montant vient des paramètres
function assainir(d, cfg) {
  d.statut = "pre"; delete d.ins; delete d.recu;
  const p = d.pay && typeof d.pay === "object" ? d.pay : {}, mobile = p.mode === "mobile" && cfg && cfg.mode === "mobile" && PAIE.infoPublique().actif;
  d.pay = { mode: mobile ? "mobile" : "paroisse", montant: PAIE.montantDe(cfg, d.cat), st: mobile ? "en attente" : "à régler" };
}

// ---------- connexion / session
route("auth", async (req, res) => {
  const a = req.query.action || "";
  if (a === "session") { const u = userOf(req); return res.json(u ? { ok: true, user: u } : { ok: false }); }
  if (a === "logout") { return req.session.destroy(() => res.json({ ok: true })); }
  if (a === "login" && req.method === "POST") {
    const login = String((req.body || {}).login || "").trim().toUpperCase(), pw = String((req.body || {}).password || "");
    if (!login || !pw) fail("Saisissez votre login et votre mot de passe.");
    const r = await pool.query("SELECT id,mot_de_passe_hash,actif,data FROM utilisateur WHERE id=$1", [login]);
    const row = r.rows[0]; let d = null; try { d = row ? JSON.parse(row.data) : null; } catch (e) {}
    const ok = row && d && d.actif !== false && row.actif !== "0" && row.mot_de_passe_hash && await bcrypt.compare(pw, row.mot_de_passe_hash.replace(/^\$2y\$/, "$2b$"));
    if (!ok) { await sleep(800); fail("Login ou mot de passe incorrect, ou compte inactif.", 401); }
    const user = { login: row.id, nom: String(d.nom || ""), groupe: String(d.groupe || "Opérateur(trice)"), cat: String(d.cat || ""), niv: String(d.niv || ""), chg: !!d.chg };
    return req.session.regenerate(err => { if (err) return res.status(500).json({ ok: false, error: "Session impossible" }); req.session.ktUser = user; res.json({ ok: true, user }); });
  }
  fail("Action inconnue");
});
// ---------- chargement complet (application de gestion)
route("state", async (req, res) => {
  const u = needUser(req), princ = await estPrincipal(pool, u); const parts = [];
  for (const t of Object.keys(TABLES)) {
    let rows;
    if (t === "utilisateur") {
      rows = (await pool.query("SELECT id,data FROM utilisateur ORDER BY seq")).rows
        .filter(r => princ || r.id === u.login).map(r => { const d = JSON.parse(r.data); delete d.mdp; return JSON.stringify(d); });
    } else if (t === "historique_operation" && !princ) rows = [];
    else rows = await rawRows(pool, `SELECT data FROM ${t} ORDER BY seq ${t === "historique_operation" ? "DESC" : "ASC"}`);
    parts.push(JSON.stringify(t) + ":" + list(rows));
  }
  const pr = (await pool.query("SELECT cle,valeur FROM parametres")).rows.map(r => { let v = null; try { const j = JSON.parse(r.valeur); v = j && "v" in j ? j.v : null; } catch (e) {} return JSON.stringify(r.cle) + ":" + enc(v); });
  res.type("application/json").send('{"ok":true,"tables":{' + parts.join(",") + '},"params":{' + pr.join(",") + '},"paiement":' + enc(PAIE.infoPublique()) + ',"user":' + enc(Object.assign({}, u, { principal: princ, donnees: await DONNEES.peut(pool, u) })) + "}");
});
// ---------- enregistrement des modifications
route("sync", async (req, res) => {
  if (req.method !== "POST") fail("Méthode non autorisée", 405);
  const u = userOf(req), ch = (req.body || {}).changes;
  if (!Array.isArray(ch) || ch.length > 1000) fail("Requête invalide");
  let n = 0, skip = 0;
  await tx(async db => {
    const princ = u ? await estPrincipal(db, u) : false;
    const fix = {}; let cfgPub, curPub; const avant = {};
    if (!u) for (const c of ch) if (c && c.t === "correction_identite" && c.d && c.d.v && c.d.v.avant) { const a = c.d.v.avant; avant[String(c.id || "")] = { dn: String(a.dn || ""), nom: String(a.nom || ""), pre: String(a.prenom || "") }; }
    // la preuve est jugée sur le dossier tel qu'il était avant cet envoi
    const prouves = {}; for (const id of Object.keys(avant)) { const rows = await dossier(db, id); if (prouve(rows, avant[id])) prouves[id] = rows; }
    for (const c of ch) {
      const t = String(c.t || ""), id = String(c.id || ""), op = c.op === "del" ? "del" : "up", d = c.d;
      if (!id || id.length > 120) { skip++; continue; }
      if (t === "parametres") {
        if (!u || !/^[a-zA-Z]{1,40}$/.test(id)) { skip++; continue; }
        if (!princ) { // les autres comptes gardent la liste des professions et les signataires ; le reste vient toujours de la base
          if (id !== "cfg" || op === "del" || !d || !d.v || typeof d.v !== "object") { skip++; continue; }
          const old = (await getParam(db, "cfg")) || {}; for (const k of CFG_PRINC) { if (k in old) d.v[k] = old[k]; else delete d.v[k]; }
        }
        if (op === "del") await db.query("DELETE FROM parametres WHERE cle=$1", [id]); else await saveParam(db, id, d && typeof d === "object" ? d.v : null);
        n++; continue;
      }
      if (!TABLES[t]) { skip++; continue; }
      if (!u) { // visiteur du site : ajouts seulement
        if (!PUB.has(t) || op !== "up" || !d || typeof d !== "object") { skip++; continue; }
        if (t === "inscription") { skip++; continue; } // l'inscription est validée par le bureau ou par un paiement confirmé
        if (t === "preinscription") { 
          if (cfgPub === undefined) { cfgPub = await getParam(db, "cfg"); curPub = String((await getParam(db, "cur")) || ""); }
          if (!curPub) fail("Aucune année catéchétique ouverte.");
          assainir(d, cfgPub); d.annee = curPub;
          let connu = false; // un nouveau commence en 1ère année ; seule l'équipe, connectée, peut choisir un autre niveau
          // matricule déjà connu : la personne doit prouver qu'il s'agit bien de son dossier
          for (const m of new Set([d.mat, d.pid, d.code].map(x => String(x || "")).filter(Boolean))) {
            const rows = await dossier(db, m, id); if (!rows.length) continue; connu = true;
            if (!prouve(rows, avant[m]) && !prouve(rows, { dn: d.dn, nom: d.nom, pre: d.prenom })) fail("Identité non vérifiée pour le matricule " + m, 403);
            if ((await db.query("SELECT 1 FROM preinscription WHERE matricule=$1 AND annee=$2 AND id<>$3 LIMIT 1", [m, curPub, id])).rows.length) fail("Le matricule " + m + " est déjà pré-inscrit pour " + curPub, 409);
          }
          if (!connu) { d.niv = "1ÈRE ANNÉE"; delete d.ancien; }
        }
        if (t === "correction_identite") { // refusée sans la date de naissance enregistrée (ou nom et prénoms si aucune date)
          const rows = prouves[id], v = d.v && typeof d.v === "object" ? d.v : {};
          if (!rows) { skip++; continue; }
          const old = rows.slice().sort((x, y) => String(y.annee || "").localeCompare(String(x.annee || "")))[0], fx = { date: new Date().toISOString().slice(0, 10), op: "SITE INTERNET", avant: { nom: old.nom || "", prenom: old.prenoms || "", dn: old.date_naissance || "", lieu: old.lieu_naissance || "" } };
          for (const k of ["nom", "prenom", "lieu"]) fx[k] = String(v[k] || "").trim().slice(0, 255);
          fx.dn = ISO.test(v.dn || "") ? v.dn : "";
          await upsert(db, t, id, { k: id, v: fx }); fix[id] = fx;
          const h = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
          await upsert(db, "historique_operation", h, { _id: h, t: new Date().toLocaleString("fr-FR", { timeZone: "Africa/Abidjan" }), u: "Site internet", a: "Correction d'identité par la famille. Avant : " + [fx.avant.nom, fx.avant.prenom, fx.avant.dn, fx.avant.lieu].join(" / "), c: id });
        } else await upsert(db, t, id, d, true);
        n++; continue;
      }
      if (!princ && (T_PRINC.has(t) || (op === "del" && DEL_PRINC.has(t)))) { skip++; continue; }
      if (!princ && t === "historique_operation") { if (d && typeof d === "object") { await upsert(db, t, id, d, true); n++; } else skip++; continue; }
      if (t === "utilisateur" && !princ) { // un utilisateur ne peut que changer son propre mot de passe
        if (op !== "up" || id !== u.login || !d || !d.mdp) { skip++; continue; }
        await db.query("UPDATE utilisateur SET mot_de_passe_hash=$1 WHERE id=$2", [await bcrypt.hash(String(d.mdp), 10), id]); n++; continue;
      }
      if (op === "del") { if (t === "utilisateur" && (id === u.login || id === PRINCIPAL)) { skip++; continue; } await db.query(`DELETE FROM ${t} WHERE id=$1`, [id]); }
      else { if (!d || typeof d !== "object") { skip++; continue; } if (t === "preinscription") await PAIE.proteger(db, d); if (t === "utilisateur" && id === PRINCIPAL) { d.groupe = "SuperAdmin"; d.actif = true; } await upsert(db, t, id, d); if (t === "correction_identite") fix[id] = d.v; }
      n++;
    }
    for (const [pid, fx] of Object.entries(fix)) await applyFix(db, pid, fx);
  });
  res.json({ ok: true, n, skip });
});
// ---------- accès public (site internet)
route("public", async (req, res) => {
  const a = req.query.action || "", b = req.body || {}, cur = String((await getParam(pool, "cur")) || "");
  if (a === "config") {
    const comp = await rawRows(pool, "SELECT data FROM compilation ORDER BY seq"), years = await rawRows(pool, "SELECT data FROM annee_catechetique ORDER BY seq");
    const p = { cfg: await getParam(pool, "cfg"), cur: cur || null, ktsite: await getParam(pool, "ktsite") };
    return res.type("application/json").send('{"ok":true,"tables":{"compilation":' + list(comp) + ',"annee_catechetique":' + list(years) + '},"paiement":' + enc(PAIE.infoPublique()) + ',"params":' + enc(p) + "}");
  }
  if (a === "anciens") { // matricule exact, ou nom + date + lieu de naissance exacts et prénoms (règle preOk)
    const qq = String(b.q || "").trim(), dn = String(b.dn || "").trim(), N = norm(b.nom), L = norm(b.lieu), P = preToks(b.pre);
    const keys = new Set();
    if (qq) { // matricule seul : rien n'est renvoyé, pas même son existence
      const verrou = o => res.json(Object.assign({ ok: true, verrou: true, hist: [], encours: [] }, o || {}));
      if (!dn && !N) return verrou();
      const rate = frein(req, qq);
      for (const t of ["historique_inscription", "inscription", "preinscription"]) (await pool.query(`SELECT DISTINCT matricule FROM ${t} WHERE matricule=$1 OR code=$1 LIMIT 20`, [qq])).rows.forEach(r => r.matricule && keys.add(r.matricule));
      let vide = false;
      for (const m of [...keys]) { const rows = await dossier(pool, m); if (!prouve(rows, { dn, nom: b.nom, pre: b.pre })) { keys.delete(m); if (sansDate(rows)) vide = true; } }
      if (!keys.size) { if (vide && !N) return verrou({ sansDate: true }); await rate(); return verrou(vide ? { sansDate: true } : {}); }
    } else {
      if (!N || !P.length || !L || !/^\d{4}-\d{2}-\d{2}$/.test(dn)) fail("Nom, prénoms, date et lieu de naissance obligatoires");
      for (const t of ["historique_inscription", "inscription", "preinscription"]) (await pool.query(`SELECT matricule,nom,prenoms,lieu_naissance FROM ${t} WHERE date_naissance=$1`, [dn])).rows.forEach(r => {
        if (r.matricule && norm(r.nom) === N && norm(r.lieu_naissance) === L && preOk(r.prenoms, b.pre)) keys.add(r.matricule);
      });
    }
    const K = [...keys].slice(0, 20); if (!K.length) return res.json({ ok: true, hist: [], encours: [] });
    const hist = (await rawRows(pool, "SELECT data FROM historique_inscription WHERE matricule = ANY($1)", [K])).concat(await rawRows(pool, "SELECT data FROM inscription WHERE matricule = ANY($1) AND (annee IS NULL OR annee<>$2)", [K, cur]));
    const enc2 = (await rawRows(pool, "SELECT data FROM inscription WHERE matricule = ANY($1) AND annee=$2", [K, cur])).concat(await rawRows(pool, "SELECT data FROM preinscription WHERE matricule = ANY($1) AND annee=$2", [K, cur]));
    return res.type("application/json").send('{"ok":true,"hist":' + list(hist) + ',"encours":' + list(enc2) + "}");
  }
  if (a === "payer") { if (req.method !== "POST") fail("Méthode non autorisée", 405); return res.json(Object.assign({ ok: true }, await PAIE.payer(req, b, cur))); }
  if (a === "paiement") return res.json(Object.assign({ ok: true }, await PAIE.etat(b)));
  if (a === "verif") { // vérification de l'inscription de l'année en cours (date de naissance toujours exigée)
    const mat = String(b.mat || "").trim().toUpperCase(), dn = String(b.dn || "").trim(), N = norm(b.nom), L = norm(b.lieu);
    if (!cur) fail("Aucune année catéchétique ouverte.");
    if (mat ? (!ISO.test(dn) && !N) : (!ISO.test(dn) || !N || !L || !preToks(b.pre).length)) fail("Matricule et date de naissance, ou nom, prénoms, date et lieu de naissance obligatoires");
    const vus = new Map(), rate = mat ? frein(req, mat) : () => sleep(800); let vide = false;
    for (const t of ["inscription", "historique_inscription", "preinscription"]) for (const r of (await pool.query(`SELECT matricule,code,nom,prenoms,lieu_naissance,data FROM ${t} WHERE annee=$1 AND ` + (mat ? "(matricule=$2 OR code=$2)" : "date_naissance=$2"), [cur, mat || dn])).rows) {
      if (mat) { const rows = await dossier(pool, r.matricule); if (!prouve(rows, { dn, nom: b.nom, pre: b.pre })) { if (sansDate(rows)) vide = true; continue; } }
      else if (!(norm(r.nom) === N && norm(r.lieu_naissance) === L && preOk(r.prenoms, b.pre))) continue;
      const k = r.matricule || r.code; if (vus.has(k)) continue;
      let d; try { d = JSON.parse(r.data); } catch (e) { continue; }
      if (t === "preinscription") { const p = { statut: "pre" }; for (const c of ["nom", "prenom", "mat", "pid", "code", "annee", "cat", "niv", "jour"]) p[c] = d[c]; d = p; } else d.statut = "ins";
      vus.set(k, d);
    }
    if (!vus.size) { if (vide && !N) return res.json({ ok: true, res: [], sansDate: true }); await rate(); }
    return res.json({ ok: true, sansDate: vide && !vus.size, res: [...vus.values()].slice(0, 5) });
  }
  if (a === "maj") { // ancien déjà pré-inscrit : correction des informations personnelles par la famille (matricule + date de naissance)
    if (req.method !== "POST") fail("Méthode non autorisée", 405);
    const mat = String(b.mat || "").trim(), dn = String(b.dn || "").trim(), src = b.d;
    if (!cur) fail("Aucune année catéchétique ouverte.");
    if (!mat || !src || typeof src !== "object") fail("Requête invalide");
    const rate = frein(req, mat); if (!prouve(await dossier(pool, mat), { dn, nom: b.nom, pre: b.pre })) { await rate(); fail("Fiche introuvable pour ce matricule et cette date de naissance.", 404); }
    const n = {};
    for (const k of PERSO) if (k in src) n[k] = String(src[k] == null ? "" : src[k]).trim().slice(0, 255);
    if (n.nom) n.nom = n.nom.toUpperCase();
    if ("photo" in src) { const p = String(src.photo || ""); if (p && (p.length > 600000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p))) fail("Photo invalide ou trop lourde"); n.photo = p; }
    for (const [k, l] of [["civ", "Civilité"], ["nom", "Nom"], ["prenom", "Prénoms"], ["dn", "Date de naissance"], ["c1", "Contact 1"]]) if (!n[k]) fail("Champ obligatoire : " + l);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n.dn)) fail("Date de naissance invalide");
    for (const k of Object.keys(PERSO_TEL)) if (n[k] && n[k].replace(/\D/g, "").length !== 10) fail("Le contact doit comporter exactement 10 chiffres : " + PERSO_TEL[k]);
    const fiche = await tx(async db => {
      let out = null, old = null;
      for (const t of ["preinscription", "inscription"]) for (const row of (await db.query(`SELECT id,data FROM ${t} WHERE matricule=$1 AND annee=$2 FOR UPDATE`, [mat, cur])).rows) {
        const d = JSON.parse(row.data);
        if (!old) old = { nom: d.nom, prenom: d.prenom, dn: d.dn, lieu: d.lieu };
        if (n.jour && !JOURS.includes(n.jour) && n.jour !== d.jour) fail("Jour de cours inconnu");
        Object.assign(d, n); d.modif = new Date().toISOString(); d.modifPar = "SITE INTERNET";
        await upsert(db, t, row.id, d); out = d;
      }
      if (!out) return null;
      const F4 = ["nom", "prenom", "dn", "lieu"], ch = F4.filter(k => n[k] && norm(n[k]) !== norm(old[k])), quand = new Date();
      if (ch.length) {
        const fx = { date: quand.toISOString().slice(0, 10), op: "SITE INTERNET", avant: {} };
        F4.forEach(k => { fx[k] = String(n[k] || "").toUpperCase(); fx.avant[k] = old[k] || ""; });
        await upsert(db, "correction_identite", mat, { k: mat, v: fx }); await applyFix(db, mat, fx);
      }
      const hid = quand.getTime().toString(36) + Math.random().toString(36).slice(2, 10);
      await upsert(db, "historique_operation", hid, { _id: hid, t: quand.toLocaleString("fr-FR"), u: "Site internet", a: "Modification des informations personnelles (duplicata)" + (ch.length ? " — identité : " + ch.join(", ") : ""), c: mat });
      return out;
    });
    if (!fiche) fail("Aucune pré-inscription pour " + cur + " avec ce matricule.", 404);
    const rep = { modif: fiche.modif }; Object.keys(n).forEach(k => { rep[k] = fiche[k]; });
    return res.json({ ok: true, fiche: rep });
  }
  if (a === "animateurs") { // contact (8 derniers chiffres) ou code animateur
    const qq = String(b.q || "").trim(), dg = qq.replace(/\D+/g, ""); let codes = [];
    if (dg.length >= 8) codes = (await pool.query("SELECT DISTINCT code FROM animateur WHERE contact1 LIKE $1 LIMIT 20", ["%" + dg.slice(-8)])).rows.map(r => r.code);
    if (!codes.length && qq) codes = (await pool.query("SELECT DISTINCT code FROM animateur WHERE code=$1 LIMIT 5", [qq.toUpperCase()])).rows.map(r => r.code);
    codes = codes.filter(Boolean); if (!codes.length) return res.json({ ok: true, anim: [] });
    return res.type("application/json").send('{"ok":true,"anim":' + list(await rawRows(pool, "SELECT data FROM animateur WHERE code = ANY($1)", [codes])) + "}");
  }
  if (a === "resultat") { // matricule, ou nom + prénoms + date de naissance (le lieu est vérifié par la page)
    const y = String(b.y || "").trim(), m = String(b.m || "").trim().toUpperCase(); if (!/^\d{4}-\d{4}$/.test(y)) fail("Année invalide");
    let raw = [];
    for (const t of ["inscription", "historique_inscription"]) {
      if (m) raw = raw.concat(await rawRows(pool, `SELECT data FROM ${t} WHERE annee=$1 AND (matricule=$2 OR code=$2) LIMIT 5`, [y, m]));
      else {
        const dn = String(b.dn || "").trim(), N = norm(b.nom), P = norm(b.pre);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dn) || !N || !P) continue;
        (await pool.query(`SELECT data,nom,prenoms FROM ${t} WHERE annee=$1 AND date_naissance=$2`, [y, dn])).rows.forEach(r => { if (norm(r.nom) === N && norm(r.prenoms) === P) raw.push(r.data); });
      }
    }
    // le résultat ne demande ni contacts, ni parents, ni photo : ils ne quittent pas le serveur
    const cache = PERSO.filter(k => !["civ", "nom", "prenom"].includes(k) && (m || !["dn", "lieu"].includes(k))).concat(["photo", "pay"]);
    raw = raw.slice(0, 10).map(j => { try { const d = JSON.parse(j); for (const k of cache) delete d[k]; return JSON.stringify(d); } catch (e) { return "null"; } }).filter(j => j !== "null");
    const keys = raw.map(j => { try { const d = JSON.parse(j); const k = d.mat || d.pid || d.code || ""; return k ? y + "|" + k : null; } catch (e) { return null; } }).filter(Boolean);
    const rs = keys.length ? await rawRows(pool, "SELECT data FROM resultat WHERE id = ANY($1)", [keys]) : [];
    return res.type("application/json").send('{"ok":true,"recs":' + list(raw) + ',"res":' + list(rs) + "}");
  }
  fail("Action inconnue");
});
// ---------- attribution d'un matricule / code animateur sans doublon
route("alloc", async (req, res) => {
  if (req.method !== "POST") fail("Méthode non autorisée", 405);
  const b = req.body || {}, kind = b.kind || "mat";
  const code = await tx(async db => {
    const r = await db.query("SELECT valeur FROM parametres WHERE cle='cfg' FOR UPDATE");
    let cfg = {}; try { cfg = (JSON.parse(r.rows[0].valeur) || {}).v || {}; } catch (e) {} if (!cfg || typeof cfg !== "object") cfg = {};
    let c;
    if (kind === "anim") {
      let n = Math.max(1, +cfg.anNext || 1);
      while (true) { c = "AN-" + String(n).padStart(4, "0"); if (!(await db.query("SELECT 1 FROM animateur WHERE code=$1 LIMIT 1", [c])).rows.length) break; n++; }
      cfg.anNext = n + 1;
    } else {
      const an = String(b.annee || ""); if (!/^\d{4}-\d{4}$/.test(an)) fail("Année invalide");
      const l = ((String(b.cat || "X").replace(/[^A-Za-z]/g, "") || "X")[0]).toUpperCase();
      if (!cfg.mat || typeof cfg.mat !== "object") cfg.mat = {};
      let n = Math.max(1, +cfg.mat.next || 1);
      while (true) {
        c = an.slice(-2) + "-" + l + n; let used = false;
        for (const t of CATE) if ((await db.query(`SELECT 1 FROM ${t} WHERE matricule=$1 OR code=$1 LIMIT 1`, [c])).rows.length) { used = true; break; }
        if (!used) break; n++;
      }
      cfg.mat.next = n + 1;
    }
    await db.query("INSERT INTO parametres (cle,valeur) VALUES ('cfg',$1) ON CONFLICT (cle) DO UPDATE SET valeur=EXCLUDED.valeur, maj=CURRENT_TIMESTAMP", [enc({ v: cfg })]);
    return c;
  });
  res.json({ ok: true, code });
});
// ---------- paramètres réservés au SuperAdmin (textes du site)
route("param", async (req, res) => {
  const u = needUser(req); if (!isSA(u)) fail("Réservé au SuperAdmin", 403);
  const k = String((req.body || {}).k || ""); if (k !== "ktsite") fail("Paramètre inconnu");
  await saveParam(pool, k, (req.body || {}).v === undefined ? null : req.body.v); res.json({ ok: true });
});
// ---------- suivi des paiements en ligne (compte principal)
route("paiements", async (req, res) => {
  const u = needUser(req); if (!(await estPrincipal(pool, u))) fail("Réservé au compte principal", 403);
  if (req.method === "POST") { const ref = String((req.body || {}).ref || ""); if (!PAIE.REF.test(ref)) fail("Référence invalide"); await PAIE.traiter(ref); }
  res.json(Object.assign({ ok: true }, await PAIE.liste(req)));
});
app.use("/api", (req, res) => res.status(404).json({ ok: false, error: "Adresse inconnue" }));
// ---------- site et application (fichiers statiques)
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"], maxAge: "1h", setHeaders: (res, p) => { if (p.endsWith(".html")) res.set("Cache-Control", "no-cache"); else if (/[\\/]assets[\\/]img[\\/]/.test(p)) res.set("Cache-Control", "public, max-age=2592000, immutable"); } }));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, "public", "index.html")));

const PORT = +(process.env.PORT || 3000);
if (require.main === module) {
  pool.query("SELECT 1").then(() => PAIE.preparer().catch(e => console.error("Table des paiements : " + e.message))).then(() => DONNEES.preparer().catch(e => console.error("Table de l'historique des actions : " + e.message))).then(() => { setInterval(() => PAIE.relancer().catch(e => console.error("Relance des paiements : " + e.message)), 5 * 60000).unref(); app.listen(PORT, () => console.log("CATECHESENDI démarré sur le port " + PORT)); })
    .catch(e => { console.error("Connexion à PostgreSQL impossible : vérifiez le fichier .env (" + e.message + ")"); process.exit(1); });
}
module.exports = app;
