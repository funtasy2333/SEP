#!/usr/bin/env node
'use strict';

/**
 * 只读迁移检测工具：扫描 Codex / Claude Code / Antigravity / WorkBuddy 中
 * 是否已安装旧版独立 `standard-expert` 插件或手动配置的 `ses` MCP 服务，
 * 给出防重复触发与防重复注册的迁移/回退建议。绝不修改任何用户配置文件。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function readJsonSafe(filePath) {
  const text = readTextSafe(filePath);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function scanInstall(homeDir = os.homedir()) {
  const findings = [];

  // Codex
  const codexOldPlugin = path.join(homeDir, '.codex', 'plugins', 'cache', 'standard-expert-marketplace');
  if (fs.existsSync(codexOldPlugin)) {
    findings.push({
      host: 'codex',
      kind: 'legacy-plugin',
      name: 'standard-expert@standard-expert-marketplace',
      path: codexOldPlugin,
      action: '安装 ses-standard-expert 后停用或卸载旧版独立 standard-expert 插件，避免技能重复触发。',
    });
  }
  const codexConfig = path.join(homeDir, '.codex', 'config.toml');
  const codexText = readTextSafe(codexConfig);
  if (codexText && /^\s*\[\s*mcp_servers\s*\.\s*(?:ses|"ses"|'ses')\s*\]\s*(?:#.*)?$/m.test(codexText)) {
    findings.push({
      host: 'codex',
      kind: 'manual-mcp',
      name: 'ses',
      path: codexConfig,
      action: '启用一体化插件后，移除或注释手动 [mcp_servers.ses] 段，避免重复注册两个 SES 服务。',
    });
  }

  // Claude Code
  const claudePluginCache = path.join(homeDir, '.claude', 'plugins', 'cache', 'standard-expert-marketplace');
  if (fs.existsSync(claudePluginCache)) {
    findings.push({
      host: 'claude-code',
      kind: 'legacy-plugin',
      name: 'standard-expert@standard-expert-marketplace',
      path: claudePluginCache,
      action: '运行 claude plugin uninstall standard-expert@standard-expert-marketplace（或停用），避免重复触发技能。',
    });
  }
  const claudeJson = path.join(homeDir, '.claude.json');
  const claudeData = readJsonSafe(claudeJson);
  if (claudeData?.mcpServers?.ses) {
    findings.push({
      host: 'claude-code',
      kind: 'manual-mcp',
      name: 'ses',
      path: claudeJson,
      action: '从 mcpServers 中移除手动 ses 条目，由插件统一管理；回退时可恢复该条目。',
    });
  }

  // Antigravity
  const agyOldPlugin = path.join(homeDir, '.gemini', 'config', 'plugins', 'standard-expert');
  if (fs.existsSync(agyOldPlugin)) {
    findings.push({
      host: 'antigravity',
      kind: 'legacy-plugin',
      name: 'standard-expert',
      path: agyOldPlugin,
      action: '在 Customizations/Plugins 中停用或卸载旧版 standard-expert，再启用 ses-standard-expert。',
    });
  }
  const agyMcp = path.join(homeDir, '.gemini', 'config', 'mcp_config.json');
  const agyData = readJsonSafe(agyMcp);
  if (agyData?.mcpServers?.ses) {
    findings.push({
      host: 'antigravity',
      kind: 'manual-mcp',
      name: 'ses',
      path: agyMcp,
      action: '从全局 mcp_config.json 移除手动 ses 条目，避免与插件内 mcp_config.json 冲突。',
    });
  }

  // WorkBuddy
  const wbOldPlugin = path.join(homeDir, '.workbuddy', 'plugins', 'marketplaces', 'standard-expert-marketplace');
  if (fs.existsSync(wbOldPlugin)) {
    findings.push({
      host: 'workbuddy',
      kind: 'legacy-plugin',
      name: 'standard-expert-marketplace',
      path: wbOldPlugin,
      action: '停用旧版 standard-expert 插件，再安装启用 ses-standard-expert。',
    });
  }
  const wbMcp = path.join(homeDir, '.workbuddy', 'mcp.json');
  const wbData = readJsonSafe(wbMcp);
  if (wbData?.mcpServers?.ses) {
    findings.push({
      host: 'workbuddy',
      kind: 'manual-mcp',
      name: 'ses',
      path: wbMcp,
      action: '移除手动 ses 条目，由一体化插件单一注册 ses MCP 服务。',
    });
  }

  return {
    homeDir,
    readOnly: true,
    findingCount: findings.length,
    findings,
    rollbackNote: '停用或卸载 ses-standard-expert 不会删除文档、数据库、外部知识目录或用户经验库；回退时重新启用旧插件或恢复手动 MCP 条目即可。',
  };
}

module.exports = { scanInstall };

if (require.main === module) {
  const report = scanInstall();
  const formatIdx = process.argv.indexOf('--format');
  const format = formatIdx >= 0 ? process.argv[formatIdx + 1] : 'json';
  if (format === 'markdown') {
    console.log('# SES 插件迁移检测报告（只读）\n');
    if (report.findingCount === 0) {
      console.log('未检测到冲突的旧版独立 `standard-expert` 插件或手动 `ses` MCP 配置。');
    } else {
      console.log(`检测到 ${report.findingCount} 项需注意的已有配置：\n`);
      console.log('| 宿主 | 类型 | 名称 | 路径 | 建议操作 |');
      console.log('| --- | --- | --- | --- | --- |');
      for (const f of report.findings) {
        console.log(`| ${f.host} | ${f.kind} | \`${f.name}\` | \`${f.path}\` | ${f.action} |`);
      }
    }
    console.log(`\n> ${report.rollbackNote}`);
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
}
