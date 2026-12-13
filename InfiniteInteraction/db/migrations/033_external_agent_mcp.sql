CREATE TABLE mcp_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  token_prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mcp_tokens_user ON mcp_tokens(user_id,created_at DESC);

CREATE TABLE mcp_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id uuid NOT NULL REFERENCES mcp_tokens(id),
  idempotency_key uuid NOT NULL,
  tool_name text NOT NULL,
  request_hash text NOT NULL,
  status text NOT NULL DEFAULT 'complete' CHECK(status IN ('running','complete','failed')),
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,idempotency_key)
);

CREATE TABLE mcp_proposals (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id uuid NOT NULL REFERENCES mcp_tokens(id),
  request_id uuid NOT NULL UNIQUE REFERENCES mcp_requests(id),
  kind text NOT NULL CHECK(kind IN ('create_project','edit_project','asset_edit','history','generation_submit','publish_version')),
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  base_revision integer,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  compiler_version integer NOT NULL DEFAULT 1,
  id_map jsonb NOT NULL DEFAULT '{}',
  changes jsonb NOT NULL DEFAULT '[]',
  validation jsonb NOT NULL DEFAULT '{"canApprove":true,"issues":[]}',
  dependencies jsonb NOT NULL DEFAULT '{}',
  summary text NOT NULL CHECK(length(summary) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','applied','rejected','cancelled','expired','stale','invalidated')),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  result jsonb,
  reason jsonb,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mcp_proposals_user ON mcp_proposals(user_id,created_at DESC);
CREATE INDEX mcp_proposals_project ON mcp_proposals(project_id,created_at DESC);

CREATE TABLE mcp_uploads (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE REFERENCES mcp_requests(id),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id uuid NOT NULL REFERENCES mcp_tokens(id),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL UNIQUE REFERENCES assets(id) ON DELETE CASCADE,
  expected_hash text NOT NULL CHECK(length(expected_hash)=64),
  bytes_received bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mcp_exports (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE REFERENCES mcp_requests(id),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id uuid NOT NULL REFERENCES mcp_tokens(id),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_revision integer NOT NULL,
  storage_key text NOT NULL UNIQUE,
  bytes bigint NOT NULL,
  sha256 text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
