// Secours : définit un nouveau mot de passe pour un compte existant (ex. compte principal oublié).
// Usage, dans le dossier du projet :  npm run mot-de-passe -- FACTORIEL
"use strict";
require("dotenv").config();
const { Client } = require("pg"), bcrypt = require("bcryptjs"), readline = require("readline");
const login = String(process.argv[2] || "").trim().toUpperCase();
if (!login) { console.error("Indiquez le login. Exemple : npm run mot-de-passe -- FACTORIEL"); process.exit(1); }
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question("Nouveau mot de passe pour " + login + " (12 caractères minimum) : ", async mdp => {
  rl.close();
  if (mdp.length < 12) { console.error("Trop court : rien n'a été modifié."); process.exit(1); }
  const c = new Client({ host: process.env.PGHOST || "localhost", port: +(process.env.PGPORT || 5432), database: process.env.PGDATABASE, user: process.env.PGUSER, password: process.env.PGPASSWORD, ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined });
  try {
    await c.connect();
    const r = await c.query("UPDATE utilisateur SET mot_de_passe_hash=$1, maj=CURRENT_TIMESTAMP WHERE id=$2", [await bcrypt.hash(mdp, 10), login]);
    console.log(r.rowCount ? "✔ Mot de passe de " + login + " modifié." : "Aucun compte « " + login + " » : rien n'a été modifié.");
  } catch (e) { console.error("Erreur : " + e.message); process.exitCode = 1; } finally { await c.end().catch(() => {}); }
});
