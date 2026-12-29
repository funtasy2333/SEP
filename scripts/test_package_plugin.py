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

    def test_codex_marketplace_matches_standalone_distribution(self):
        self.assertEqual(MOD.check_codex_marketplace(), [])
        self.assertTrue((MOD.CODEX_DIR / '.codex-plugin/plugin.json').is_file())
        for name in ('plugin.json', 'mcp.json', '.mcp.json', 'mcp_config.json'):
            self.assertFalse((MOD.CODEX_DIR / name).exists(), name)

    def test_detect_windows_home_in_markdown_and_json(self):
        for value in (r'C:\Users\张三\file', r'D:\\Users\\name', 'c:/users/name/document'):
            self.assertTrue(any(pattern.search(value) for pattern in MOD.ABS_PATH_PATTERNS), value)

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
                    self.assertEqual(len(names), len(zf.namelist()), 'duplicate ZIP entry')
                    self.assertIn('rules/AGENTS.md', names)
                    self.assertEqual('AGENTS.md' in names, target != 'antigravity')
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

                    if target in ('workbuddy', 'universal'):
                        root = json.loads(zf.read('ses-standard-expert/.mcp.json'))
                        buddy = json.loads(zf.read('ses-standard-expert/.codebuddy-plugin/mcp.json'))
                        self.assertEqual(root, buddy)
                        self.assertEqual(list(root['mcpServers']), ['ses'])
                    else:
                        self.assertNotIn('.mcp.json', names)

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
                        self.assertIn('skills/standard-review/references/input-preparation.md', names)
                        review = zf.read('ses-standard-expert/skills/standard-review/SKILL.md')
                        self.assertIn(b'references/input-preparation.md', review)
                        self.assertIn(b'review-to-edit-loop.md', review[:24000])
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

    @unittest.skipUnless(importlib.util.find_spec('docx'), 'requires python-docx')
    def test_extract_real_landscape_document_with_blank_paragraphs(self):
        import subprocess
        import sys
        from docx import Document
        from docx.enum.section import WD_ORIENT
        from docx.enum.table import WD_TABLE_ALIGNMENT
        from docx.shared import Mm, Pt

        document = Document()
        section = document.sections[0]
        section.orientation = WD_ORIENT.LANDSCAPE
        section.page_width, section.page_height = Mm(297), Mm(210)
        table = document.add_table(rows=1, cols=1)
        table.alignment = WD_TABLE_ALIGNMENT.LEFT
        fmt = document.add_paragraph('第一段').paragraph_format
        fmt.line_spacing = 10.0
        fmt.space_before = fmt.space_after = Pt(0)
        fmt.left_indent = Mm(0)
        for _ in range(32):
            document.add_paragraph()
        document.add_paragraph('第二段')
        with tempfile.TemporaryDirectory() as tmp:
            fixture = Path(tmp) / 'layout.docx'
            document.save(fixture)
            script = MOD.PLUGIN_DIR / 'skills/doc-format-review/scripts/extract_format.py'
            result = json.loads(subprocess.check_output([sys.executable, script, fixture]))
        self.assertEqual(result['page_setup'][0]['paper_size'], 'A4')
        self.assertEqual(result['tables'][0]['alignment'], str(WD_TABLE_ALIGNMENT.LEFT))
        self.assertEqual(result['paragraphs_shown'], 2)
        self.assertEqual([p['index'] for p in result['paragraphs']], [0, 33])
        first = result['paragraphs'][0]
        self.assertEqual(first['line_spacing']['value'], '10.0倍')
        for key in ('space_before_pt', 'space_after_pt', 'left_indent_mm'):
            self.assertEqual(first[key], 0)

    def _load_extract_format(self):
        import enum
        import sys
        import types
        from unittest.mock import patch

        class FakeLineSpacing(enum.IntEnum):
            SINGLE = 0
            ONE_POINT_FIVE = 1
            DOUBLE = 2
            AT_LEAST = 3
            EXACTLY = 4
            MULTIPLE = 5

            def __str__(self):
                return f'{self.name} ({int(self)})'

        docx_mod = types.ModuleType('docx')
        docx_mod.Document = object
        shared_mod = types.ModuleType('docx.shared')
        for attr in ('Pt', 'Cm', 'Mm', 'Inches', 'Emu'):
            setattr(shared_mod, attr, object)
        enum_mod = types.ModuleType('docx.enum')
        enum_text_mod = types.ModuleType('docx.enum.text')
        enum_text_mod.WD_ALIGN_PARAGRAPH = object
        enum_text_mod.WD_LINE_SPACING = FakeLineSpacing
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
        return mod, FakeLineSpacing

    def test_extract_format_first_line_indent_units(self):
        import types
        import xml.etree.ElementTree as ET

        mod, _ = self._load_extract_format()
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

    def test_extract_format_line_spacing_rules(self):
        import types

        mod, FakeLineSpacing = self._load_extract_format()

        # Raw numeric fallback matches python-docx WD_LINE_SPACING values (AT_LEAST=3, EXACTLY=4, MULTIPLE=5)
        self.assertEqual(
            mod.get_line_spacing_info(types.SimpleNamespace(line_spacing=254000, line_spacing_rule=3)),
            {'rule': '最小值', 'value': '20.0磅'},
        )
        self.assertEqual(
            mod.get_line_spacing_info(types.SimpleNamespace(line_spacing=1.2, line_spacing_rule=5)),
            {'rule': '多倍行距', 'value': '1.2倍'},
        )
        self.assertEqual(
            mod.get_line_spacing_info(types.SimpleNamespace(line_spacing=355600, line_spacing_rule=4)),
            {'rule': '固定值', 'value': '28.0磅'},
        )

        # Enum instances (whose str() is e.g. "MULTIPLE (5)")
        self.assertEqual(
            mod.get_line_spacing_info(types.SimpleNamespace(line_spacing=1.5, line_spacing_rule=FakeLineSpacing.MULTIPLE)),
            {'rule': '多倍行距', 'value': '1.5倍'},
        )
        self.assertEqual(
            mod.get_line_spacing_info(types.SimpleNamespace(line_spacing=254000, line_spacing_rule=FakeLineSpacing.AT_LEAST)),
            {'rule': '最小值', 'value': '20.0磅'},
        )


if __name__ == '__main__':
    unittest.main()
