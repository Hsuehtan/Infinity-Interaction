ALTER TABLE generation_requests
  ADD COLUMN source text NOT NULL DEFAULT 'unknown' CHECK(source IN ('web','mcp','unknown')),
  ADD COLUMN origin_token_id uuid REFERENCES mcp_tokens(id) ON DELETE SET NULL,
  ADD COLUMN origin_tool text,
  ADD COLUMN origin_trace_id uuid;

ALTER TABLE mcp_proposals
  ADD COLUMN generation_request_id uuid,
  ADD COLUMN generation_request_version integer;

UPDATE mcp_proposals p
SET generation_request_id=(p.payload->>'requestId')::uuid,
    generation_request_version=(p.payload->>'version')::integer
WHERE p.kind='generation_submit'
  AND p.payload ? 'requestId' AND p.payload ? 'version'
  AND EXISTS (
    SELECT 1 FROM generation_requests r
    WHERE r.id=(p.payload->>'requestId')::uuid
      AND r.version=(p.payload->>'version')::integer
      AND r.project_id=p.project_id
  );

ALTER TABLE mcp_proposals
  ADD CONSTRAINT mcp_proposal_generation_identity
    FOREIGN KEY(generation_request_id,generation_request_version)
    REFERENCES generation_requests(id,version),
  ADD CONSTRAINT mcp_proposal_generation_identity_complete CHECK(
    (kind='generation_submit' AND generation_request_id IS NOT NULL AND generation_request_version IS NOT NULL)
    OR (kind<>'generation_submit' AND generation_request_id IS NULL AND generation_request_version IS NULL)
  );

CREATE UNIQUE INDEX mcp_generation_proposal_identity
  ON mcp_proposals(project_id,generation_request_id,generation_request_version)
  WHERE kind='generation_submit';

UPDATE generation_requests r
SET source='mcp',origin_token_id=p.token_id,origin_tool=m.tool_name
FROM mcp_proposals p
JOIN mcp_requests m ON m.id=p.request_id
WHERE p.generation_request_id=r.id AND p.generation_request_version=r.version;

CREATE INDEX generation_requests_recovery
  ON generation_requests(project_id,source,created_at DESC,id DESC,version DESC);
