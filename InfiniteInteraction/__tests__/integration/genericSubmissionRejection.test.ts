import {randomBytes, randomUUID} from 'node:crypto';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {provisionUser, type Actor} from '../../server/auth';
import {sendConversationMessage} from '../../server/conversations';
import {database, transaction} from '../../server/db';
import {AppError} from '../../server/errors';
import {cancelGenerationJob} from '../../server/generation/actions';
import {confirmGeneric} from '../../server/models/generic/generation';
import {reconcileGeneric} from '../../server/models/generic/reconcile';
import {runtime, saveModel, saveProvider, saveRuntime} from '../../server/models/generic/service';
import {inspectGenericRecovery, processGenericSubmission, processGenericSubmissionRecovery, recoverGenericResult, type Requester} from '../../server/models/generic/worker';
import {operatorActor} from '../../server/operations';
import {createProject} from '../../server/projects';
import type {Definition, GenericInput} from '../../shared/generic/contracts';
import {presets} from '../../shared/generic/presets';

// This suite requires an isolated, migrated test database. Every provider call is
// injected; it never reads .env.local, starts a worker, or calls a live supplier.
let owner: Actor;
let operator: Actor;
let projectId: string;
let oldRuntime: Awaited<ReturnType<typeof runtime>>;
const providerId = randomUUID();
const modelId = randomUUID();
const heartbeat = `submission-rejection-${randomUUID()}`;
const reservedCents = 37;

const input = (): GenericInput => ({
  schemaVersion: 3, modelId, outputKind: 'image', mode: 'text',
  prompt: 'Synthetic public geometry for submission classification',
  parameters: {resolution: '1K'}, media: [], referenceSelections: [],
});
async function card(retryOfJobId?: string) {
  const generation = input();
  const message = await sendConversationMessage(owner, projectId, {
    clientMessageId: randomUUID(), text: generation.prompt,
    generation: {
      ...generation, commandId: randomUUID(), requestId: randomUUID(),
      baseVersion: 0, target: {kind: 'project'},
      ...(retryOfJobId ? {retryOfJobId} : {}),
    },
  });
  return (message as typeof message & {request: {id: string; version: number}}).request;
}
const confirm = (request: {id: string; version: number}) => confirmGeneric(owner, projectId, {
  commandId: randomUUID(), requestId: request.id, version: request.version,
});
const job = async (id: string) => (await database().query(`
  SELECT status, attempt, last_error_code, provider_task_id, result_url,
    provider_submitted_at, provider_terminal_at, accounting_finalized_at,
    lease_token, lease_until, poll_attempts, ingest_attempts, next_poll_at,
    next_ingest_at, updated_at, reserved_cents FROM generation_jobs WHERE id=$1`, [id])).rows[0];
const httpResponse = (status: number, body: unknown = {error: 'synthetic rejection'}) => ({
  status, headers: {}, body: Buffer.from(JSON.stringify(body)),
});

async function reserveLegacyBudget(jobId: string) {
  await transaction(async client => {
    await client.query("UPDATE generation_jobs SET reserved_cents=$2, estimate=estimate-'mode' WHERE id=$1", [jobId, reservedCents]);
    await client.query('INSERT INTO generation_budget_accounts(project_id,limit_cents,reserved_cents) VALUES($1,1000,$2)', [projectId, reservedCents]);
    await client.query("INSERT INTO generation_usage_events(id,job_id,kind,amount_cents) VALUES($1,$2,'reserve',$3)", [randomUUID(), jobId, reservedCents]);
  });
}

beforeAll(async () => {
  vi.stubEnv('MODEL_CREDENTIAL_KEYS_JSON', JSON.stringify({rejection: randomBytes(32).toString('base64')}));
  vi.stubEnv('MODEL_CREDENTIAL_ACTIVE_KEY', 'rejection');
  vi.stubEnv('GENERATION_EMERGENCY_STOP', 'false');
  vi.stubEnv('APP_ORIGIN', 'http://127.0.0.1:3100');
  oldRuntime = await runtime();
  owner = await provisionUser(`submission-rejection-${randomUUID()}`, randomUUID());
  operator = operatorActor(owner);
  await saveRuntime(operator, {
    commandId: randomUUID(), baseVersion: oldRuntime.version,
    config: {imageEnabled: true, videoEnabled: true, budgetCents: 1000, maxConcurrent: 1},
  });
  await database().query('INSERT INTO generation_worker_heartbeats(id) VALUES($1)', [heartbeat]);
  await saveProvider(operator, {
    id: providerId, baseVersion: 0, commandId: randomUUID(),
    config: {
      name: 'Synthetic rejection supplier', baseUrl: 'https://rejection.generic.test',
      auth: {type: 'header', header: 'x-test-key'}, headers: {},
      resultOrigins: ['https://result.generic.test'], enabled: true,
    },
    credential: {action: 'replace', value: 'synthetic-rejection-test-key'},
  });
  const definition: Definition = structuredClone(presets[0].definition);
  definition.modes = definition.modes.filter(mode => mode.id === 'text');
  definition.protocol = {
    version: 1, execution: 'sync', errorPath: 'error',
    submit: {method: 'POST', path: 'generate', body: {model: {$ref: 'model'}, prompt: {$ref: 'prompt'}, size: {$ref: 'params.resolution'}}},
    result: {path: 'output.url', format: 'url'},
  };
  await saveModel(operator, {
    id: modelId, baseVersion: 0, commandId: randomUUID(), providerId,
    name: 'Synthetic submission model', model: 'synthetic-image',
    enabled: true, isDefault: false, definition,
  });
});

beforeEach(async () => {
  projectId = (await createProject(owner, 'Submission classification fixture')).id;
  await database().query('UPDATE generation_worker_heartbeats SET updated_at=now() WHERE id=$1', [heartbeat]);
});

afterEach(async () => {
  if (projectId) await database().query('DELETE FROM projects WHERE id=$1', [projectId]);
});

afterAll(async () => {
  if (oldRuntime) await database().query('UPDATE generation_runtime SET version=$1,config=$2 WHERE id=true', [oldRuntime.version, oldRuntime.config]);
  await database().query('DELETE FROM generation_worker_heartbeats WHERE id=$1', [heartbeat]);
  if (owner) await transaction(async client => {
    await client.query('SET CONSTRAINTS ALL DEFERRED');
    await client.query('DELETE FROM model_admin_commands WHERE actor_id=$1', [owner.id]);
    await client.query('DELETE FROM managed_model_versions WHERE model_id=$1', [modelId]);
    await client.query('DELETE FROM model_connection_versions WHERE connection_id=$1', [modelId]);
    await client.query('DELETE FROM model_connections WHERE id=$1', [modelId]);
    await client.query('DELETE FROM provider_versions WHERE provider_id=$1', [providerId]);
    await client.query('DELETE FROM providers WHERE id=$1', [providerId]);
    await client.query('DELETE FROM model_credentials WHERE created_by=$1', [owner.id]);
    await client.query('DELETE FROM users WHERE id=$1', [owner.id]);
  });
  vi.unstubAllEnvs();
  await database().end();
});

describe('generic submission certainty and concurrency recovery', () => {
  it.each([400, 401, 403, 404, 405, 410, 413, 415, 422, 429])(
    'finalizes definite HTTP %i rejection and admits the next generation', async status => {
      const jobId = await confirm(await card());
      const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async () => httpResponse(status));
      expect(await processGenericSubmission(request)).toBe(true);
      expect(await job(jobId)).toMatchObject({
        status: 'failed', attempt: 1, last_error_code: 'PROVIDER_REJECTED',
        provider_task_id: null, result_url: null, lease_token: null, lease_until: null,
        provider_submitted_at: expect.any(Date), provider_terminal_at: expect.any(Date),
        accounting_finalized_at: expect.any(Date),
      });
      expect(await processGenericSubmission(request)).toBe(false);
      expect(await processGenericSubmissionRecovery(request)).toBe(false);
      expect(request).toHaveBeenCalledTimes(1);
      expect((await database().query('SELECT count(*) AS n FROM generation_usage_events WHERE job_id=$1', [jobId])).rows[0].n).toBe('0');
      const next = await confirm(await card());
      expect((await job(next)).status).toBe('queued');
      await cancelGenerationJob(owner, projectId, {commandId: randomUUID(), jobId: next});
    },
  );

  it('releases a rejected legacy reservation exactly once without charging it', async () => {
    const jobId = await confirm(await card());
    await reserveLegacyBudget(jobId);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async () => httpResponse(422));
    await processGenericSubmission(request);
    expect((await job(jobId)).status).toBe('failed');
    expect(await processGenericSubmission(request)).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    expect((await database().query('SELECT reserved_cents,spent_cents FROM generation_budget_accounts WHERE project_id=$1', [projectId])).rows[0])
      .toEqual({reserved_cents: '0', spent_cents: '0'});
    expect((await database().query('SELECT kind,amount_cents FROM generation_usage_events WHERE job_id=$1 ORDER BY kind', [jobId])).rows)
      .toEqual([{kind: 'release', amount_cents: String(reservedCents)}, {kind: 'reserve', amount_cents: String(reservedCents)}]);
  });

  const uncertain: Array<{name: string; request: Requester; errorCode: string}> = [
    ...[302, 408, 409, 418, 425, 500, 502, 503, 504].map(status => ({
      name: `HTTP ${status}`, request: async () => httpResponse(status), errorCode: 'PROVIDER_REJECTED',
    })),
    {name: 'network response loss', request: async () => {throw new Error('Synthetic lost response');}, errorCode: 'GENERIC_SUBMIT_UNKNOWN'},
    {name: 'transport timeout', request: async () => {throw new AppError(504, 'PROVIDER_TIMEOUT', 'Synthetic timeout');}, errorCode: 'PROVIDER_TIMEOUT'},
    {name: 'untyped rejection error', request: async () => {throw new AppError(502, 'PROVIDER_REJECTED', 'Synthetic ambiguous error');}, errorCode: 'PROVIDER_REJECTED'},
    {name: 'invalid JSON', request: async () => ({status: 200, headers: {}, body: Buffer.from('not JSON')}), errorCode: 'PROVIDER_INVALID_JSON'},
    {name: 'HTTP 200 error body', request: async () => httpResponse(200), errorCode: 'PROVIDER_REJECTED'},
  ];
  it.each(uncertain)('keeps $name unknown, reserved and never automatically resubmits', async ({request: transport, errorCode}) => {
    const jobId = await confirm(await card());
    await reserveLegacyBudget(jobId);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(transport);
    await processGenericSubmission(request);
    expect(await job(jobId)).toMatchObject({
      status: 'submit_unknown', attempt: 1, last_error_code: errorCode,
      provider_terminal_at: null, accounting_finalized_at: null,
      lease_token: null, lease_until: null,
    });
    expect(await processGenericSubmission(request)).toBe(false);
    expect(await processGenericSubmissionRecovery(request)).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await expect(confirm(await card())).rejects.toMatchObject({code: 'CONCURRENCY_LIMIT'});
    expect((await database().query('SELECT reserved_cents,spent_cents FROM generation_budget_accounts WHERE project_id=$1', [projectId])).rows[0])
      .toEqual({reserved_cents: String(reservedCents), spent_cents: '0'});
    expect((await database().query('SELECT kind FROM generation_usage_events WHERE job_id=$1', [jobId])).rows)
      .toEqual([{kind: 'reserve'}]);
  });

  it('explains an unknown retry source without claiming a result already exists', async () => {
    const jobId = await confirm(await card());
    await processGenericSubmission(async () => {throw new AppError(504, 'PROVIDER_TIMEOUT', 'Synthetic timeout');});
    await expect(card(jobId)).rejects.toMatchObject({
      code: 'RETRY_SOURCE_CHANGED', message: expect.stringContaining('核实'),
    });
    expect((await database().query('SELECT count(*) AS n FROM generation_jobs WHERE project_id=$1', [projectId])).rows[0].n).toBe('1');
    expect((await job(jobId)).status).toBe('submit_unknown');
  });

  it('lets only a local operator release unknown capacity without changing submission or billing certainty', async () => {
    const jobId = await confirm(await card());
    await reserveLegacyBudget(jobId);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async () => {
      throw new AppError(502, 'PROVIDER_REJECTED', 'Synthetic historical response lost its HTTP status');
    });
    await processGenericSubmission(request);
    const command = {
      commandId: randomUUID(), jobId, outcome: 'release_capacity',
      evidenceReference: 'Synthetic historical worker stored PROVIDER_REJECTED but discarded the HTTP status; no task or result was recorded.',
    };
    await expect(reconcileGeneric(owner, command)).rejects.toMatchObject({code: 'LOCAL_OPERATION_REQUIRED'});
    expect((await database().query('SELECT count(*) AS n FROM generic_submission_reviews WHERE job_id=$1', [jobId])).rows[0].n).toBe('0');
    await expect(confirm(await card())).rejects.toMatchObject({code: 'CONCURRENCY_LIMIT'});

    const expected = {jobId, status: 'submit_unknown', capacityReleased: true};
    expect(await reconcileGeneric(operator, command)).toEqual(expected);
    expect(await reconcileGeneric(operator, command)).toEqual(expected);
    expect((await database().query('SELECT response FROM generic_submission_reviews WHERE job_id=$1', [jobId])).rows)
      .toEqual([{response: expected}]);
    expect(await job(jobId)).toMatchObject({
      status: 'submit_unknown', attempt: 1, provider_task_id: null, result_url: null,
      provider_terminal_at: null, accounting_finalized_at: null,
    });
    expect((await database().query('SELECT reserved_cents,spent_cents FROM generation_budget_accounts WHERE project_id=$1', [projectId])).rows[0])
      .toEqual({reserved_cents: String(reservedCents), spent_cents: '0'});
    expect((await database().query('SELECT kind FROM generation_usage_events WHERE job_id=$1', [jobId])).rows)
      .toEqual([{kind: 'reserve'}]);
    expect(await processGenericSubmission(request)).toBe(false);
    expect(await processGenericSubmissionRecovery(request)).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await expect(card(jobId)).rejects.toMatchObject({code: 'RETRY_SOURCE_CHANGED', message: expect.stringContaining('核实')});

    const next = await confirm(await card());
    expect((await job(next)).status).toBe('queued');
    await cancelGenerationJob(owner, projectId, {commandId: randomUUID(), jobId: next});
  });

  const capacityBlockers = [
    {name: 'a known provider task', sql: "UPDATE generation_jobs SET provider_task_id='synthetic-known-task' WHERE id=$1"},
    {name: 'a known result', sql: "UPDATE generation_jobs SET result_url='https://result.generic.test/known.png' WHERE id=$1"},
    {name: 'an active worker lease', sql: "UPDATE generation_jobs SET lease_token=gen_random_uuid(),lease_until=now()+interval '1 minute' WHERE id=$1"},
  ];
  it.each(capacityBlockers)('refuses to release unknown capacity with $name', async ({sql}) => {
    const jobId = await confirm(await card());
    await processGenericSubmission(async () => {throw new Error('Synthetic historical unknown submission');});
    await database().query(sql, [jobId]);
    const before = await job(jobId);
    await expect(reconcileGeneric(operator, {
      commandId: randomUUID(), jobId, outcome: 'release_capacity',
      evidenceReference: 'Synthetic historical HTTP status is absent but other evidence requires retaining capacity.',
    })).rejects.toThrow();
    expect(await job(jobId)).toEqual(before);
    expect((await database().query('SELECT count(*) AS n FROM generic_submission_reviews WHERE job_id=$1', [jobId])).rows[0].n).toBe('0');
    await expect(confirm(await card())).rejects.toMatchObject({code: 'CONCURRENCY_LIMIT'});
  });

  it('permits capacity release after a lease has expired and counts the job again if polling later resumes', async () => {
    const jobId = await confirm(await card());
    await processGenericSubmission(async () => {throw new Error('Synthetic historical unknown submission');});
    await database().query("UPDATE generation_jobs SET lease_token=gen_random_uuid(),lease_until=now()-interval '1 minute' WHERE id=$1", [jobId]);
    expect(await reconcileGeneric(operator, {
      commandId: randomUUID(), jobId, outcome: 'release_capacity',
      evidenceReference: 'Synthetic historical HTTP status was discarded; the worker lease expired without task or result evidence.',
    })).toEqual({jobId, status: 'submit_unknown', capacityReleased: true});
    const independent = await confirm(await card());
    await cancelGenerationJob(owner, projectId, {commandId: randomUUID(), jobId: independent});
    await database().query("UPDATE generation_jobs SET status='running',provider_task_id='synthetic-recovered-task',lease_token=NULL,lease_until=NULL WHERE id=$1", [jobId]);
    await expect(confirm(await card())).rejects.toMatchObject({code: 'CONCURRENCY_LIMIT'});
  });
});

describe('local generic recovery inspection', () => {
  async function recoverableJob() {
    const jobId = await confirm(await card());
    await reserveLegacyBudget(jobId);
    await processGenericSubmission(async () => {throw new AppError(504, 'PROVIDER_TIMEOUT', 'Synthetic lost response');});
    await database().query('UPDATE generation_jobs SET execution_snapshot=execution_snapshot||$2::jsonb WHERE id=$1', [
      jobId, JSON.stringify({source: 'builtin', adapter: {id: 'tuzi/gpt-image-2', version: 7}}),
    ]);
    return jobId;
  }

  async function storedState(jobId: string) {
    return {
      job: await job(jobId),
      account: (await database().query('SELECT reserved_cents,spent_cents FROM generation_budget_accounts WHERE project_id=$1', [projectId])).rows[0],
      events: (await database().query('SELECT kind,amount_cents FROM generation_usage_events WHERE job_id=$1 ORDER BY kind', [jobId])).rows,
      reviews: (await database().query('SELECT count(*) AS n FROM generic_submission_reviews WHERE job_id=$1', [jobId])).rows[0].n,
    };
  }

  it('denies ordinary actors before making any recovery network request', async () => {
    const jobId = await recoverableJob();
    const before = await storedState(jobId);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async () => httpResponse(200));
    await expect(inspectGenericRecovery(owner, jobId, request)).rejects.toMatchObject({code: 'LOCAL_OPERATION_REQUIRED'});
    await expect(recoverGenericResult(owner, {
      commandId: randomUUID(), jobId, evidenceReference: 'Synthetic recovered provider response for an existing submission.',
    }, request)).rejects.toMatchObject({code: 'LOCAL_OPERATION_REQUIRED'});
    expect(request).not.toHaveBeenCalled();
    expect(await storedState(jobId)).toEqual(before);
  });

  const results = [
    {
      name: 'an allowlisted signed URL', url: 'https://result.generic.test/picture.png?signature=synthetic',
      origin: 'https://result.generic.test', hasCredentials: false, hasFragment: false, allowedBySnapshot: true,
    },
    {
      name: 'an unapproved result origin', url: 'https://unapproved.generic.test/private-picture.png?signature=synthetic',
      origin: 'https://unapproved.generic.test', hasCredentials: false, hasFragment: false, allowedBySnapshot: false,
    },
    {
      name: 'embedded URL credentials and a fragment', url: 'https://synthetic-user:synthetic-password@result.generic.test/picture.png?signature=synthetic#private-fragment',
      origin: 'https://result.generic.test', hasCredentials: true, hasFragment: true, allowedBySnapshot: true,
    },
  ];
  it.each(results)('reports only origin and safety flags for $name without changing job or billing state', async result => {
    const jobId = await recoverableJob();
    const before = await storedState(jobId);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async requestInput => {
      expect(requestInput.method).toBe('GET');
      expect(requestInput.url).toBe(`https://rejection.generic.test/log/get-request?id=${jobId}`);
      expect(requestInput.body).toBeUndefined();
      return httpResponse(200, {
        status: 'succeeded', request_id: jobId, data: [{url: result.url}],
        diagnostic_body: 'synthetic-private-response-body',
      });
    });
    const inspected = await inspectGenericRecovery(operator, jobId, request);
    expect(inspected).toEqual({
      jobId, state: 'succeeded', format: 'url', origin: result.origin,
      protocol: 'https:', hasCredentials: result.hasCredentials,
      hasFragment: result.hasFragment, allowedBySnapshot: result.allowedBySnapshot,
    });
    const publicResult = JSON.stringify(inspected);
    for (const privatePart of [result.url, 'picture.png', 'signature', 'synthetic-user', 'synthetic-password', 'private-fragment', 'diagnostic_body', 'synthetic-private-response-body', 'synthetic-rejection-test-key']) {
      expect(publicResult).not.toContain(privatePart);
    }
    expect(request).toHaveBeenCalledTimes(1);
    expect(await storedState(jobId)).toEqual(before);
  });

  it('rejects a recovery response for another submission without mutating state or resubmitting', async () => {
    const jobId = await recoverableJob();
    const before = await storedState(jobId);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async requestInput => {
      expect(requestInput.method).toBe('GET');
      expect(requestInput.body).toBeUndefined();
      return httpResponse(200, {
        status: 'succeeded', request_id: randomUUID(),
        data: [{url: 'https://result.generic.test/picture.png?signature=synthetic'}],
      });
    });
    await expect(inspectGenericRecovery(operator, jobId, request)).rejects.toThrow('Recovery request ID mismatch');
    expect(request).toHaveBeenCalledTimes(1);
    expect(await storedState(jobId)).toEqual(before);
  });

  it('recovers a current builtin CDN through a GET and an audited origin exception without another generation', async () => {
    const jobId = await recoverableJob();
    const before = await storedState(jobId);
    const origin = 'https://apioss36.sydney-ai.com';
    const resultUrl = `${origin}/synthetic-picture.png?signature=synthetic`;
    const frozenOrigins = (await database().query("SELECT execution_snapshot->'provider'->'resultOrigins' AS origins FROM generation_jobs WHERE id=$1", [jobId])).rows[0].origins;
    expect(frozenOrigins).not.toContain(origin);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async requestInput => {
      expect(requestInput.method).toBe('GET');
      expect(requestInput.url).toBe(`https://rejection.generic.test/log/get-request?id=${jobId}`);
      expect(requestInput.body).toBeUndefined();
      return httpResponse(200, {status: 'succeeded', request_id: jobId, data: [{url: resultUrl}]});
    });
    const command = {
      commandId: randomUUID(), jobId,
      evidenceReference: 'Synthetic authenticated supplier lookup confirms the existing request produced a result on the newly allowlisted CDN.',
    };
    const recovered = await recoverGenericResult(operator, command, request);
    expect(recovered).toEqual({jobId, status: 'ingesting', approvedResultOrigin: origin});
    expect(JSON.stringify(recovered)).not.toContain(resultUrl);
    expect(JSON.stringify(recovered)).not.toContain('signature');
    expect(request).toHaveBeenCalledTimes(1);
    const after = await storedState(jobId);
    expect(after.job).toMatchObject({
      status: 'ingesting', result_url: resultUrl, attempt: before.job.attempt,
      poll_attempts: before.job.poll_attempts, ingest_attempts: before.job.ingest_attempts,
      provider_terminal_at: expect.any(Date), accounting_finalized_at: null,
      next_ingest_at: expect.any(Date), last_error_code: null,
    });
    expect(after.account).toEqual(before.account);
    expect(after.events).toEqual(before.events);
    expect((await database().query('SELECT response,evidence_reference FROM generic_submission_reviews WHERE command_id=$1', [command.commandId])).rows)
      .toEqual([{response: recovered, evidence_reference: command.evidenceReference}]);
    expect((await database().query("SELECT execution_snapshot->'provider'->'resultOrigins' AS origins FROM generation_jobs WHERE id=$1", [jobId])).rows[0].origins)
      .toEqual(frozenOrigins);
  });

  it.each([
    'https://unapproved.generic.test/synthetic.png?signature=synthetic',
    'https://apioss36.sydney-ai.com.attacker.test/synthetic.png?signature=synthetic',
    'https://synthetic-user:synthetic-password@apioss36.sydney-ai.com/synthetic.png',
    'https://apioss36.sydney-ai.com/synthetic.png#private-fragment',
  ])('rejects an unsafe recovered URL without admitting it or changing the job: %s', async resultUrl => {
    const jobId = await recoverableJob();
    const before = await storedState(jobId);
    const request = vi.fn<Parameters<Requester>, ReturnType<Requester>>(async requestInput => {
      expect(requestInput.method).toBe('GET');
      expect(requestInput.body).toBeUndefined();
      return httpResponse(200, {status: 'succeeded', request_id: jobId, data: [{url: resultUrl}]});
    });
    await expect(recoverGenericResult(operator, {
      commandId: randomUUID(), jobId,
      evidenceReference: 'Synthetic supplier response contains a result requiring exact-origin and URL safety verification.',
    }, request)).rejects.toMatchObject({code: 'UNSAFE_RESULT'});
    expect(request).toHaveBeenCalledTimes(1);
    expect(await storedState(jobId)).toEqual(before);
  });
});
