import { execFile, type ExecException } from 'child_process';
import { accessSync, constants, statSync } from 'fs';
import { delimiter, join } from 'path';
import { promisify } from 'util';

let cachedFfmpeg: string | null;

function isExec(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findFfmpeg(): string | null {
  if (cachedFfmpeg !== undefined) return cachedFfmpeg;

  if (process.env.FFMPEG_PATH && isExec(process.env.FFMPEG_PATH)) {
    cachedFfmpeg = process.env.FFMPEG_PATH;
    return cachedFfmpeg;
  }

  const extensions =
    process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';') : [''];

  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!dir) continue;

    for (const ext of extensions) {
      const candidate = join(dir, `ffmpeg${ext.toLowerCase()}`);
      if (isExec(candidate)) {
        cachedFfmpeg = candidate;
        return cachedFfmpeg;
      }
    }
  }

  cachedFfmpeg = null;
  return cachedFfmpeg;
}

const run = promisify(execFile);
const addressSpaceKiB = 1024 * 1024;

const limitAddressSpace = `
  limit=$(ulimit -v) || exit 1
  if [ "$limit" = unlimited ] || [ "$limit" -gt ${addressSpaceKiB} ]; then
    ulimit -v ${addressSpaceKiB} || exit 1
  fi
  exec "$@"
`;

export async function generateThumbnail(input: string, output: string) {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) throw new Error('cannot find ffmpeg executable, set FFMPEG_PATH or add ffmpeg to your PATH');

  // scale first since the thumbnail filter keeps the whole batch in memory
  const filter = "scale=w='min(640,iw)':h='min(640,ih)':force_original_aspect_ratio=decrease,thumbnail=10";
  const args = [
    '-nostdin',
    '-loglevel',
    'error',
    '-filter_threads',
    '1',
    '-threads',
    '1',
    '-max_pixels',
    String(8192 * 4320),
    '-i',
    input,
    '-an',
    '-sn',
    '-dn',
    '-filter:v',
    filter,
    '-frames:v',
    '1',
    '-threads',
    '1',
    '-y',
    output,
  ];

  const linux = process.platform === 'linux';
  try {
    await run(linux ? '/bin/sh' : ffmpeg, linux ? ['-c', limitAddressSpace, 'sh', ffmpeg, ...args] : args, {
      windowsHide: true,
      timeout: 60_000,
      killSignal: 'SIGKILL',
      maxBuffer: 64 * 1024,
    });
  } catch (error) {
    const { signal, killed, code, stderr } = error as ExecException;
    if (killed && signal === 'SIGKILL') throw new Error('ffmpeg timed out after 60 seconds');
    if (signal) throw new Error(`ffmpeg was killed with signal ${signal}`);
    const details = stderr?.toString().trim();
    if (details?.includes('does not contain any stream')) throw new Error('file has no video stream');
    if (details) throw new Error(`ffmpeg exited with code ${code}: ${details.split('\n').pop()}`);
    throw error;
  }
}
