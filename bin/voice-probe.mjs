#!/usr/bin/env node
// Check voice notes' helper and its sandbox on this Mac (NEXT §135). Run by the owner in
// a terminal on the Mac that serves JarvisOS, never by an agent (sandbox-exec can't run
// inside another sandbox):
//
//   node bin/voice-probe.mjs --profile-check
//       Runs system tools in the helper's place under its profile
//       (tools/voice-helper/jos-transcribe.sb, Ultron's H1): two controls must work and
//       every probe must be refused (a home file by both paths, a SIGTERM to a
//       throwaway `sleep` started outside, which must stay alive, pbpaste, a launchd
//       job). One PASS or FAIL line each, and one INFO line for kill -0 on this
//       process, which sends no signal and doesn't count.
//   node bin/voice-probe.mjs --check
//       The helper's --check twice: as this terminal runs it (bare, this shell's
//       environment), then as the Control Room runs it (the profile, an empty
//       environment). Different answers mean the sandbox or the environment is the
//       difference; the same "ready" here while the service logs "no model" means the
//       launch itself is (Jeff's first note, 2026-12-21).
//   node bin/voice-probe.mjs <recording.m4a>
//       Transcribes one file exactly as the Control Room does for a voice note
//       (server/lib/chat-voice.mjs) and prints what the page would get.
//
// It touches no server state. The pasteboard probe reads the pasteboard; only when it
// is empty does it put a marker there for the probe, and empties it again afterwards.
// A launchd job the probe got through is removed at once. Exit 0 all passed (or
// transcribed), 1 a failure, 2 usage.
import { mkdtemp, realpath, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from '../server/lib/child-process.mjs';
import { createVoice, sandboxArgs, profileProbes, parseCheck, checkLine, HELPER, PROFILE, SANDBOX_EXEC, PROBE_JOB, LOCALE } from '../server/lib/chat-voice.mjs';

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error('usage: voice-probe.mjs --profile-check | --check | <recording.m4a>');
  process.exit(2);
}

// A program's exit code and output; never throws.
const run = (file, argv, input = null) => new Promise(resolve => {
  if (input === null) {
    execFile(file, argv, { timeout: 30e3, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: String(stdout ?? ''), err: String(stderr ?? '') }));
    return;
  }
  const child = spawn(file, argv, { stdio: ['pipe', 'ignore', 'ignore'] });
  child.on('close', code => resolve({ code: code ?? -1, out: '', err: '' }));
  child.on('error', () => resolve({ code: -1, out: '', err: '' }));
  child.stdin.end(input);
});

async function profileCheck() {
  const work = await realpath(await mkdtemp(join(tmpdir(), 'jos-voice-probe-')));
  const marker = `jos-voice-probe-${process.pid}-${Date.now()}`;
  await writeFile(join(work, 'control.txt'), marker);
  const home = await realpath(fileURLToPath(new URL('../README.md', import.meta.url)));
  // The pasteboard as it is now; an empty one gets the marker, so a read is visible.
  const before = (await run('/usr/bin/pbpaste', [])).out;
  const clip = before === '' ? marker : before;
  if (before === '') await run('/usr/bin/pbcopy', [], marker);
  // A throwaway process outside the sandbox for the SIGTERM probe; it goes in `finally`.
  const victim = spawn('/bin/sleep', ['30'], { stdio: 'ignore' });
  let victimGone = false;
  victim.on('exit', () => { victimGone = true; });
  let failed = 0;
  try {
    for (const p of profileProbes({ helper: HELPER, work, pid: process.pid, victim: victim.pid, home })) {
      const r = await run(SANDBOX_EXEC, sandboxArgs({ profile: PROFILE, work, program: p.program, args: p.args }));
      let pass, why;
      if (p.expect === 'info') {
        console.log(`INFO  ${p.name}: ${r.code === 0 ? 'got through' : `refused (exit ${r.code})`}`);
        continue;
      }
      if (p.expect === 'survives') {
        await new Promise(res => setTimeout(res, 500));
        pass = !victimGone;
        why = pass ? `the process is still alive (kill exit ${r.code})` : 'the process was killed';
      } else if (p.expect === 'works') {
        pass = r.code === 0 && (p.program !== '/bin/cat' || r.out === marker);
        why = pass ? 'it ran' : `exit ${r.code}${r.err ? `: ${r.err.trim().split('\n')[0]}` : ''}`;
      } else if (p.program === '/usr/bin/pbpaste') {
        pass = !r.out.includes(clip);
        why = pass ? `exit ${r.code}, nothing read` : 'it read the pasteboard';
      } else {
        pass = r.code !== 0;
        why = pass ? `refused (exit ${r.code})` : 'it got through';
      }
      if (p.program === '/bin/launchctl') {
        // Whatever the exit code said, the job must not exist; one that does goes now.
        if ((await run('/bin/launchctl', ['list', PROBE_JOB])).code === 0) {
          pass = false;
          why = 'the job was made';
          await run('/bin/launchctl', ['remove', PROBE_JOB]);
        }
      }
      if (!pass) failed++;
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${p.name}: ${why}`);
    }
  } finally {
    if (!victimGone) victim.kill('SIGKILL');
    if (before === '') await run('/usr/bin/pbcopy', [], '');
    await rm(work, { recursive: true, force: true });
  }
  console.log(failed === 0 ? 'profile check: all passed' : `profile check: ${failed} failed`);
  return failed === 0;
}

async function transcribe(file) {
  const voice = createVoice({ log: line => console.error(line) });
  if (!voice.available()) {
    console.error(`voice-probe: the helper (${HELPER}) or its profile (${PROFILE}) is missing; run bin/build-voice-helper first`);
    return false;
  }
  voice.enqueue({ id: 'probe', path: file, deviceId: 'probe', device: 'voice-probe' });
  await voice.idle();
  const st = voice.status('probe', 'probe');
  console.log(JSON.stringify(st, null, 2));
  return st?.state === 'done';
}

async function checkBoth() {
  const bare = await run(HELPER, ['--check', '--locale', LOCALE]);
  const terminal = bare.code === 0 ? parseCheck(bare.out) : null;
  const served = await createVoice({ log: () => {} }).check();
  const say = c => (c ? `ready ${c.ready}, status ${c.status}, files on the Mac ${c.onMac ?? 'not said'}, reserved ${c.reserved ?? 'not said'}` : 'no answer');
  console.log(`this terminal:              ${say(terminal)}`);
  console.log(`as the Control Room runs it: ${say(served)}`);
  console.log(checkLine(served));
  return served?.ready === true;
}

const ok = args[0] === '--profile-check' ? await profileCheck() : args[0] === '--check' ? await checkBoth() : await transcribe(args[0]);
process.exit(ok ? 0 : 1);
