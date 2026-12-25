/**
 * Contract tests for the built `subprocess-exec` binary: the launch request it
 * accepts, the target state it establishes, and the failures it publishes.
 * The Harness runs a shared case table against this program and its Node
 * runner; the cases here cover the shipped bytes and the rules only this
 * program enforces.
 *
 * Linux only, and requires `pnpm build:native`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getSystemErrorMap } from 'node:util';
import { subprocessExecPath } from '@deepseek-ai/node-addon-system/subprocess-exec';

const launcher = subprocessExecPath();
const PATH = '/usr/bin:/bin';
const INVALID = { name: 'Error', message: 'subprocess runner received an invalid Linux launch request' };

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subprocess-exec-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Launch once; `request` is an object, or exact file content as a string or Buffer. */
function launch(t, request, argv, { stdio = ['ignore', 'pipe', 'pipe'], args = ['--', ...argv], locator, wrap = [] } = {}) {
  const dir = workspace(t);
  const requestPath = path.join(dir, 'launch-request.json');
  const errorPath = path.join(dir, 'startup-error.json');
  if (request !== undefined) {
    fs.writeFileSync(requestPath, typeof request === 'string' || Buffer.isBuffer(request) ? request : JSON.stringify(request));
  }
  const command = [...wrap, launcher, ...args];
  const result = spawnSync(command[0], command.slice(1), {
    encoding: 'utf8',
    stdio,
    env: { PATH, BOOTSTRAP_ONLY: 'yes', DSH_SUBPROCESS_RUNNER: locator ?? requestPath },
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  const failed = fs.existsSync(errorPath);
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    consumed: !fs.existsSync(requestPath),
    startupError: failed ? JSON.parse(fs.readFileSync(errorPath, 'utf8')) : undefined,
    startupErrorMode: failed ? fs.statSync(errorPath).mode & 0o777 : undefined,
  };
}

function assertRejected(result, error) {
  assert.deepEqual(result.startupError, { type: 'error', error });
  assert.equal(result.startupErrorMode, 0o600);
  assert.equal(result.status, 127);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
}

describe('subprocess-exec', { skip: process.platform !== 'linux' && 'the bootstrap only exists on Linux' }, () => {
  test('is built', () => {
    assert.ok(fs.existsSync(launcher), `no built bootstrap at ${launcher}; run \`pnpm build:native\` (needs musl-tools)`);
  });

  test('executes the target with only the requested environment, directory, and argv', (t) => {
    const cwd = fs.realpathSync(workspace(t));
    const result = launch(t, { cwd, env: { PATH, VALUE: 'a=b "q" \\ \n é 😀', EMPTY: '' }, pipeFds: [1, 2] }, [
      process.execPath, '-e', 'process.stdout.write(JSON.stringify([process.env, process.cwd(), process.argv.slice(1)]))', '--', 'one two', '',
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [{ PATH, VALUE: 'a=b "q" \\ \n é 😀', EMPTY: '' }, cwd, ['one two', '']]);
    assert.equal(result.consumed, true);
    assert.equal(result.startupError, undefined);
  });

  test('keeps its process ID and passes the target status through', (t) => {
    const result = launch(t, { cwd: '/', env: { PATH } }, [], {
      wrap: ['/bin/sh', '-c', 'exec "$1" -- sh -c \'echo "$1 $$"; exit 127\' sh "$$"', 'sh'],
      args: [],
    });
    const [before, after] = result.stdout.trim().split(' ');
    assert.equal(after, before);
    assert.equal(result.status, 127);
    assert.equal(result.startupError, undefined);
  });

  test('gives the target default signal dispositions and an empty mask', (t) => {
    const result = launch(t, { cwd: '/', env: { PATH } }, ['grep', '-E', '^Sig(Blk|Ign)', '/proc/self/status'], {
      wrap: ['/bin/sh', '-c', 'trap "" HUP PIPE USR1; exec "$@"', 'sh'],
    });
    assert.match(result.stdout, /^SigBlk:\t0{16}\nSigIgn:\t0{16}\n$/);
  });

  test('replaces closed standard streams with /dev/null', (t) => {
    const result = launch(t, { cwd: '/', env: { PATH } }, ['readlink', '/proc/self/fd/0'], {
      wrap: ['/bin/sh', '-c', 'exec "$@" <&-', 'sh'],
    });
    assert.equal(result.stdout, '/dev/null\n');
  });

  for (const [control, expected] of [[undefined, false], ['pipe', true]]) {
    test(`${expected ? 'keeps' : 'closes'} descriptor 7 and closes other inherited descriptors with control ${control}`, (t) => {
      const result = launch(t, { cwd: '/', env: { PATH }, ...(control === undefined ? {} : { control }) }, [
        'sh', '-c', 'for fd in 3 4 7; do if [ -e /proc/$$/fd/$fd ]; then echo $fd; fi; done',
      ], { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe', 'ignore', 'ignore', 'pipe'] });
      assert.equal(result.stdout, expected ? '7\n' : '');
    });
  }

  test('fails when the requested control descriptor is closed', (t) => {
    assertRejected(launch(t, { cwd: '/', env: { PATH }, control: 'pipe' }, ['true']), {
      name: 'Error', message: 'spawn true EBADF', code: 'EBADF', syscall: 'spawn true', path: 'true',
    });
  });

  test('takes the last value of a repeated field or variable', (t) => {
    const result = launch(t, `{"cwd":"/usr","cwd":"/","env":{"GONE":"1"},"env":{"PATH":"/none","A":"1","PATH":"${PATH}","A":"2"}}`, ['env']);
    assert.equal(result.stdout, `PATH=${PATH}\nA=2\n`);
  });

  for (const [name, request] of [
    ['an empty file', ''],
    ['a truncated object', '{"cwd":"/","env":{"SECRET":"value"'],
    ['trailing content', '{"cwd":"/","env":{}}x'],
    ['a trailing comma', '{"cwd":"/","env":{},}'],
    ['a byte order mark', '\ufeff{"cwd":"/","env":{}}'],
    ['an array', '[]'],
    ['no fields', '{}'],
    ['a missing cwd', '{"env":{}}'],
    ['a missing env', '{"cwd":"/"}'],
    ['an unknown field', '{"cwd":"/","env":{},"extra":true}'],
    ['a non-string cwd', '{"cwd":1,"env":{}}'],
    ['a non-string variable', '{"cwd":"/","env":{"A":null}}'],
    ['an array env', '{"cwd":"/","env":[]}'],
    ['an unknown control', '{"cwd":"/","env":{},"control":"ipc"}'],
    ['a null control', '{"cwd":"/","env":{},"control":null}'],
    ['a pipe descriptor outside 0 to 2', '{"cwd":"/","env":{},"pipeFds":[7]}'],
    ['a string pipe descriptor', '{"cwd":"/","env":{},"pipeFds":["1"]}'],
    ['a multi-digit pipe descriptor', '{"cwd":"/","env":{},"pipeFds":[10]}'],
    ['a raw control character', '{"cwd":"/","env":{"A":"x\ny"}}'],
    ['an unknown escape', '{"cwd":"/","env":{"A":"\\x41"}}'],
    ['a short Unicode escape', '{"cwd":"/","env":{"A":"\\u12"}}'],
    ['an escaped NUL', '{"cwd":"/","env":{"A":"x\\u0000y"}}'],
    ['invalid UTF-8', Buffer.concat([Buffer.from('{"cwd":"/","env":{"A":"'), Buffer.from([0xff]), Buffer.from('"}}')])],
    ['overlong UTF-8', Buffer.concat([Buffer.from('{"cwd":"/","env":{"A":"'), Buffer.from([0xc0, 0xaf]), Buffer.from('"}}')])],
    ['a UTF-8 surrogate', Buffer.concat([Buffer.from('{"cwd":"/","env":{"A":"'), Buffer.from([0xed, 0xa0, 0x80]), Buffer.from('"}}')])],
  ]) {
    test(`rejects ${name} without running the target or echoing the request`, (t) => {
      const result = launch(t, request, ['/bin/echo', 'ran']);
      assertRejected(result, INVALID);
      assert.equal(result.consumed, true);
    });
  }

  test('leaves the request in place when the target argv is missing', (t) => {
    for (const args of [[], ['--'], ['echo', 'ran']]) {
      const result = launch(t, { cwd: '/', env: {} }, [], { args });
      assertRejected(result, { name: 'Error', message: 'subprocess runner requires target argv after a private -- delimiter' });
      assert.equal(result.consumed, false);
    }
  });

  test('exits 127 without a usable request locator', (t) => {
    for (const locator of ['', 'launch-request.json', '/tmp/other.json', 'relative/launch-request.json']) {
      const result = launch(t, { cwd: '/', env: {} }, ['/bin/echo', 'ran'], { locator });
      assert.deepEqual([result.status, result.stdout, result.stderr, result.consumed], [127, '', '', false]);
    }
  });

  test('reports an unreadable request and refuses a symbolic link', (t) => {
    const missing = launch(t, undefined, ['/bin/echo', 'ran']);
    assert.equal(missing.status, 127);
    const { code, syscall, path: failedPath } = missing.startupError.error;
    assert.deepEqual([code, syscall, path.basename(failedPath)], ['ENOENT', 'open', 'launch-request.json']);

    const dir = workspace(t);
    fs.writeFileSync(path.join(dir, 'elsewhere.json'), JSON.stringify({ cwd: '/', env: {} }));
    fs.symlinkSync('elsewhere.json', path.join(dir, 'launch-request.json'));
    const linked = launch(t, undefined, ['/bin/echo', 'ran'], { locator: path.join(dir, 'launch-request.json') });
    assert.deepEqual([linked.status, linked.stdout], [127, '']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'startup-error.json'), 'utf8')).error.code, 'ELOOP');
  });

  test('never overwrites an existing startup error', (t) => {
    const dir = workspace(t);
    fs.writeFileSync(path.join(dir, 'startup-error.json'), 'kept');
    fs.writeFileSync(path.join(dir, 'launch-request.json'), '{}');
    const result = launch(t, undefined, ['/bin/echo', 'ran'], { locator: path.join(dir, 'launch-request.json') });
    assert.deepEqual([result.status, result.stdout], [127, '']);
    assert.equal(fs.readFileSync(path.join(dir, 'startup-error.json'), 'utf8'), 'kept');
  });
});

test('names every Linux errno that Node names', { skip: process.platform !== 'linux' }, () => {
  const source = fs.readFileSync(fileURLToPath(new URL('../packages/entry/src/subprocess-exec.c', import.meta.url)), 'utf8');
  const table = source.slice(source.indexOf('#define ERRNO_NAMES(X)'), source.indexOf('static const char *errno_name'));
  const named = new Set([...table.matchAll(/X\((E[A-Z0-9]+)\)/g)].map(match => match[1]));
  // Values below -3000 are libuv's own codes, not errnos. Older supported Node releases name fewer errnos.
  const known = [...getSystemErrorMap()].filter(([value]) => value > -3000).map(([, [name]]) => name);
  assert.ok(known.length > 50);
  assert.deepEqual(known.filter(name => !named.has(name)), []);
});
