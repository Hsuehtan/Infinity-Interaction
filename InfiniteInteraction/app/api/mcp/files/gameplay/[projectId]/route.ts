import { createHash } from 'node:crypto';
import { z } from 'zod';
import { authenticateMcp, checkMcpRequest } from '@/server/mcp/auth';
import { assertMcpV2PreflightReady } from '@/server/mcp/v2/preflight';
import { acquireMcpLimit } from '@/server/mcp/rate-limit';
import { AppError, requireCondition, publicError } from '@/server/errors';
import { uploadPackage } from '@/server/interaction-packages';
import { readWebFile } from '@/shared/web-package';
import { database } from '@/server/db';
export const runtime = 'nodejs';
export async function PUT(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  try {
    checkMcpRequest(request);
    requireCondition(process.env.MCP_V2_ENABLED === 'true', 503, 'MCP_V2_DISABLED', 'MCP V2 尚未启用。');
    assertMcpV2PreflightReady();
    const actor = await authenticateMcp(request),
      { projectId } = await params;
    requireCondition(z.uuid().safeParse(projectId).success, 404, 'NOT_FOUND', '项目不可用');
    const limit = await acquireMcpLimit(actor.id, 'mcp_put_interaction_package');
    try {
      requireCondition(
        (await database().query('SELECT id FROM projects WHERE id=$1 AND owner_id=$2', [projectId, actor.id]))
          .rowCount,
        404,
        'NOT_FOUND',
        '项目不可用',
      );
      const bytes = Number(request.headers.get('content-length')),
        hash = request.headers.get('x-content-sha256') ?? '';
      const type = request.headers.get('content-type')?.split(';')[0];
      requireCondition(
        type === 'application/zip' || type === 'text/html' || type === 'application/json',
        415,
        'INVALID_FORMAT',
        '需要 ZIP、HTML 或 JSON',
      );
      requireCondition(/^[a-f0-9]{64}$/.test(hash), 400, 'INVALID_HASH', '请提供 X-Content-SHA256');
      requireCondition(
        Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 8388608 && request.body,
        413,
        'INVALID_SIZE',
        '请声明文件长度，最大 8 MiB',
      );
      const buffer = new Uint8Array(bytes),
        reader = request.body.getReader();
      let offset = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          requireCondition(offset + value.length <= bytes, 413, 'INVALID_SIZE', '长度超出声明');
          buffer.set(value, offset);
          offset += value.length;
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      requireCondition(
        offset === bytes && createHash('sha256').update(buffer).digest('hex') === hash,
        400,
        'HASH_MISMATCH',
        '请核对完整文件摘要',
      );
      let pkg;
      try {
        pkg = await readWebFile(
          new File(
            [buffer],
            type === 'application/zip' ? 'game.zip' : type === 'text/html' ? 'index.html' : 'game.json',
          ),
          { packageKey: 'html-' + hash, selector: request.headers.get('x-complete-selector') ?? undefined },
        );
      } catch {
        throw new AppError(400, 'INVALID_PACKAGE', '请检查清单、入口、资源及完成按钮，使用 SDK check 定位。');
      }
      return Response.json(await uploadPackage(actor, projectId, pkg), {
        headers: { 'Cache-Control': 'no-store' },
      });
    } finally {
      await limit();
    }
  } catch (e) {
    return publicError(e);
  }
}
