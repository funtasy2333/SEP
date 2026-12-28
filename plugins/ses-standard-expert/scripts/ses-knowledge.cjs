#!/usr/bin/env node
'use strict';

/**
 * 知识目录与用户可写经验库解析/检索工具。
 * 隔离三类目录：
 *   1. 随包公开概念库：<PLUGIN_ROOT>/wiki/concepts/（只读）
 *   2. 外部受限原文库：SES_KNOWLEDGE_DIR -> ~/.ses/plugin-config.json (knowledgeDir)（只读，不随包分发）
 *   3. 用户可写经验库：SES_USER_KNOWLEDGE_DIR -> ~/.ses/plugin-config.json (userKnowledgeDir) -> ~/.ses/standard-expert/
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PLUGIN_ROOT, loadPluginConfig } = require('./ses-locate.cjs');

function countMarkdownFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return 0;
  let count = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) count++;
    }
  }
  return count;
}

function resolveKnowledgeDirs(options = {}) {
  const env = options.env || process.env;
  const homeDir = options.homeDir || os.homedir();
  const pluginRoot = options.pluginRoot || PLUGIN_ROOT;
  const { configPath, config } = loadPluginConfig(env, homeDir);

  const conceptsDir = path.join(pluginRoot, 'wiki', 'concepts');
  const indexFile = path.join(pluginRoot, 'wiki', 'INDEX.md');

  const rawDir =
    env.SES_KNOWLEDGE_DIR?.trim() ||
    (typeof config.knowledgeDir === 'string' ? config.knowledgeDir.trim() : '') ||
    null;
  const rawResolved = rawDir ? path.resolve(rawDir) : null;
  const rawExists = Boolean(rawResolved && fs.existsSync(rawResolved));

  const userDir =
    env.SES_USER_KNOWLEDGE_DIR?.trim() ||
    (typeof config.userKnowledgeDir === 'string' ? config.userKnowledgeDir.trim() : '') ||
    path.join(homeDir, '.ses', 'standard-expert');
  const userResolved = path.resolve(userDir);

  return {
    configPath,
    conceptsDir,
    indexFile,
    conceptCount: countMarkdownFiles(conceptsDir),
    rawDir: rawResolved,
    rawConfigured: Boolean(rawResolved),
    rawAvailable: rawExists,
    rawFileCount: rawExists ? countMarkdownFiles(rawResolved) : 0,
    userDir: userResolved,
    userExists: fs.existsSync(userResolved),
    userFileCount: countMarkdownFiles(userResolved),
  };
}

function searchDir(dir, query, maxHits = 20) {
  if (!dir || !fs.existsSync(dir)) return [];
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits = [];
  const stack = [dir];
  while (stack.length > 0 && hits.length < maxHits) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (hits.length >= maxHits) break;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!entry.isFile() || !/\.(md|txt)$/i.test(entry.name)) continue;
      let text;
      try {
        text = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      const lowerName = entry.name.toLowerCase();
      const lowerText = text.toLowerCase();
      const at = lowerText.indexOf(needle);
      if (at >= 0 || lowerName.includes(needle)) {
        const start = at >= 0 ? Math.max(0, at - 40) : 0;
        const snippet = text.slice(start, start + 140).replace(/\s+/g, ' ').trim();
        hits.push({
          file: path.relative(dir, full).replaceAll('\\', '/'),
          fullPath: full,
          snippet,
        });
      }
    }
  }
  return hits;
}

function findKnowledge(query, options = {}) {
  const dirs = resolveKnowledgeDirs(options);
  const conceptHits = searchDir(dirs.conceptsDir, query, 15);
  const rawHits = dirs.rawAvailable ? searchDir(dirs.rawDir, query, 15) : [];
  const userHits = dirs.userExists ? searchDir(dirs.userDir, query, 10) : [];
  const basisSufficient = rawHits.length > 0;
  return {
    query,
    rawConfigured: dirs.rawConfigured,
    rawAvailable: dirs.rawAvailable,
    basisSufficient,
    ...(basisSufficient
      ? {}
      : {
          warning: dirs.rawAvailable
            ? '外部本地知识目录中未命中相关原文；请勿将未核实内容作为审查依据。'
            : '未配置或无法访问外部本地知识目录（SES_KNOWLEDGE_DIR / knowledgeDir），当前仅检索随包概念索引；涉及标准条文原文或技术指标时依据不足。',
        }),
    concepts: conceptHits,
    raw: rawHits,
    userKnowledge: userHits,
  };
}

function initUserDir(options = {}) {
  const dirs = resolveKnowledgeDirs(options);
  const sessionsDir = path.join(dirs.userDir, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  const patternsFile = path.join(dirs.userDir, 'accumulated-patterns.md');
  if (!fs.existsSync(patternsFile)) {
    fs.writeFileSync(
      patternsFile,
      '# 专家知识积累库\n\n> 本目录独立于插件缓存，升级或卸载插件均完整保留。\n',
      'utf8',
    );
  }
  const proposedFile = path.join(dirs.userDir, 'proposed-rule-updates.md');
  if (!fs.existsSync(proposedFile)) {
    fs.writeFileSync(
      proposedFile,
      '# 待提炼为正式规则的候选条目\n\n',
      'utf8',
    );
  }
  return { ok: true, userDir: dirs.userDir, sessionsDir, patternsFile, proposedFile };
}

module.exports = { resolveKnowledgeDirs, findKnowledge, initUserDir };

if (require.main === module) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'status') {
    console.log(JSON.stringify(resolveKnowledgeDirs(), null, 2));
  } else if (cmd === 'find') {
    const query = rest.join(' ').trim();
    if (!query) {
      console.error('用法：node scripts/ses-knowledge.cjs find <关键词>');
      process.exit(2);
    }
    console.log(JSON.stringify(findKnowledge(query), null, 2));
  } else if (cmd === 'init-user-dir') {
    console.log(JSON.stringify(initUserDir(), null, 2));
  } else {
    console.error('用法：node scripts/ses-knowledge.cjs <status|find <query>|init-user-dir>');
    process.exit(2);
  }
}
