// A software platform authenticator for tests of the Face ID step-up (lib/stepup.mjs):
// one P-256 key made here, signing what a passkey would, with the flags and the counter
// under the test's control. Plus two things tests want beside it: a device enrolled
// straight through the store, and a request handed to a router with no socket in
// between. Every name and host is invented.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { Readable } from 'node:stream';

export const HOST = 'jos.example.test';
export const ORIGIN = `https://${HOST}`;
// What a same-origin fetch from the page carries.
export const PAGE = Object.freeze({ host: HOST, origin: ORIGIN, 'sec-fetch-site': 'same-origin' });
const sha = b => createHash('sha256').update(b).digest();
const b64u = b => Buffer.from(b).toString('base64url');
let made = 0;

export function authenticator({ rpId = HOST, flags = 0x05, counter = 0 } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const a = { flags, counter, rpId, credId: Buffer.from(`cred-${++made}`), spki: publicKey.export({ format: 'der', type: 'spki' }) };
  const head = (fl, n) => { const h = Buffer.alloc(37); sha(Buffer.from(a.rpId)).copy(h, 0); h[32] = fl; h.writeUInt32BE(n, 33); return h; };
  a.create = ({ challenge, origin = ORIGIN }) => {
    const cd = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin }));
    const len = Buffer.alloc(2); len.writeUInt16BE(a.credId.length);
    // A COSE EC2 key as an authenticator writes it: {1:2, 3:-7, -1:1, -2:x, -3:y}.
    const cose = Buffer.concat([Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), Buffer.from(jwk.x, 'base64url'), Buffer.from([0x22, 0x58, 0x20]), Buffer.from(jwk.y, 'base64url')]);
    const authData = Buffer.concat([head(a.flags | 0x40, a.counter), Buffer.alloc(16), len, a.credId, cose]);
    return { clientDataJSON: b64u(cd), authenticatorData: b64u(authData), publicKey: b64u(a.spki), credentialId: b64u(a.credId) };
  };
  a.get = ({ challenge, origin = ORIGIN, fl = a.flags, n = ++a.counter }) => {
    const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin }));
    const authData = head(fl, n);
    const signature = sign('sha256', Buffer.concat([authData, sha(cd)]), { key: privateKey, dsaEncoding: 'der' });
    return { clientDataJSON: b64u(cd), authenticatorData: b64u(authData), signature: b64u(signature), credentialId: b64u(a.credId) };
  };
  return a;
}

// A confirmed passkey for a device ({ id, name }, an approver), through the store's own
// three steps. Answers the authenticator that holds its key. The first one in a store is
// confirmed as the machine does it, by its code; with a holder there already the store
// refuses that (board 0a4fdfbb), and this stands in for the holder's Face ID
// (`confirmMade`, what an ask's run calls once an answer was verified).
export async function enrol(stepUp, devices, device, auth = authenticator()) {
  const o = stepUp.registerOptions(device, ORIGIN);
  if (!o.ok) throw new Error(o.error);
  const r = stepUp.register(device, auth.create({ challenge: o.options.challenge }), ORIGIN);
  if (!r.ok) throw new Error(r.error);
  const isApprover = id => devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true);
  let c = await stepUp.confirm(r.code, { name: device.name, isApprover });
  if (!c.ok && c.holder === true) c = await stepUp.confirmMade(r.reg, { by: 'Face ID on a holder (the test)', isApprover });
  if (!c.ok) throw new Error(c.error);
  return auth;
}

// One request handed straight to a router's handler: { status, json, headers }.
export function direct(handler, { method = 'POST', path, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const raw = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
    const req = Object.assign(Readable.from(raw), { method, url: path, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers } });
    const res = {
      headersSent: false, status: null, headers: {},
      writeHead(code, h = {}) { if (this.headersSent) throw new Error('writeHead twice'); this.status = code; this.headers = h; this.headersSent = true; return this; },
      end(text) { let json = null; try { json = JSON.parse(text); } catch { json = null; } resolve({ status: this.status, json, headers: this.headers }); }
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

