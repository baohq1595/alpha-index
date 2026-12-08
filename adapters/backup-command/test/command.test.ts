import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CommandOffsite, commandProblems, parseCommand } from '../src/index.ts';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'alpha-offsite-'));
  dirs.push(d);
  return d;
};
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const node = process.execPath;
/** a stand-in "upload": copies {in} to <dest>/{name} */
const copyTo = (dest: string) => `"${node}" -e 'require("fs").copyFileSync(process.argv[1],require("path").join(process.argv[2],process.argv[3]))' {in} ${dest} {name}`;
const hasOpenssl = (() => { try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

describe('off-machine command step', () => {
  it('parses templates without a shell; quotes group a word', () => {
    expect(parseCommand(`age -R "/a b/keys.txt" -o {out}  {in}`)).toEqual(['age', '-R', '/a b/keys.txt', '-o', '{out}', '{in}']);
    expect(parseCommand(`x 'p q' r`)).toEqual(['x', 'p q', 'r']);
  });

  it('refuses a missing placeholder and any key or password written into the command', () => {
    const up = 'rclone copyto {in} offsite:b/{name}';
    expect(commandProblems('age -R /k.pub -o {out} {in}', up)).toEqual([]);
    expect(commandProblems('openssl enc -aes-256-cbc -pbkdf2 -pass file:/k -in {in} -out {out}', up)).toEqual([]);
    expect(commandProblems('', up)).toContain('the encrypt command is empty: an off-machine copy is never sent unencrypted');
    expect(commandProblems('age -o {out}', up)).toContain('the encrypt command needs {in} and {out}');
    expect(commandProblems('age -R /k.pub -o {out} {in}', 'rclone copy x y')).toContain('the upload command needs {in}');
    const bad = [
      'openssl enc -aes-256-cbc -pass pass:hunter2 -in {in} -out {out}',
      'openssl enc -aes-256-cbc -pass env:PW -in {in} -out {out}',
      'openssl enc -aes-256-cbc -k hunter2 -in {in} -out {out}',
      'openssl enc -aes-256-cbc -pass hunter2 -in {in} -out {out}',
      'gpg --batch --passphrase hunter2 -o {out} -c {in}',
      'age -i AGE-SECRET-KEY-1QQQQ -o {out} {in}',
    ];
    for (const b of bad) expect(commandProblems(b, up), b).not.toEqual([]);
    expect(() => new CommandOffsite({ encryptCmd: bad[0]!, uploadCmd: up, workDir: tmp() })).toThrow(/CONFIG_INVALID/);
  });

  it('encrypts, uploads under <snapshot>.enc, and leaves no local encrypted copy', async () => {
    const d = tmp();
    const remote = join(d, 'remote');
    mkdirSync(remote);
    const snap = join(d, 'paper-20261208T1030Z.db');
    writeFileSync(snap, 'snapshot bytes');
    // stand-in "encryption": reverse the bytes
    const encrypt = `"${node}" -e 'const f=require("fs");f.writeFileSync(process.argv[2],Buffer.from(f.readFileSync(process.argv[1])).reverse())' {in} {out}`;
    const step = new CommandOffsite({ encryptCmd: encrypt, uploadCmd: copyTo(remote), workDir: join(d, 'work') });
    const r = await step.ship(snap);
    expect(r.remoteName).toBe('paper-20261208T1030Z.db.enc');
    expect(readFileSync(join(remote, r.remoteName), 'utf8')).toBe('setyb tohspans');
    expect(readdirSync(join(d, 'work'))).toEqual([]);
  });

  it('a failing step names the step and its exit code; the local encrypted copy is removed', async () => {
    const d = tmp();
    const snap = join(d, 'paper-20261208T1030Z.db');
    writeFileSync(snap, 'x');
    const okEncrypt = `"${node}" -e 'require("fs").copyFileSync(process.argv[1],process.argv[2])' {in} {out}`;
    const failing = new CommandOffsite({ encryptCmd: okEncrypt, uploadCmd: `"${node}" -e 'console.error("no route to host");process.exit(4)' {in}`, workDir: join(d, 'w') });
    await expect(failing.ship(snap)).rejects.toThrow(/OFFSITE_FAILED: upload exited 4: no route to host/);
    expect(readdirSync(join(d, 'w'))).toEqual([]);
    const noOutput = new CommandOffsite({ encryptCmd: `"${node}" -e 0 {in} {out}`, uploadCmd: copyTo(d), workDir: join(d, 'w2') });
    await expect(noOutput.ship(snap)).rejects.toThrow(/encrypt wrote no output/);
    const missing = new CommandOffsite({ encryptCmd: '/nonexistent/age -o {out} {in}', uploadCmd: copyTo(d), workDir: join(d, 'w3') });
    await expect(missing.ship(snap)).rejects.toThrow(/OFFSITE_FAILED: encrypt exited/);
    await expect(missing.ship(join(d, 'gone.db'))).rejects.toThrow(/does not exist/);
  });

  it.skipIf(!hasOpenssl)('real encryption with openssl and a key file: the uploaded file decrypts to the snapshot', async () => {
    const d = tmp();
    const remote = join(d, 'remote');
    mkdirSync(remote);
    const pass = join(d, 'backup.pass');
    writeFileSync(pass, 'a long random passphrase kept in a file\n', { mode: 0o600 });
    const snap = join(d, 'live-20261208T1030Z.db');
    writeFileSync(snap, Buffer.alloc(64 * 1024, 7));
    const step = new CommandOffsite({
      encryptCmd: `openssl enc -aes-256-cbc -pbkdf2 -salt -pass file:${pass} -in {in} -out {out}`,
      uploadCmd: copyTo(remote), workDir: join(d, 'w'),
    });
    const r = await step.ship(snap);
    const enc = join(remote, r.remoteName);
    expect(readFileSync(enc).subarray(0, 8).toString()).toBe('Salted__');
    const out = join(d, 'restored.db');
    execFileSync('openssl', ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-pass', `file:${pass}`, '-in', enc, '-out', out]);
    expect(readFileSync(out).equals(readFileSync(snap))).toBe(true);
    expect(existsSync(join(d, 'w', r.remoteName))).toBe(false);
  });
});
