CREATE TABLE interaction_packages (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 package_key text NOT NULL,
 package_version text NOT NULL,
 digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
 source jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (project_id, package_key, package_version),
 UNIQUE(project_id,digest)
);
CREATE TABLE published_interaction_packages (
 version_id uuid NOT NULL REFERENCES published_versions(id) ON DELETE CASCADE,
 project_id uuid NOT NULL,
 digest text NOT NULL,
 PRIMARY KEY(version_id,digest),
 FOREIGN KEY(project_id,digest) REFERENCES interaction_packages(project_id,digest)
);
