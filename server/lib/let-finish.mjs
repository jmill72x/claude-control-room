// A `claude` run that is waited for up to a limit and never cut off (board 20d5f287).
//
// Every `claude` on the machine shares one sign-in. A run that is ended while it renews
// that sign-in can leave the old one spent and the new one unsaved, and then every
// `claude` is signed out until its owner signs in at a terminal (claude-code issue
// 102265). SIGTERM is no safe way either: claude's own exit waits only a moment for a
// renewal. So nothing here ever signals the run:
//
//   - Past `timeout` the caller gets an error, and the run goes on by itself. What it
//     prints after that is dropped.
//   - While it goes on, a new run is refused, so they never pile up. One that hangs for
//     good must not stop the caller for good, though: after BESIDE_MS one more may start
//     beside it. RUNS_MAX is the most that go on at once; past it a new run is refused
//     until one ends. (Known to this process only: a restarted server starts its own
//     beside them.)
//   - It has a process group of its own (detached): at a restart of the server launchd
//     kills what is left of the job's group, and that took a run in flight with it.
//   - Its output goes to a file with no name (made 0600, unlinked before the run
//     starts), never a pipe: a pipe's reader is gone after a restart. And a pipe filling
//     up needs a limit that ends the run; here too much output is only an error, and the
//     file is emptied (every CHECK_MS), since nobody could see it fill the disk.
//
// lib/jarvis-recover.mjs runs the recovery script in the same way.
import { randomUUID } from 'node:crypto';
import { closeSync, fstatSync, ftruncateSync, openSync, readSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from './child-process.mjs';

export const BESIDE_MS = 30 * 60 * 1000;
export const RUNS_MAX = 2;
const CHECK_MS = 5000;
const STDERR_SHOWN = 2000;

// Append mode, so that a run whose file was emptied writes on from its start.
function namelessFile() {
  const path = join(tmpdir(), `ccr-run-${randomUUID()}`);
  const fd = openSync(path, 'ax+', 0o600);
  unlinkSync(path);
  return fd;
}

// By position, from the start.
function readUpTo(fd, max) {
  const buf = Buffer.alloc(Math.min(fstatSync(fd).size, max));
  let got = 0;
  while (got < buf.length) {
    const n = readSync(fd, buf, got, buf.length - got, got);
    if (n === 0) break;
    got += n;
  }
  return buf.toString('utf8', 0, got);
}

// Makes the function that runs one program, and starts no other while it runs but as
// above. It is called as the promisified execFile is, with `timeout`, `maxBuffer` and
// `env`, and settles as that does: { stdout }, or an error that carries `code` and
// `signal` when the run ended badly.
export function createLetFinish({ now = Date.now, checkMs = CHECK_MS } = {}) {
  const going = new Set(); // oldest first
  const refusal = file => {
    const minutes = run => Math.round((now() - run.since) / 60e3);
    const runs = [...going];
    if (runs.length >= RUNS_MAX) {
      const which = runs.map(run => `pid ${run.pid} for ${minutes(run)} min`).join(', ');
      return `${runs.length} ${file} runs have not ended (${which}), so no other starts until one does. Restart the JarvisOS server to try again; don't end them, since that can sign every claude out`;
    }
    const [run] = runs;
    if (run && now() - run.since < BESIDE_MS) return `the last ${file} is still running after ${minutes(run)} min (pid ${run.pid}), so no other was started; one more is tried beside it after ${BESIDE_MS / 60e3} min`;
    return null;
  };
  return (file, args, { timeout, maxBuffer, env }) => new Promise((resolve, reject) => {
    const refused = refusal(file);
    if (refused) {
      reject(new Error(refused));
      return;
    }
    const fds = [];
    const close = () => { for (const fd of fds.splice(0)) closeSync(fd); };
    let child;
    try {
      fds.push(namelessFile());
      fds.push(namelessFile());
      child = spawn(file, args, { env, detached: true, stdio: ['ignore', ...fds] });
    } catch (err) {
      close();
      reject(err);
      return;
    }
    const run = { pid: child.pid, since: now(), over: false };
    going.add(run);
    child.unref();
    const timer = setTimeout(() => reject(new Error(`${file} was not done after ${timeout / 1000} s; it is left to finish by itself`)), timeout);
    const emptyIfOver = () => {
      for (const fd of fds) {
        if (fstatSync(fd).size <= maxBuffer) continue;
        if (fd === fds[0]) run.over = true;
        ftruncateSync(fd, 0);
      }
    };
    const check = setInterval(() => { try { emptyIfOver(); } catch { /* tried again at the next one */ } }, checkMs);
    check.unref();
    // Once: a program that can't be started gives 'error' and no 'exit'.
    const ended = settle => {
      if (!going.delete(run)) return;
      clearTimeout(timer);
      clearInterval(check);
      try { settle(); } catch (err) { reject(err); } finally { close(); }
    };
    child.on('error', err => ended(() => reject(err)));
    child.on('exit', (code, signal) => ended(() => {
      if (code !== 0) {
        const how = signal ? `ended by ${signal}` : `exit ${code}`;
        reject(Object.assign(new Error(`Command failed: ${[file, ...args].join(' ')} (${how})\n${readUpTo(fds[1], STDERR_SHOWN)}`), { code, signal }));
      } else if (run.over || fstatSync(fds[0]).size > maxBuffer) {
        reject(new Error(`${file} printed more than ${maxBuffer} bytes`));
      } else {
        resolve({ stdout: readUpTo(fds[0], maxBuffer) });
      }
    }));
  });
}
