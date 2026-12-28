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

    def test_extract_format_first_line_indent_units(self):
        import sys
        import types
        from unittest.mock import patch
        import xml.etree.ElementTree as ET

        docx_mod = types.ModuleType('docx')
        docx_mod.Document = object
        shared_mod = types.ModuleType('docx.shared')
        for attr in ('Pt', 'Cm', 'Mm', 'Inches', 'Emu'):
            setattr(shared_mod, attr, object)
        enum_mod = types.ModuleType('docx.enum')
        enum_text_mod = types.ModuleType('docx.enum.text')
        enum_text_mod.WD_ALIGN_PARAGRAPH = object
        enum_table_mod = types.ModuleType('docx.enum.table')
        enum_table_mod.WD_TABLE_ALIGNMENT = object

        stubs = {
            'docx': docx_mod,
            'docx.shared': shared_mod,
            'docx.enum': enum_mod,
            'docx.enum.text': enum_text_mod,
            'docx.enum.table': enum_table_mod,
        }
        script_path = ROOT / 'plugins/ses-standard-expert/skills/doc-format-review/scripts/extract_format.py'
        prev_dont_write = sys.dont_write_bytecode
        sys.dont_write_bytecode = True
        try:
            with patch.dict(sys.modules, stubs):
                spec = importlib.util.spec_from_file_location('extract_format_under_test', script_path)
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
        finally:
            sys.dont_write_bytecode = prev_dont_write

        ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

        def make_para(xml_str):
            return types.SimpleNamespace(_element=ET.fromstring(xml_str))

        # 1. XML w:firstLine is in twips (567 twips ~= 10.0 mm)
        p_twips = make_para(f'<w:p xmlns:w="{ns}"><w:pPr><w:ind w:firstLine="567"/></w:pPr></w:p>')
        pf_none = types.SimpleNamespace(first_line_indent=None)
        self.assertEqual(
            mod.get_first_line_indent(p_twips, pf_none),
            {'value': 10.0, 'unit': 'mm', 'raw': 'firstLine=567'},
        )

        # 2. firstLineChars takes precedence over firstLine
        p_chars = make_para(f'<w:p xmlns:w="{ns}"><w:pPr><w:ind w:firstLineChars="200" w:firstLine="420"/></w:pPr></w:p>')
        self.assertEqual(
            mod.get_first_line_indent(p_chars, pf_none),
            {'value': 2.0, 'unit': '字符', 'raw': 'firstLineChars=200'},
        )

        # 3. Fallback to python-docx pf.first_line_indent (EMU: 360000 EMU ~= 10.0 mm)
        p_empty = make_para(f'<w:p xmlns:w="{ns}"/>')
        pf_emu = types.SimpleNamespace(first_line_indent=360000)
        self.assertEqual(
            mod.get_first_line_indent(p_empty, pf_emu),
            {'value': 10.0, 'unit': 'mm', 'raw': None},
        )


if __name__ == '__main__':
    unittest.main()
