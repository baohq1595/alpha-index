// Off-machine backup copy (design: "a nightly encrypted copy off the machine"). The desk never holds a key or a cloud
// SDK: it runs two commands the owner configures. The first encrypts a snapshot (age or openssl, reading its key or
// recipients from a file), the second hands the encrypted file to whatever copies it away (rclone, rsync, restic).
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { AppError } from '@alpha/core';

/** Runs one command without a shell; resolves with its exit code (a timeout or a missing program is a non-zero code). */
export type RunCommand = (argv: string[], timeoutMs: number) => Promise<{ code: number; stderr: string }>;

export interface CommandOffsiteOptions {
  /**
   * Encrypt command, an argv template split on whitespace (quotes group a word; no shell, so no pipes or `$VAR`):
   * `{in}` is the snapshot, `{out}` the encrypted file to write. e.g. `age -R /etc/alpha/backup.pub -o {out} {in}`
   */
  encryptCmd: string;
  /** Upload command: `{in}` is the encrypted file, `{name}` its file name. e.g. `rclone copyto {in} r2:alpha-backups/{name}` */
  uploadCmd: string;
  /** where the encrypted file is written; it is deleted after the upload, also when the upload fails */
  workDir: string;
  /** per command, default 30 minutes */
  timeoutMs?: number;
  /** tests */
  run?: RunCommand;
}

const QUOTED = /"([^"]*)"|'([^']*)'|(\S+)/g;

/** Split a command template into argv words; quotes group a word with spaces. */
export function parseCommand(template: string): string[] {
  return [...template.matchAll(QUOTED)].map((m) => m[1] ?? m[2] ?? m[3]!);
}

/**
 * What is wrong with a pair of commands, in words (empty: fine). Placeholders must be there, and a key or password
 * written into the command itself is refused: the encrypt command reads it from a file (`age -R file`, `-i file`,
 * `openssl … -pass file:/path`), so the config never holds it.
 */
export function commandProblems(encryptCmd: string, uploadCmd: string): string[] {
  const out: string[] = [];
  const enc = parseCommand(encryptCmd);
  const up = parseCommand(uploadCmd);
  if (!enc.length) out.push('the encrypt command is empty: an off-machine copy is never sent unencrypted');
  if (!up.length) out.push('the upload command is empty');
  if (!enc.some((w) => w.includes('{in}')) || !enc.some((w) => w.includes('{out}'))) out.push('the encrypt command needs {in} and {out}');
  if (!up.some((w) => w.includes('{in}'))) out.push('the upload command needs {in}');
  for (const [label, words] of [['encrypt', enc], ['upload', up]] as const) {
    words.forEach((w, i) => {
      const next = words[i + 1] ?? '';
      if (/AGE-SECRET-KEY-/i.test(w)) out.push(`the ${label} command holds an age secret key: point -i at a key file instead`);
      if (/^pass:/.test(w) || /^env:/.test(w)) out.push(`the ${label} command passes a password inline (${w.split(':')[0]}:): use file:/path`);
      if ((w === '-pass' || w === '-passin') && !/^(file|fd):/.test(next)) out.push(`the ${label} command's ${w} must read a file (file:/path)`);
      if (w === '-k' || w === '--passphrase' || w.startsWith('--passphrase=')) out.push(`the ${label} command passes a password inline (${w.split('=')[0]}): read it from a file`);
    });
  }
  return [...new Set(out)];
}

const realRun: RunCommand = (argv, timeoutMs) => new Promise((resolve) => {
  execFile(argv[0]!, argv.slice(1), { timeout: timeoutMs, maxBuffer: 1 << 20, windowsHide: true }, (err, _stdout, stderr) => {
    const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0;
    resolve({ code, stderr: `${stderr ?? ''}${err && !stderr ? err.message : ''}` });
  });
});

const fill = (words: string[], vars: Record<string, string>): string[] =>
  words.map((w) => w.replace(/\{(in|out|name)\}/g, (_, k: string) => vars[k]!));

/** The off-machine step: encrypt with one command, upload with another, delete the local encrypted copy. */
export class CommandOffsite {
  readonly id = 'command';
  private readonly encrypt: string[];
  private readonly upload: string[];
  private readonly run: RunCommand;

  constructor(private readonly o: CommandOffsiteOptions) {
    const problems = commandProblems(o.encryptCmd, o.uploadCmd);
    if (problems.length) throw new AppError('CONFIG_INVALID', `off-machine backup: ${problems.join('; ')}`);
    this.encrypt = parseCommand(o.encryptCmd);
    this.upload = parseCommand(o.uploadCmd);
    this.run = o.run ?? realRun;
  }

  /** Ship one snapshot. The remote name is the snapshot's file name plus `.enc`. */
  async ship(file: string): Promise<{ remoteName: string; bytes: number; ms: number }> {
    if (!existsSync(file)) throw new AppError('OFFSITE_FAILED', `${file} does not exist`);
    const t0 = performance.now();
    const timeout = this.o.timeoutMs ?? 30 * 60_000;
    mkdirSync(this.o.workDir, { recursive: true });
    const name = `${basename(file)}.enc`;
    const out = join(this.o.workDir, name);
    rmSync(out, { force: true });
    try {
      const e = await this.run(fill(this.encrypt, { in: file, out, name }), timeout);
      if (e.code !== 0) throw new AppError('OFFSITE_FAILED', `encrypt exited ${e.code}: ${tail(e.stderr)}`);
      if (!existsSync(out) || statSync(out).size === 0) throw new AppError('OFFSITE_FAILED', 'encrypt wrote no output');
      const bytes = statSync(out).size;
      const u = await this.run(fill(this.upload, { in: out, out, name }), timeout);
      if (u.code !== 0) throw new AppError('OFFSITE_FAILED', `upload exited ${u.code}: ${tail(u.stderr)}`);
      return { remoteName: name, bytes, ms: Math.round(performance.now() - t0) };
    } finally {
      rmSync(out, { force: true });
    }
  }
}

const tail = (s: string): string => s.trim().split('\n').slice(-3).join(' | ').slice(-300) || '(no output)';
