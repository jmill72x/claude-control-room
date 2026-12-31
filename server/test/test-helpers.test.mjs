// The two helpers that let this suite run in an agent's sandbox: helpers/sandbox.mjs, which says when a test
// may be skipped, and helpers/temp.mjs, which says where one may make its folders. (That a skip is no pass
// before a landing: test-tree.test.mjs.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startRefused, writeRefused } from './helpers/sandbox.mjs';
import { closedTmp, isClosed, shortTmp } from './helpers/temp.mjs';

async function scratch(t, base = tmpdir()) {
  const dir = await mkdtemp(join(base, 'helpers-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

test('a program is refused only when starting it is a permission error; one that is missing or fails is not', async t => {
  const file = join(await scratch(t), 'tool');
  await writeFile(file, '#!/bin/sh\nexit 1\n');
  await chmod(file, 0o600);
  assert.equal(startRefused(file), `sandbox: starting ${file} is refused (EACCES)`);
  await chmod(file, 0o700);
  assert.equal(startRefused(file), false, 'it starts, and fails');
  assert.equal(startRefused(join(file, '..', 'none')), false, 'ENOENT is the test\'s own trouble');
});

test('a folder is refused only when making a file there is a permission error, and the try leaves nothing', async t => {
  const dir = join(await scratch(t), 'd');
  await mkdir(dir);
  assert.equal(writeRefused(dir), false);
  assert.deepEqual(await readdir(dir), []);
  assert.equal(writeRefused(join(dir, 'none')), false, 'ENOENT is the test\'s own trouble');
  await chmod(dir, 0o500);
  assert.equal(writeRefused(dir, ', and why'), `sandbox: writing in ${dir} is refused (EACCES), and why`);
});

test('a folder closed to others is the temp folder wherever that is closed, and else one git ignores here', async t => {
  assert.equal(isClosed('/tmp'), false);
  const home = await scratch(t, closedTmp());
  const open = join(home, 'open'), inside = join(open, 'mine'), other = join(home, 'other');
  await mkdir(inside, { recursive: true });
  assert.equal(isClosed(inside), true);
  assert.equal(closedTmp({ tmp: inside, other }), inside);
  await assert.rejects(readdir(other), { code: 'ENOENT' }, 'the other is not made when it is not needed');
  await chmod(open, 0o777);
  assert.equal(isClosed(inside), false, 'a folder above counts');
  assert.equal(closedTmp({ tmp: inside, other }), other);
  assert.throws(() => closedTmp({ tmp: inside, other: join(open, 'too') }), /closed to other users/);
  assert.ok(shortTmp().length <= 60);
});
