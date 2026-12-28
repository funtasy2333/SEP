#!/usr/bin/env node
/**
 * 单一来源同步脚本：复用 `docs/wp9-authoring-reference.md` 与
 * `packages/shared/src/ir/authoringReferenceIndex.ts` 生成 Skill 按需参考文件。
 *
 * 用法：
 *   node scripts/plugin/sync-authoring-refs.mjs          # 重新生成
 *   node scripts/plugin/sync-authoring-refs.mjs --check  # 仅校验无漂移
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
  AUTHORING_REFERENCE_TOPICS,
  sliceAuthoringReference,
} = require('../../packages/shared/src/ir/authoringReferenceIndexCore.cjs');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SOURCE_MD = join(ROOT, 'docs/wp9-authoring-reference.md');
const OUT_DIR = join(ROOT, 'plugins/ses-standard-expert/skills/ses-editor/references/authoring');
const CHECK_ONLY = process.argv.includes('--check');

function filenameFor(topic) {
  return `${topic.replaceAll('_', '-')}.md`;
}

function buildExpected() {
  const source = readFileSync(SOURCE_MD, 'utf8');
  const expected = new Map();
  for (const topic of AUTHORING_REFERENCE_TOPICS) {
    if (topic === 'full') continue;
    const body = sliceAuthoringReference(source, topic);
    const header = [
      '<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->',
      '<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->',
      '',
    ].join('\n');
    expected.set(filenameFor(topic), `${header}${body.trim()}\n`);
  }
  return expected;
}

const expected = buildExpected();

if (CHECK_ONLY) {
  const diffs = [];
  if (!existsSync(OUT_DIR)) {
    console.error(`缺失目录：${OUT_DIR}`);
    process.exit(1);
  }
  const actualFiles = new Set(readdirSync(OUT_DIR).filter((name) => name.endsWith('.md')));
  for (const [name, content] of expected) {
    const file = join(OUT_DIR, name);
    if (!existsSync(file)) {
      diffs.push(`缺少文件：${name}`);
      continue;
    }
    const actual = readFileSync(file, 'utf8');
    if (actual !== content) {
      diffs.push(`内容漂移：${name}`);
    }
    actualFiles.delete(name);
  }
  for (const extra of actualFiles) {
    diffs.push(`多余文件：${extra}`);
  }
  if (diffs.length > 0) {
    console.error('写作参考同步检查失败：');
    for (const d of diffs) console.error(`  - ${d}`);
    console.error('请运行：node scripts/plugin/sync-authoring-refs.mjs');
    process.exit(1);
  }
  console.log(`OK: ${expected.size} 个写作参考分片与 docs/wp9-authoring-reference.md 完全一致。`);
  process.exit(0);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const name of readdirSync(OUT_DIR)) {
  if (name.endsWith('.md') && !expected.has(name)) {
    rmSync(join(OUT_DIR, name));
  }
}
for (const [name, content] of expected) {
  writeFileSync(join(OUT_DIR, name), content, 'utf8');
}
console.log(`已生成 ${expected.size} 个写作参考分片 -> ${OUT_DIR}`);
