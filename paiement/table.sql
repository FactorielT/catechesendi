CREATE TABLE IF NOT EXISTS paiement (
  id VARCHAR(60) PRIMARY KEY,
  seq BIGSERIAL NOT NULL UNIQUE,
  matricule VARCHAR(255) NOT NULL,
  annee VARCHAR(20) NOT NULL,
  categorie VARCHAR(40) NULL,
  montant INTEGER NOT NULL,
  fournisseur VARCHAR(40) NOT NULL,
  jeton VARCHAR(255) NULL,
  url TEXT NULL,
  etat VARCHAR(20) NOT NULL DEFAULT 'en attente',
  operateur VARCHAR(60) NULL,
  numero VARCHAR(30) NULL,
  ref_fournisseur VARCHAR(255) NULL,
  message TEXT NULL,
  cree TIMESTAMPTZ NOT NULL DEFAULT now(),
  verifie TIMESTAMPTZ NULL,
  paye_le TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS ix_paiement_matricule ON paiement (matricule);
CREATE INDEX IF NOT EXISTS ix_paiement_etat ON paiement (etat);
