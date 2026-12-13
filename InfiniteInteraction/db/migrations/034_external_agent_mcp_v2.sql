ALTER TABLE mcp_requests ADD COLUMN api_version integer NOT NULL DEFAULT 1 CHECK(api_version IN (1,2));
ALTER TABLE mcp_proposals ADD COLUMN contract_version integer NOT NULL DEFAULT 1 CHECK(contract_version IN (1,2));

CREATE TABLE mcp_generation_approval_batches (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  command_id uuid NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  request_hash text NOT NULL CHECK(length(request_hash)=64),
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,command_id)
);

CREATE INDEX mcp_generation_batches_project ON mcp_generation_approval_batches(project_id,created_at DESC);
