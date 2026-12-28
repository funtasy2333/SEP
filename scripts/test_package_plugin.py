import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('package_plugin', ROOT / 'scripts/package-plugin.py')
MOD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MOD)


class PluginPackagingTest(unittest.TestCase):
    def test_validate_clean_plugin_tree(self):
        errors = MOD.validate_plugin(check_sync=True)
        self.assertEqual(errors, [], f'Unexpected validation errors: {errors}')

    def test_build_all_six_host_archives(self):
        version = MOD.read_json(MOD.PLUGIN_DIR / 'plugin.json')['version']
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            for target in MOD.TARGETS:
                archive = MOD.build_zip(target, out, version)
                self.assertTrue(archive.is_file())
                with zipfile.ZipFile(archive) as zf:
                    names = {n.split('/', 1)[1] for n in zf.namelist()}
                    self.assertFalse(any('wiki/raw/' in n for n in names), f'{target} leaked wiki/raw/')
                    self.assertFalse(any(n.endswith(('.db', '.pdf', '.docx', '.DS_Store')) for n in names))
                    self.assertIn('skills/ses-editor/SKILL.md', names)
                    self.assertIn('skills/standard-expert/SKILL.md', names)
                    self.assertIn('scripts/snapshot.json', names)
                    self.assertIn('bin/ses-plugin-mcp', names)
                    self.assertIn('bin/ses-plugin-mcp.cmd', names)

                    # Executable bit on POSIX bins
                    info = zf.getinfo('ses-standard-expert/bin/ses-plugin-mcp')
                    self.assertEqual((info.external_attr >> 16) & 0o777, 0o755)
                    # Strict CRLF on Windows cmd bins
                    cmd_raw = zf.read('ses-standard-expert/bin/ses-plugin-mcp.cmd')
                    self.assertNotIn(b'\n', cmd_raw.replace(b'\r\n', b''))

                    if target == 'agent-plugin':
                        p = json.loads(zf.read('ses-standard-expert/plugin.json'))
                        m = json.loads(zf.read('ses-standard-expert/mcp.json'))
                        self.assertEqual(set(p) - MOD.AGENT_PLUGIN_ALLOWED_FIELDS, set())
                        self.assertEqual(set(m) - MOD.AGENT_PLUGIN_MCP_ALLOWED_FIELDS, set())
                        self.assertEqual(list(m['mcpServers'].keys()), ['ses'])
                        self.assertNotIn('mcp_config.json', names)
                    elif target == 'antigravity':
                        p = json.loads(zf.read('ses-standard-expert/plugin.json'))
                        self.assertEqual(set(p) - MOD.ANTIGRAVITY_ALLOWED_FIELDS, set())
                        self.assertEqual(p.get('logo'), 'assets/logo.svg')
                        self.assertEqual(len(p.get('suggestedPrompts', [])), 3)
                        self.assertIn('mcp_config.json', names)
                        self.assertIn('rules/AGENTS.md', names)
                        self.assertNotIn('mcp.json', names)
                    elif target == 'codex':
                        self.assertIn('.codex-plugin/plugin.json', names)
                        self.assertIn('.codex-plugin/mcp.json', names)
                        self.assertIn('.agents/plugins/marketplace.json', names)
                        self.assertNotIn('plugin.json', names)
                    elif target == 'claude-code':
                        self.assertIn('.claude-plugin/plugin.json', names)
                        self.assertIn('.claude-plugin/mcp.json', names)
                        self.assertIn('.claude-plugin/marketplace.json', names)
                        self.assertNotIn('plugin.json', names)
                    elif target == 'workbuddy':
                        self.assertIn('.codebuddy-plugin/plugin.json', names)
                        self.assertIn('.codebuddy-plugin/mcp.json', names)
                        self.assertIn('.codebuddy-plugin/marketplace.json', names)
                        self.assertNotIn('plugin.json', names)


if __name__ == '__main__':
    unittest.main()
