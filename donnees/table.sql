-- Historique des actions sur les tables (rubrique « Modification des données ») : qui, quand, quoi, avant, après
CREATE TABLE IF NOT EXISTS historique_action_table (
  id BIGSERIAL PRIMARY KEY,
  date_action TIMESTAMPTZ NOT NULL DEFAULT now(),
  auteur VARCHAR(120) NOT NULL,
  nom_auteur VARCHAR(255) NULL,
  groupe VARCHAR(60) NULL,
  action VARCHAR(20) NOT NULL,
  table_modifiee VARCHAR(60) NOT NULL,
  ligne_id VARCHAR(120) NOT NULL,
  matricule VARCHAR(255) NULL,
  personne VARCHAR(255) NULL,
  annee VARCHAR(20) NULL,
  colonne VARCHAR(60) NULL,
  avant TEXT NULL,
  apres TEXT NULL,
  ligne TEXT NULL
);
CREATE INDEX IF NOT EXISTS ix_hat_matricule ON historique_action_table (matricule);
CREATE INDEX IF NOT EXISTS ix_hat_auteur ON historique_action_table (auteur);
