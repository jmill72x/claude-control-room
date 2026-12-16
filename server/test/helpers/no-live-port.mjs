// A guard for tests that must never reach the live dashboard (Run B's tests, board
// 2f194102): once imported, any connect from this test process to port 8322 (the live
// server's, on any host) is recorded and refused before a socket opens. The file that
// imports it ends with `guardLivePort(test, assert)`, which adds two tests: one proves
// the guard catches a connect, the other fails the file if anything tried one.
//
// Node's http, fetch and net clients all connect through net.Socket.prototype.connect,
// so patching it there covers them.
import net from 'node:net';

export const LIVE_PORT = 8322;
const attempts = [];
const realConnect = net.Socket.prototype.connect;

const portOf = args => {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (first !== null && typeof first === 'object') return Number(first.port);
  return typeof first === 'number' || (typeof first === 'string' && /^\d+$/.test(first)) ? Number(first) : NaN;
};

net.Socket.prototype.connect = function guardedConnect(...args) {
  if (portOf(args) === LIVE_PORT) {
    attempts.push(new Error('a connect to the live port').stack);
    throw new Error(`a test tried to connect to port ${LIVE_PORT}, the live dashboard's`);
  }
  return realConnect.apply(this, args);
};

export const liveConnects = () => attempts.length;

export function guardLivePort(test, assert) {
  test('the guard: a connect to :8322 is refused and counted', async () => {
    const before = attempts.length;
    assert.throws(() => net.connect(LIVE_PORT, '127.0.0.1'), /live dashboard/);
    assert.throws(() => net.connect({ port: LIVE_PORT, host: 'localhost' }), /live dashboard/);
    await assert.rejects(() => fetch(`http://127.0.0.1:${LIVE_PORT}/api/todos`));
    assert.ok(attempts.length >= before + 3, 'each try was counted');
    // The guard's own tries are not the file's.
    attempts.length = before;
  });
  test('nothing in this file tried to connect to :8322', () => {
    assert.equal(attempts.length, 0, attempts[0] ?? '');
  });
}
