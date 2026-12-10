import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, win32 as winPathMod } from 'node:path';

export interface OsCommandSpec {
  cmd: string;
  args: string[];
  shell?: boolean;
  windowsVerbatimArguments?: boolean;
  windowsHide: boolean;
}

export function normalizeLocalFilePath(
  rawPath: string,
  platform: NodeJS.Platform = process.platform,
  homeDir = homedir()
): string {
  let trimmed = String(rawPath || '').trim();
  if (!trimmed) return '';

  if (/^file:\/\//i.test(trimmed)) {
    const stripped = trimmed.replace(/^file:\/\//i, '');
    try { trimmed = decodeURIComponent(stripped); } catch { trimmed = stripped; }
    // 处理 file://localhost/C:/... 或 file:///C:/...
    if (/^localhost\//i.test(trimmed)) trimmed = trimmed.slice('localhost'.length);
  }

  // 修复 file:///C:/foo 解析后残留的前导斜杠 /C:/foo 或 \C:\foo
  if (/^[\\/][A-Za-z]:[\\/]/.test(trimmed)) {
    trimmed = trimmed.slice(1);
  }

  if (trimmed === '~') return homeDir;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    const sub = trimmed.slice(2);
    return platform === 'win32'
      ? winPathMod.join(homeDir, sub.replace(/\//g, '\\'))
      : join(homeDir, sub);
  }

  if (platform === 'win32') {
    if (/^[A-Za-z]:[\\/]/.test(trimmed) || /^\\\\[^\\]/.test(trimmed)) {
      return trimmed.replace(/\//g, '\\');
    }
  }
  return trimmed;
}

export function buildOpenFileCommand(
  targetPath: string,
  {
    editor = 'default',
    line = null,
    isDirectory = false,
    platform = process.platform
  }: {
    editor?: string;
    line?: number | null;
    isDirectory?: boolean;
    platform?: NodeJS.Platform;
  } = {}
): OsCommandSpec {
  const safePath = platform === 'win32' ? targetPath.replace(/\//g, '\\') : targetPath;
  const safeTarget = line && line > 0 ? `${safePath}:${line}` : safePath;

  if (editor === 'code' || editor === 'cursor') {
    return {
      cmd: editor,
      args: ['-g', safeTarget],
      shell: platform === 'win32',
      windowsHide: true
    };
  }

  if (editor === 'finder') {
    if (platform === 'darwin') {
      return { cmd: 'open', args: ['-R', safePath], windowsHide: true };
    }
    if (platform === 'win32') {
      if (isDirectory) {
        return { cmd: 'explorer.exe', args: [safePath], windowsHide: true };
      }
      // Windows explorer.exe /select,"C:\path with spaces\file.json" 需开启 windowsVerbatimArguments 防止引号被重复转义
      const cleanWinPath = safePath.replace(/"/g, '');
      return {
        cmd: 'explorer.exe',
        args: [`/select,"${cleanWinPath}"`],
        windowsVerbatimArguments: true,
        windowsHide: true
      };
    }
    return { cmd: 'xdg-open', args: [isDirectory ? safePath : dirname(safePath)], windowsHide: true };
  }

  // editor === 'default'：用系统默认程序打开文件或文件夹
  if (platform === 'darwin') {
    return { cmd: 'open', args: [safePath], windowsHide: true };
  }
  if (platform === 'win32') {
    // 直接使用 explorer.exe 调用 ShellExecute 打开任意已关联文件或目录：零黑框且不受 cmd.exe 对 & / % / () 元字符解析影响
    return { cmd: 'explorer.exe', args: [safePath], windowsHide: true };
  }
  return { cmd: 'xdg-open', args: [safePath], windowsHide: true };
}

export function buildOpenUrlCommand(
  rawUrl: string,
  platform: NodeJS.Platform = process.platform
): OsCommandSpec {
  if (platform === 'darwin') {
    return { cmd: 'open', args: [rawUrl], windowsHide: true };
  }
  if (platform === 'win32') {
    // 使用 rundll32 url.dll,FileProtocolHandler 避免 cmd /c start 截断带 & 查询参数的 URL 且零黑框
    return { cmd: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', rawUrl], windowsHide: true };
  }
  return { cmd: 'xdg-open', args: [rawUrl], windowsHide: true };
}

export function launchDetachedOsCommand(spec: OsCommandSpec): { ok: boolean; error?: string } {
  try {
    const child = spawn(spec.cmd, spec.args, {
      detached: true,
      stdio: 'ignore',
      shell: Boolean(spec.shell),
      windowsVerbatimArguments: Boolean(spec.windowsVerbatimArguments),
      windowsHide: spec.windowsHide !== false
    });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '调用系统打开命令失败' };
  }
}
