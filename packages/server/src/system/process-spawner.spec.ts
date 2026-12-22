import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildDetachedEnv, spawnDetachedProcess } from './process-spawner';

describe('buildDetachedEnv', () => {
  it('大小写不敏感地剔除服务端实例变量并保留其他环境变量', () => {
    const filtered = buildDetachedEnv({
      PATH: '/usr/bin',
      SES_UPGRADE_BACKUP_KEEP: '3',
      ses_client_dist: 'C:\\old\\.ses-runtime\\client',
      Port: '3000',
      SES_LAUNCHER: 'windows',
      SES_LISTEN_HOST: '127.0.0.1',
    });

    expect(filtered).toEqual({
      PATH: '/usr/bin',
      SES_UPGRADE_BACKUP_KEEP: '3',
    });
  });
});

describe('spawnDetachedProcess', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ses-spawn-'));
  });
  // Windows 上分离进程写完日志后可能仍短暂占用工作目录。
  afterEach(() => {
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  });

  it('拉起进程，stdout 追加写入日志文件（日志目录不存在时自动创建）', async () => {
    const logFile = join(dir, 'run', 'out.log');
    await spawnDetachedProcess({
      command: process.execPath,
      args: ['-e', 'console.log("hello"); console.error("oops")'],
      cwd: dir,
      logFile,
    });
    const deadline = Date.now() + 5000;
    while (!(
      existsSync(logFile) && /oops/.test(readFileSync(logFile, 'utf8'))
    )) {
      if (Date.now() > deadline) throw new Error('日志等待超时');
      await new Promise((r) => setTimeout(r, 20));
    }
    const log = readFileSync(logFile, 'utf8');
    expect(log).toContain('hello');
    expect(log).toContain('oops');
  });

  it('拉起分离进程时不继承服务端实例变量，但保留用户配置变量', async () => {
    const keys = [
      'SES_CLIENT_DIST',
      'SES_LAUNCHER',
      'SES_LISTEN_HOST',
      'PORT',
      'SES_UPGRADE_BACKUP_KEEP',
    ] as const;
    const saved = new Map<string, string | undefined>(
      keys.map((key) => [key, process.env[key]]),
    );
    process.env.SES_CLIENT_DIST = join(dir, '.ses-runtime', 'client');
    process.env.SES_LAUNCHER = 'macos';
    process.env.SES_LISTEN_HOST = '127.0.0.1';
    process.env.PORT = '3000';
    process.env.SES_UPGRADE_BACKUP_KEEP = '7';

    const logFile = join(dir, 'env.log');
    try {
      await spawnDetachedProcess({
        command: process.execPath,
        args: [
          '-e',
          'console.log(JSON.stringify({SES_CLIENT_DIST:process.env.SES_CLIENT_DIST??null,SES_LAUNCHER:process.env.SES_LAUNCHER??null,SES_LISTEN_HOST:process.env.SES_LISTEN_HOST??null,PORT:process.env.PORT??null,SES_UPGRADE_BACKUP_KEEP:process.env.SES_UPGRADE_BACKUP_KEEP??null}))',
        ],
        cwd: dir,
        logFile,
      });
      const deadline = Date.now() + 5000;
      while (!(
        existsSync(logFile) && /\n/.test(readFileSync(logFile, 'utf8'))
      )) {
        if (Date.now() > deadline) throw new Error('日志等待超时');
        await new Promise((r) => setTimeout(r, 20));
      }
      const parsed = JSON.parse(readFileSync(logFile, 'utf8').trim()) as Record<
        string,
        string | null
      >;
      expect(parsed).toEqual({
        SES_CLIENT_DIST: null,
        SES_LAUNCHER: null,
        SES_LISTEN_HOST: null,
        PORT: null,
        SES_UPGRADE_BACKUP_KEEP: '7',
      });
    } finally {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('命令不存在：reject', async () => {
    await expect(
      spawnDetachedProcess({
        command: join(dir, 'no-such-command'),
        args: [],
        cwd: dir,
        logFile: join(dir, 'out.log'),
      }),
    ).rejects.toThrow();
  });
});
