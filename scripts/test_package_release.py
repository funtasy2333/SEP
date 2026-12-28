import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]

class Packages(unittest.TestCase):
    def test_macos_portable_archives_include_an_executable_node(self):
        spec = importlib.util.spec_from_file_location('package_release', ROOT / 'scripts/package-release.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as temp:
            stage = Path(temp) / 'runtime'
            for name in ('node', 'LICENSE.node', 'server/package.json', 'server/dist/main.js', 'client/index.html',
                         'server/node_modules/better-sqlite3/build/Release/better_sqlite3.node'):
                target = stage / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b'fixture')
            archive = module.build_archive('macos', Path(temp), macos_runtime=stage)
            self.assertEqual(archive.name, f'SES-{module.VERSION}-macos-arm64.zip')
            with zipfile.ZipFile(archive) as z:
                self.assertEqual({name.split('/')[0] for name in z.namelist()}, {'SES'})
                self.assertIn('SES/启动SES.command', z.namelist())
                self.assertNotIn('SES/pnpm-lock.yaml', z.namelist())
                self.assertEqual(z.getinfo('SES/.ses-runtime/node').external_attr >> 16 & 0o777, 0o755)
                self.assertEqual(json.loads(z.read('SES/ses-build.json'))['runtime'], 'macos-arm64')

    def test_windows_portable_archive_contains_the_runtime_without_build_tools(self):
        spec = importlib.util.spec_from_file_location('package_release', ROOT / 'scripts/package-release.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as temp:
            stage = Path(temp) / 'runtime'
            names = {
                'node.exe', 'LICENSE.node', 'server/package.json', 'server/dist/main.js',
                'client/index.html', 'client/assets/main.js',
                'server/node_modules/better-sqlite3/build/Release/better_sqlite3.node',
            }
            for name in names | {'server/node_modules/.bin/tool.cmd', 'server/node_modules/.modules.yaml'}:
                target = stage / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b'fixture')
            archive = module.build_archive('windows', Path(temp), windows_runtime=stage)
            with zipfile.ZipFile(archive) as z:
                self.assertEqual({name.split('/')[0] for name in z.namelist()}, {'SES'})
                self.assertEqual(archive.name, f'SES-{module.VERSION}-windows.zip')
                entries = {name.split('/', 1)[1] for name in z.namelist()}
                self.assertEqual({name.removeprefix('.ses-runtime/') for name in entries if name.startswith('.ses-runtime/')}, names)
                self.assertIn('启动SES.cmd', entries)
                self.assertIn('scripts/apply-update.cjs', entries)
                self.assertNotIn('pnpm-lock.yaml', entries)
                self.assertNotIn('packages/server/data/ses.db', entries)
                info = json.loads(z.read('SES/ses-build.json'))
                self.assertEqual(info['runtime'], 'windows-x64')

    def test_windows_mcp_checks_upgrade_lock_before_resolving_node(self):
        raw = (ROOT / 'ses-mcp.cmd').read_bytes()
        self.assertNotIn(b'\n', raw.replace(b'\r\n', b''))
        guard = raw.split(b'set "SES_NODE=', 1)[0]
        self.assertIn(b'if exist "%~dp0.ses-update\\lock"', guard)
        self.assertIn(b'exit /b 1', guard)
        self.assertIn(b'>&2', guard)

    def test_runtime_archives(self):
        spec = importlib.util.spec_from_file_location('package_release', ROOT / 'scripts/package-release.py')
        self.assertTrue(Path(spec.origin).exists(), 'release packager is missing')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as temp:
            for platform in ('windows', 'macos'):
                archive = module.build_archive(platform, Path(temp))
                self.assertEqual(archive.name, f'SES-{module.VERSION}-{platform}.zip')
                with zipfile.ZipFile(archive) as z:
                    self.assertEqual({name.split('/')[0] for name in z.namelist()}, {'SES'})
                    names = [n.split('/', 1)[1] for n in z.namelist()]
                    self.assertIn('packages/server/resources/authoring-reference.md', names)
                    self.assertIn('packages/client/src/main.ts', names)
                    self.assertIn('pnpm-lock.yaml', names)
                    self.assertFalse(any(n.startswith(('docs/', 'spike/', '.git/', 'output/')) for n in names))
                    self.assertFalse(any('node_modules/' in n or n.endswith(('.db', '.spec.ts', '.test.ts')) for n in names))
                    self.assertFalse(any('/__tests__/' in n or '/__fixtures__/' in n for n in names))
                    entry = 'ses-mcp.command' if platform == 'macos' else 'ses-mcp.cmd'
                    self.assertIn(entry, names)
                    self.assertIn('packages/server/src/mcp/generated/view-shell.ts', names)
                    self.assertEqual({name for name in names if name.startswith('scripts/mcp/')},
                                     {'scripts/mcp/' + name for name in ('discovery.cjs', 'start.cjs', 'upstream.cjs', 'snapshot.json')})
                    self.assertIn('scripts/apply-update.cjs', names)
                    self.assertIn('ses-build.json', names)
                    self.assertIn('使用说明.md', names)
                    info = json.loads(z.read('SES/ses-build.json').decode('utf-8'))
                    self.assertEqual(set(info), {'version', 'channel', 'commit', 'builtAt'})
                    self.assertEqual((info['version'], info['channel']), (module.VERSION, 'stable'))
                    self.assertTrue(info['commit'] is None or len(info['commit']) == 40)
                    guide = z.read('SES/使用说明.md').decode('utf-8')
                    for text in ('设置 → 升级 / 退出', '关闭网页不会退出 SES', '稳定版', '每次提交', 'output/upgrade-backups/', '不支持降级'):
                        self.assertIn(text, guide)
                    if platform == 'macos':
                        self.assertIn('启动SES.command', names)
                        self.assertNotIn('启动SES.cmd', names)
                        self.assertIn('scripts/ses-upgrade.sh', names)
                        self.assertNotIn('scripts/ses-upgrade.ps1', names)
                        self.assertNotIn('scripts/run-detached.cjs', names)
                        upgrade = next(i for i in z.infolist() if i.filename.endswith('scripts/ses-upgrade.sh'))
                        self.assertEqual((upgrade.external_attr >> 16) & 0o777, 0o755)
                        command = next(i for i in z.infolist() if i.filename.endswith('启动SES.command'))
                        self.assertEqual((command.external_attr >> 16) & 0o777, 0o755)
                    else:
                        self.assertIn('启动SES.cmd', names)
                        self.assertNotIn('启动SES.command', names)
                        self.assertIn('scripts/ses-windows.ps1', names)
                        self.assertIn('scripts/ses-upgrade.ps1', names)
                        self.assertIn('scripts/run-detached.cjs', names)
                        self.assertNotIn('scripts/ses-upgrade.sh', names)

    def test_version_override_and_commit(self):
        spec = importlib.util.spec_from_file_location('package_release', ROOT / 'scripts/package-release.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as temp:
            archive = module.build_archive('macos', Path(temp), '9.9.9-preview', 'a' * 40)
            self.assertEqual(archive.name, 'SES-9.9.9-preview-macos.zip')
            with zipfile.ZipFile(archive) as z:
                info = json.loads(z.read('SES/ses-build.json').decode('utf-8'))
                self.assertEqual((info['version'], info['channel'], info['commit']), ('9.9.9-preview', 'stable', 'a' * 40))
                self.assertIn('SES 9.9.9 Preview', z.read('SES/使用说明.md').decode('utf-8'))
        # command line: --version overrides, --print-version reflects it; GITHUB_SHA wins over the checkout.
        script = str(ROOT / 'scripts/package-release.py')
        env = {**os.environ, 'GITHUB_SHA': 'b' * 40}
        printed = subprocess.run([sys.executable, script, '--version', '9.9.9-preview', '--print-version'], capture_output=True, text=True, check=True)
        self.assertEqual(printed.stdout.strip(), '9.9.9-preview')
        with tempfile.TemporaryDirectory() as temp:
            subprocess.run([sys.executable, script, '--version', '9.9.9-preview', '--output', temp], capture_output=True, text=True, check=True, env=env)
            self.assertEqual(sorted(p.name for p in Path(temp).iterdir()), ['SES-9.9.9-preview-macos.zip', 'SES-9.9.9-preview-windows.zip'])
            with zipfile.ZipFile(Path(temp) / 'SES-9.9.9-preview-windows.zip') as z:
                self.assertEqual(json.loads(z.read('SES/ses-build.json'))['commit'], 'b' * 40)

if __name__ == '__main__':
    unittest.main()
