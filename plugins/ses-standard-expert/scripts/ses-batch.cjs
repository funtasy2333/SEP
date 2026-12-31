#!/usr/bin/env node
'use strict';

/**
 * SES CLI 批处理工具。
 *
 * 严格通过 SES Streamable HTTP MCP 服务层执行批量读取、校验、导出与应用修改：
 * - 绝不直连或写入 SQLite 数据库；
 * - 完整复用服务层权限、导出目录限制、乐观锁（409）、校验与版本历史（client: ses-batch-cli）；
 * - 大体积读取/校验结果自动落盘，摘要返回 outputPath；
 * - apply 支持 --dry-run 预览与 --state-file 幂等重试（跳过已成功项，冲突明确报告不重试）。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { locateSes } = require('./ses-locate.cjs');

const DEFAULT_URL = 'http://127.0.0.1:3000/mcp';
const DEFAULT_INLINE_LIMIT = 16384;
const CLIENT_INFO = { name: 'ses-batch-cli', version: '1.0.4' };

const COMMAND_OPTIONS = {
  read: ['read-only', 'out-dir', 'inline-limit'],
  validate: ['summary-only', 'out-dir', 'inline-limit'],
  export: ['overwrite', 'format'],
  apply: ['dry-run', 'state-file', 'stop-on-conflict'],
};
const FLAGS = new Set(['dry-run', 'overwrite', 'summary-only', 'stop-on-conflict', 'auto-start', 'read-only']);

function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!Object.hasOwn(COMMAND_OPTIONS, command)) {
    throw new Error('用法：ses-batch <read|validate|export|apply> --manifest <path> [--url <mcpUrl>] [--summary <path>]');
  }
  const allowed = new Set(['manifest', 'url', 'summary', 'auto-start', ...COMMAND_OPTIONS[command]]);
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    const key = token.slice(2);
    if (!token.startsWith('--') || !allowed.has(key)) {
      throw new Error(`${command} 不支持参数 ${token}`);
    }
    if (Object.hasOwn(opts, key)) throw new Error(`重复参数 ${token}`);
    if (FLAGS.has(key)) {
      opts[key] = true;
      continue;
    }
    const value = rest[++i];
    if (!value?.trim() || value.startsWith('--')) throw new Error(`参数 ${token} 缺少取值`);
    opts[key] = value;
  }
  if (!opts.manifest) throw new Error('缺少必填参数：--manifest <path>');
  if (opts['inline-limit'] !== undefined) {
    const limit = Number(opts['inline-limit']);
    if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('--inline-limit 必须为非负整数');
  }
  if (command === 'apply' && opts.summary && !opts['dry-run']) {
    opts['state-file'] ??= `${opts.summary}.state.json`;
  }
  const files = [opts.manifest, opts.summary, opts['state-file']].filter(Boolean).map((f) => path.resolve(f));
  if (new Set(files).size !== files.length) {
    throw new Error('清单、摘要和状态文件必须使用不同路径');
  }
  return { command, opts };
}

function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJsonAtomic(filePath, data) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const tmp = `${resolved}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, resolved);
  return resolved;
}

function loadManifest(manifestPath) {
  const raw = readJsonFile(manifestPath);
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && Array.isArray(raw.items)) return raw.items;
  throw new Error('清单必须是 JSON 数组，或含 items 数组的对象');
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
    .join(',')}}`;
}

function applyPayloadHash(item) {
  return crypto
    .createHash('sha256')
    .update(
      canonicalJson({
        documentId: item.documentId,
        baseRevision: item.baseRevision,
        operations: item.operations,
        note: item.note ?? null,
      }),
    )
    .digest('hex');
}

function stableItemId(item, index) {
  if (typeof item.id === 'string' && item.id.trim()) return item.id.trim();
  const payload = JSON.stringify({
    documentId: item.documentId,
    baseRevision: item.baseRevision,
    operations: item.operations,
    action: item.action,
    nodeId: item.nodeId,
    format: item.format,
    index,
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

function validateManifest(manifest, command) {
  const seen = new Map();
  const duplicates = [];
  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`清单 items[${i}] 必须是对象`);
    }
    for (const key of ['overwrite', 'readOnly', 'summaryOnly', 'includeTableLayout']) {
      if (item[key] !== undefined && typeof item[key] !== 'boolean') {
        throw new Error(`清单 items[${i}].${key} 必须是布尔值`);
      }
    }
    if (item.readOnly && (command === 'apply' || command === 'export')) {
      throw new Error(`清单 items[${i}] 要求只读，无法执行 ${command}`);
    }
    if (command === 'read' && item.action !== undefined &&
        !['outline', 'metadata', 'node', 'container'].includes(item.action)) {
      throw new Error(`清单 items[${i}].action 无效`);
    }
    const id = stableItemId(item, i);
    if (seen.has(id)) {
      duplicates.push(`${id} (items ${seen.get(id)} and ${i})`);
    } else {
      seen.set(id, i);
    }
  }
  if (duplicates.length > 0) {
    throw new Error(`清单中存在重复 id，已中止执行（未写入任何文档）：${duplicates.join('；')}`);
  }
}

class McpHttpClient {
  constructor(url) {
    this.url = url;
    this.sessionId = null;
    this.nextId = 1;
  }

  async send(body) {
    const headers = {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-06-18',
    };
    if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;
    const res = await fetch(this.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;
    const text = await res.text();
    return { status: res.status, ok: res.ok, text };
  }

  async initialize() {
    const res = await this.send({
      jsonrpc: '2.0',
      id: this.nextId++,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: CLIENT_INFO,
      },
    });
    if (!res.ok) {
      throw new Error(`MCP initialize 失败（HTTP ${res.status}）：${res.text.slice(0, 200)}`);
    }
    const parsed = JSON.parse(res.text);
    if (parsed.error) {
      throw new Error(`MCP initialize 错误：${parsed.error.message}`);
    }
    const ready = await this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    if (!ready.ok) throw new Error(`MCP 初始化通知失败（HTTP ${ready.status}）`);
  }

  async callTool(name, args = {}) {
    const res = await this.send({
      jsonrpc: '2.0',
      id: this.nextId++,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    if (!res.ok) {
      return {
        isError: true,
        body: { status: res.status, message: res.text.slice(0, 300) },
      };
    }
    const rpc = JSON.parse(res.text);
    if (rpc.error) {
      return {
        isError: true,
        body: { status: 500, code: String(rpc.error.code), message: rpc.error.message },
      };
    }
    const result = rpc.result || {};
    const firstText = result.content?.[0]?.text;
    let body = result.structuredContent;
    if (body === undefined && typeof firstText === 'string') {
      try {
        body = JSON.parse(firstText);
      } catch {
        body = { text: firstText };
      }
    }
    if (!result.isError && (!body || typeof body !== 'object' ||
        (name === 'apply_operations' && !Number.isSafeInteger(body.revision)))) {
      throw new Error(`${name} 响应无效，请先核对文档状态`);
    }
    return { isError: Boolean(result.isError), body };
  }

  async close() {
    if (!this.sessionId) return;
    try {
      await fetch(this.url, {
        method: 'DELETE',
        headers: { 'Mcp-Session-Id': this.sessionId },
      });
    } catch {
      /* best effort */
    }
    this.sessionId = null;
  }
}

async function ensureServerIfNeeded(url, autoStart) {
  // The SES launcher checks the local instance marker and only manages the default endpoint.
  if (!autoStart || url !== DEFAULT_URL) return;
  const located = locateSes();
  if (!located.ok) throw new Error(located.message);
  const starterPath = path.join(located.sesHome, 'scripts', 'mcp', 'start.cjs');
  if (!fs.existsSync(starterPath)) throw new Error('当前 SES 不支持按需启动，请手动启动');
  const { ensureReady, mode } = require(starterPath);
  require(path.join(located.sesHome, 'scripts', 'mcp', 'discovery.cjs')).loadAppsFlag?.();
  await ensureReady(mode, AbortSignal.timeout(mode === 'portable' ? 60000 : 300000));
}

function maybeSpill(outDir, prefix, itemId, data, inlineLimit) {
  const serialized = JSON.stringify(data, null, 2);
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (outDir && bytes > inlineLimit) {
    fs.mkdirSync(outDir, { recursive: true });
    const safeId =
      itemId
        .replace(/[^A-Za-z0-9_.-]/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 64) || 'item';
    const idHash = crypto
      .createHash('sha256')
      .update(itemId)
      .digest('hex')
      .slice(0, 12);
    const outPath = path.resolve(outDir, `${prefix}-${safeId}-${idHash}.json`);
    fs.writeFileSync(outPath, serialized + '\n', 'utf8');
    return { spilled: true, outputPath: outPath, bytes };
  }
  return { spilled: false, data, bytes };
}

function summarizeReport(command, items, extra = {}) {
  const counts = {
    total: items.length,
    succeeded: 0,
    skipped: 0,
    conflict: 0,
    failed: 0,
    wouldApply: 0,
    invalid: 0,
  };
  for (const item of items) {
    if (item.status === 'succeeded') counts.succeeded++;
    else if (item.status === 'skipped-already-applied' || item.status === 'skipped-halted') counts.skipped++;
    else if (item.status === 'conflict') counts.conflict++;
    else if (item.status === 'would-apply') counts.wouldApply++;
    else if (item.status === 'invalid') counts.invalid++;
    else counts.failed++;
  }
  return {
    command,
    timestamp: new Date().toISOString(),
    client: CLIENT_INFO.name,
    counts,
    ...extra,
    items,
  };
}

function collectReferencedNodeIds(operations) {
  const ids = new Set();
  if (!Array.isArray(operations)) return ids;
  for (const op of operations) {
    if (!op || typeof op !== 'object') continue;
    if (typeof op.nodeId === 'string' && op.nodeId) ids.add(op.nodeId);
    if (
      typeof op.parent === 'string' &&
      !['foreword', 'introduction', 'body', 'appendices', 'bibliography'].includes(op.parent)
    ) {
      ids.add(op.parent);
    }
    if (typeof op.position?.before === 'string') ids.add(op.position.before);
    if (typeof op.position?.after === 'string') ids.add(op.position.after);
  }
  return ids;
}

function flattenOutlineIds(outline) {
  const ids = new Set();
  const walk = (nodes) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (node && typeof node === 'object') {
        if (typeof node.nodeId === 'string') ids.add(node.nodeId);
        walk(node.children);
      }
    }
  };
  walk(outline?.foreword?.items);
  walk(outline?.introduction?.items);
  walk(outline?.body);
  walk(outline?.appendices);
  return ids;
}

async function runRead(client, manifest, opts) {
  const outDir = opts['out-dir'] ? path.resolve(opts['out-dir']) : null;
  const inlineLimit = opts['inline-limit'] ? Number(opts['inline-limit']) : DEFAULT_INLINE_LIMIT;
  const results = [];
  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    const id = stableItemId(item, i);
    const action = item.action || (item.nodeId || item.container ? 'node' : 'outline');
    const readOptions = opts['read-only'] || item.readOnly ? { readOnly: true } : {};
    let res;
    if (action === 'metadata') {
      res = await client.callTool('get_document_metadata', { documentId: item.documentId });
    } else if (action === 'node' || action === 'container') {
      res = await client.callTool('get_node', {
        documentId: item.documentId,
        ...(item.nodeId ? { nodeId: item.nodeId } : {}),
        ...(item.container ? { container: item.container } : {}),
        ...readOptions,
        ...(item.view ? { view: item.view } : {}),
        ...(item.includeTableLayout !== undefined ? { includeTableLayout: item.includeTableLayout } : {}),
      });
    } else {
      res = await client.callTool('get_outline', {
        documentId: item.documentId,
        ...(item.maxDepth ? { maxDepth: item.maxDepth } : {}),
        ...(item.include ? { include: item.include } : {}),
        ...readOptions,
      });
    }
    if (res.isError) {
      results.push({ id, documentId: item.documentId, action, status: 'failed', error: res.body });
    } else {
      const payload = maybeSpill(outDir, 'read', id, res.body, inlineLimit);
      results.push({
        id,
        documentId: item.documentId,
        action,
        revision: res.body?.revision,
        ...(res.body?.nodeIdsRepaired ? { nodeIdsRepaired: true } : {}),
        status: 'succeeded',
        bytes: payload.bytes,
        ...(payload.spilled ? { outputPath: payload.outputPath } : { data: payload.data }),
      });
    }
  }
  return summarizeReport('read', results);
}

// A spilled response owns the details. Keep only bounded per-format metadata here.
function summarizeExports(checks) {
  if (!checks) return undefined;
  return Object.fromEntries(Object.entries(checks).map(([format, check]) => {
    const { ok, available, source, problems, truncated } = check;
    const problemCount = check.problemCount ?? problems?.length;
    return [format, { ok, available, source, problemCount, truncated }];
  }));
}

async function runValidate(client, manifest, opts) {
  const outDir = opts['out-dir'] ? path.resolve(opts['out-dir']) : null;
  const inlineLimit = opts['inline-limit'] ? Number(opts['inline-limit']) : DEFAULT_INLINE_LIMIT;
  const results = [];
  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    const id = stableItemId(item, i);
    const summaryOnly = Boolean(opts['summary-only'] || item.summaryOnly);
    const res = await client.callTool('validate_document', {
      documentId: item.documentId,
      ...(summaryOnly ? { summaryOnly: true } : {}),
      ...(item.maxIssues ? { maxIssues: item.maxIssues } : {}),
    });
    if (res.isError) {
      results.push({ id, documentId: item.documentId, status: 'failed', error: res.body });
    } else {
      const payload = maybeSpill(outDir, 'validate', id, res.body, inlineLimit);
      results.push({
        id,
        documentId: item.documentId,
        revision: res.body?.revision,
        status: 'succeeded',
        exports: payload.spilled ? summarizeExports(res.body?.exports) : res.body?.exports,
        ...(res.body?.quality?.summary ? { qualitySummary: res.body.quality.summary } : {}),
        ...(res.body?.problemSummary
          ? { problemSummary: res.body.problemSummary }
          : Array.isArray(res.body?.problems)
            ? { problemCount: res.body.problems.length }
            : {}),
        bytes: payload.bytes,
        ...(payload.spilled ? { outputPath: payload.outputPath } : summaryOnly ? {} : { data: payload.data }),
      });
    }
  }
  return summarizeReport('validate', results);
}

async function runExport(client, manifest, opts) {
  const results = [];
  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    const id = stableItemId(item, i);
    const format = item.format || opts.format || 'docx';
    const overwrite = Boolean(opts.overwrite || item.overwrite);
    const res = await client.callTool('export_document', {
      documentId: item.documentId,
      format,
      ...(item.outputPath ? { outputPath: item.outputPath } : {}),
      ...(overwrite ? { overwrite: true } : {}),
    });
    if (res.isError) {
      results.push({ id, documentId: item.documentId, format, status: 'failed', error: res.body });
    } else {
      results.push({
        id,
        documentId: item.documentId,
        format,
        status: 'succeeded',
        filename: res.body?.filename,
        size: res.body?.size,
        savedTo: res.body?.savedTo,
        downloadUrl: res.body?.downloadUrl,
        warnings: res.body?.warnings ?? [],
      });
    }
  }
  return summarizeReport('export', results);
}

async function runApply(client, manifest, opts) {
  const dryRun = Boolean(opts['dry-run']);
  const stopOnConflict = Boolean(opts['stop-on-conflict']);
  const statePath = opts['state-file'] ? path.resolve(opts['state-file']) : null;
  const state = { succeeded: Object.create(null) };
  if (!dryRun && statePath && fs.existsSync(statePath)) {
    const loaded = readJsonFile(statePath);
    if (!loaded?.succeeded || typeof loaded.succeeded !== 'object' || Array.isArray(loaded.succeeded)) {
      throw new Error('状态文件格式错误，已中止写入');
    }
    Object.assign(state.succeeded, loaded.succeeded);
  }

  const results = [];
  let halted = false;

  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    const id = stableItemId(item, i);
    const payloadHash = applyPayloadHash(item);
    const previous = results.at(-1);
    if (stopOnConflict && (previous?.status === 'conflict' || previous?.error?.status === 409)) {
      halted = true;
    }
    if (halted) {
      results.push({ id, documentId: item.documentId, status: 'skipped-halted' });
      continue;
    }
    if (!dryRun && Object.hasOwn(state.succeeded, id)) {
      const prev = state.succeeded[id];
      if (
        prev &&
        prev.documentId === item.documentId &&
        prev.payloadHash === payloadHash
      ) {
        results.push({
          id,
          documentId: item.documentId,
          status: 'skipped-already-applied',
          previousResult: prev,
        });
      } else {
        results.push({
          id,
          documentId: item.documentId,
          status: 'failed',
          error: {
            status: 409,
            code: 'state-id-mismatch',
            message:
              '状态文件中已存在同 id 记录，但目标文档或修改载荷不一致；请使用新的 id 或核对状态文件后重试',
            expected: { documentId: item.documentId, payloadHash },
            recorded: {
              documentId: prev?.documentId,
              payloadHash: prev?.payloadHash,
            },
          },
        });
      }
      continue;
    }

    if (dryRun) {
      if (
        !Number.isSafeInteger(item.documentId) ||
        item.documentId < 1 ||
        !Number.isSafeInteger(item.baseRevision) ||
        item.baseRevision < 0 ||
        !Array.isArray(item.operations) ||
        item.operations.length === 0
      ) {
        results.push({
          id,
          documentId: item.documentId,
          status: 'invalid',
          reason: '缺少合法的 documentId / baseRevision / operations',
        });
        continue;
      }
      const metaRes = await client.callTool('get_document_metadata', { documentId: item.documentId });
      if (metaRes.isError) {
        results.push({ id, documentId: item.documentId, status: 'failed', error: metaRes.body });
        continue;
      }
      if (metaRes.body?.archivedAt) {
        results.push({
          id,
          documentId: item.documentId,
          status: 'conflict',
          expectedRevision: item.baseRevision,
          actualRevision: metaRes.body.revision,
          reason: '文档已归档，无法写入（预览未写入）',
        });
        continue;
      }
      if (metaRes.body?.revision !== item.baseRevision) {
        results.push({
          id,
          documentId: item.documentId,
          status: 'conflict',
          expectedRevision: item.baseRevision,
          actualRevision: metaRes.body?.revision,
          reason: '文档版本与 baseRevision 不一致（预览未写入）',
        });
        continue;
      }
      const outlineRes = await client.callTool('get_outline', {
        documentId: item.documentId,
        readOnly: true,
      });
      if (outlineRes.isError) {
        if (
          outlineRes.body?.status === 400 &&
          typeof outlineRes.body?.message === 'string' &&
          outlineRes.body.message.includes('readOnly')
        ) {
          const valRes = await client.callTool('validate_document', {
            documentId: item.documentId,
          });
          if (valRes.isError) {
            results.push({ id, documentId: item.documentId, status: 'failed', error: valRes.body });
            continue;
          }
          const valRev = valRes.body?.revision;
          if (valRev !== item.baseRevision) {
            results.push({
              id,
              documentId: item.documentId,
              status: 'conflict',
              expectedRevision: item.baseRevision,
              actualRevision: valRev,
              reason: '文档版本与 baseRevision 不一致（预览未写入）',
            });
            continue;
          }
          const hasMissingId =
            Array.isArray(valRes.body?.problems) &&
            valRes.body.problems.some((p) => p && p.code === 'missing-id');
          results.push({
            id,
            documentId: item.documentId,
            status: 'would-apply',
            baseRevision: item.baseRevision,
            actualRevision: valRev,
            operationCount: item.operations.length,
            ...(hasMissingId ? { nodeIdsRepairRequired: true } : {}),
            note: hasMissingId
              ? '服务端不支持 get_outline readOnly，已回退只读 validate_document；文档存在缺失 nodeId（预览未写入），实际写入前需先通过 get_outline 规范化并刷新 baseRevision / nodeId'
              : '服务端不支持 get_outline readOnly，已回退只读 validate_document（预览未写入，未核对引用节点 id）',
          });
          continue;
        }
        results.push({ id, documentId: item.documentId, status: 'failed', error: outlineRes.body });
        continue;
      }
      const currentRev = outlineRes.body.revision;
      if (currentRev !== item.baseRevision) {
        results.push({
          id,
          documentId: item.documentId,
          status: 'conflict',
          expectedRevision: item.baseRevision,
          actualRevision: currentRev,
          reason: '文档版本与 baseRevision 不一致（预览未写入）',
        });
        continue;
      }
      const outlineIds = flattenOutlineIds(outlineRes.body.outline);
      const refIds = collectReferencedNodeIds(item.operations);
      const missingFromOutline = [...refIds].filter((rid) => !outlineIds.has(rid));
      const notes = [];
      if (outlineRes.body.nodeIdsRepaired) {
        notes.push('文档存在缺失或重复的 nodeId（预览未写入）；实际写入前需先通过 get_outline 规范化并刷新 baseRevision / nodeId');
      }
      if (missingFromOutline.length > 0) {
        notes.push('部分引用 id 不在结构树顶层（可能是段落/容器内节点）');
      }
      results.push({
        id,
        documentId: item.documentId,
        status: 'would-apply',
        baseRevision: item.baseRevision,
        actualRevision: currentRev,
        operationCount: item.operations.length,
        ...(outlineRes.body.nodeIdsRepaired ? { nodeIdsRepairRequired: true } : {}),
        ...(notes.length > 0 ? { note: notes.join('；') } : {}),
        ...(missingFromOutline.length > 0 ? { unverifiedIds: missingFromOutline } : {}),
      });
      continue;
    }

    const res = await client.callTool('apply_operations', {
      documentId: item.documentId,
      baseRevision: item.baseRevision,
      operations: item.operations,
      ...(item.note ? { note: item.note } : {}),
    });
    if (res.isError) {
      if (res.body?.status === 409) {
        results.push({
          id,
          documentId: item.documentId,
          status: 'conflict',
          expectedRevision: item.baseRevision,
          actualRevision: res.body?.revision,
          error: res.body,
        });
      } else {
        results.push({ id, documentId: item.documentId, status: 'failed', error: res.body });
      }
      continue;
    }

    const record = {
      documentId: item.documentId,
      baseRevision: item.baseRevision,
      payloadHash,
      revision: res.body?.revision,
      versionId: res.body?.versionId,
      appliedAt: new Date().toISOString(),
    };
    state.succeeded[id] = record;
    if (statePath) writeJsonAtomic(statePath, state);
    results.push({
      id,
      documentId: item.documentId,
      status: 'succeeded',
      revision: res.body?.revision,
      versionId: res.body?.versionId,
      problemCount: Array.isArray(res.body?.problems) ? res.body.problems.length : 0,
      warnings: res.body?.warnings ?? [],
    });
  }

  return summarizeReport('apply', results, {
    dryRun,
    ...(statePath ? { stateFile: statePath } : {}),
  });
}

async function main() {
  const { command, opts } = parseArgs(process.argv.slice(2));
  const manifest = loadManifest(path.resolve(opts.manifest));
  validateManifest(manifest, command);
  const url = opts.url || process.env.SES_MCP_URL || DEFAULT_URL;

  await ensureServerIfNeeded(url, Boolean(opts['auto-start']));
  const client = new McpHttpClient(url);
  try {
    await client.initialize();
    let report;
    if (command === 'read') report = await runRead(client, manifest, opts);
    else if (command === 'validate') report = await runValidate(client, manifest, opts);
    else if (command === 'export') report = await runExport(client, manifest, opts);
    else report = await runApply(client, manifest, opts);

    if (opts.summary) {
      writeJsonAtomic(opts.summary, report);
    }
    console.log(JSON.stringify(report, null, 2));
    const hasProblems = report.counts.failed > 0 || report.counts.conflict > 0 || report.counts.invalid > 0;
    process.exitCode = hasProblems ? 1 : 0;
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err.message }));
  process.exit(2);
});
