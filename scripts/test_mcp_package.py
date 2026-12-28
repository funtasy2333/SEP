"""Exercise the portable launcher without installing packages or starting SES."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
import zipfile

from test_apply_update import NODE, ROOT, WINDOWS, package_release, run_apply, snapshot, write, write_plan

MCP = {'scripts/ses-mcp.cjs', 'scripts/mcp/discovery.cjs', 'scripts/mcp/start.cjs',
       'scripts/mcp/upstream.cjs', 'scripts/mcp/snapshot.json'}


def portable(base, platform, native=False):
    runtime = base / 'runtime'
    for name in ('node.exe' if platform == 'windows' else 'node', 'LICENSE.node', 'server/package.json',
                 'server/dist/main.js', 'client/index.html',
                 'server/node_modules/better-sqlite3/build/Release/better_sqlite3.node'):
        write(runtime / name, 'runtime fixture')
    if native:
        shutil.copy2(NODE, runtime / ('node.exe' if WINDOWS else 'node'))
    return package_release.build_archive(platform, base, commit='a' * 40, **{platform + '_runtime': runtime})


class McpPackage(unittest.TestCase):
    def test_offline_package_and_upgrade_inventory(self):
        for platform, entry in [('macos', 'ses-mcp.command'), ('windows', 'ses-mcp.cmd')]:
            with self.subTest(platform=platform), tempfile.TemporaryDirectory() as tmp:
                base = Path(tmp)
                staging = base / 'staging'
                with zipfile.ZipFile(portable(base, platform)) as archive:
                    inventory = {name.split('/', 1)[1] for name in archive.namelist()}
                    self.assertIn('scripts/mcp/snapshot.json', inventory)
                    self.assertEqual({p for p in inventory if 'mcp' in p}, MCP | {entry})
                    self.assertFalse(any(p.startswith(('.env', '.ses-run/', '.ses-update/', 'output/', 'packages/'))
                                         for p in inventory))
                    if platform == 'macos':
                        self.assertEqual(archive.getinfo('SES/' + entry).external_attr >> 16 & 0o777, 0o755)
                    else:
                        self.assertNotIn(b'\n', archive.read('SES/' + entry).replace(b'\r\n', b''))
                    archive.extractall(staging)
                root = base / 'SES [旧版] 中文'
                db = write(root / 'packages/server/data/ses.db', 'existing db')
                write(root / '.env', 'LOCAL=1')
                write(root / '.ses-runtime/old', 'previous runtime')
                write(root / 'ses-build.json', '{"version":"0.4.1-preview"}')
                before_db = db.read_bytes()
                before = snapshot(root)
                plan = write_plan(root, platform, fromVersion='0.4.1-preview', channel='stable')
                packaged = snapshot(staging / 'SES')[0]
                run_apply('backup-db', '--root', root)
                run_apply('apply', '--root', root, '--staging', staging, '--plan', plan)
                upgraded = {name: value for name, value in snapshot(root)[0].items()
                            if name not in ('.env', 'packages/server/data/ses.db')}
                self.assertEqual(packaged, upgraded)
                self.assertEqual(before_db, db.read_bytes())
                write(db, 'failed migration')
                run_apply('rollback', '--root', root)
                run_apply('restore-db', '--root', root)
                after_rollback_db = db.read_bytes()
                self.assertEqual(before_db, after_rollback_db)
                self.assertEqual(before, snapshot(root))

    def test_native_offline_entry(self):
        if subprocess.check_output([NODE, '-p', 'process.config.variables.node_shared']).strip() == b'true':
            self.skipTest('Requires standalone Node.js (set SES_NODE to the official binary)')
        with tempfile.TemporaryDirectory(prefix='SES [测试] 中文 ') as tmp:
            base = Path(tmp)
            platform = 'windows' if WINDOWS else 'macos'
            with zipfile.ZipFile(portable(base, platform, native=True)) as archive:
                archive.extractall(base)
                if not WINDOWS:
                    for name in ('SES/.ses-runtime/node', 'SES/ses-mcp.command'):
                        (base / name).chmod(archive.getinfo(name).external_attr >> 16 & 0o777)
            offline_smoke(base / 'SES')
            self.assertFalse((base / 'SES/.ses-run').exists())

    def test_missing_runtime_script_rejected_before_install(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            with zipfile.ZipFile(portable(base, 'windows')) as archive:
                archive.extractall(base / 'staging')
            (base / 'staging/SES/scripts/mcp/start.cjs').unlink()
            root = base / 'SES'
            write(root / '.ses-runtime/node.exe', 'existing')
            before = snapshot(root)
            result = run_apply('apply', '--root', root, '--staging', base / 'staging',
                               '--plan', write_plan(root, 'windows'), check=False)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('scripts/mcp/start.cjs', result.stderr)
            self.assertEqual(before, snapshot(root))
            write(base / 'staging/SES/scripts/mcp/start.cjs', 'fixture')
            write(base / 'staging/SES/scripts/mcp/snapshot.json', '{}')
            result = run_apply('list', '--staging', base / 'staging', '--platform', 'windows', check=False)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('内联外壳', result.stderr)


def offline_smoke(root):
    """Run the extracted package from an unrelated cwd with no system Node or network."""
    root = Path(root).resolve()
    with tempfile.TemporaryDirectory(prefix='MCP 中文 ') as tmp:
        write(Path(tmp) / 'offline.cjs', """
const { realpathSync } = require('node:fs');
if (realpathSync(process.execPath) !== realpathSync(process.env.EXPECTED_NODE)) process.exit(91);
global.fetch = require('node:net').Socket.prototype.connect = () => process.exit(92);
require('node:child_process').spawn = () => process.exit(93);
""")
        env = {**os.environ, 'NODE_PATH': '', 'NODE_OPTIONS': '--require=./offline.cjs', 'SES_MCP_APPS': '1',
               'EXPECTED_NODE': str(root / ('.ses-runtime/node.exe' if WINDOWS else '.ses-runtime/node')),
               'PATH': os.path.join(os.environ['SystemRoot'], 'System32') if WINDOWS else '/usr/bin:/bin'}
        if WINDOWS:
            env['SES_TEST_ENTRY'] = str(root / 'ses-mcp.cmd')
            cmd = [os.environ['COMSPEC'], '/d', '/v:off', '/s', '/c']
            # Let cmd expand the variable within quotes; never interpolate the path into a command string.
            cmd = subprocess.list2cmdline(cmd) + ' ""%SES_TEST_ENTRY%""'
        else:
            cmd = [str(root / 'ses-mcp.command')]
        requests = [
            dict(id=0, method='initialize', params=dict(protocolVersion='2025-06-18',
                 capabilities={'extensions': {'io.modelcontextprotocol/ui': {'mimeTypes': ['text/html;profile=mcp-app']}}},
                 clientInfo=dict(name='codex-mcp-client', version='1'))),
            dict(method='notifications/initialized'),
            dict(id=1, method='tools/list'),
            dict(id=2, method='resources/read', params=dict(uri='ui://ses/document-view')),
        ]
        data = ''.join(json.dumps(dict(jsonrpc='2.0', **msg)) + '\n' for msg in requests)
        result = subprocess.run(cmd, cwd=tmp, input=data, env=env, encoding='utf-8', capture_output=True, timeout=30)
        if result.returncode:
            raise AssertionError(f'launcher failed ({result.returncode}): {result.stderr}')
        hello, tools, shell = map(json.loads, result.stdout.splitlines())
        expected = json.loads((ROOT / 'scripts/mcp/snapshot.json').read_text(encoding='utf-8'))
        if (hello['result']['serverInfo'] != expected['serverInfo'] or
                'open_document_view' not in {tool['name'] for tool in tools['result']['tools']} or
                shell['result'] != expected['ui']['shell']):
            raise AssertionError('unexpected offline discovery response')


if __name__ == '__main__':
    import sys
    if sys.argv[1:2] == ['--smoke']:
        offline_smoke(sys.argv[2])
    else:
        unittest.main()
