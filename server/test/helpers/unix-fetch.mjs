// One HTTP request over a Unix socket, for the tests of the board on the ingest's socket
// (routes.mjs, createIngestHandler). Node's fetch has no socket path, so this answers in
// the few parts of fetch's Response the tests read: `status`, `headers.get(name)`,
// `text()` and `json()`. `body` is sent as it is (a string or a Buffer), with its length.
// Only ever a scratch socket in a temp folder: never the real ingest.sock.
import { request } from 'node:http';

export const viaSocket = (socketPath, { method = 'GET', path = '/api/todos', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : Buffer.from(body);
  const req = request({ socketPath, method, path, agent: false, headers: { host: 'localhost', ...(data ? { 'Content-Length': data.length } : {}), ...headers } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => {
      const text = Buffer.concat(chunks).toString();
      resolve({ status: res.statusCode, headers: { get: name => res.headers[name.toLowerCase()] ?? null }, text: async () => text, json: async () => JSON.parse(text) });
    });
  });
  req.on('error', reject);
  req.end(data ?? undefined);
});
