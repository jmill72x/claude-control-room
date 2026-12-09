// Stop with Face ID (war room slice 2; server/lib/agent-stop.mjs, server/lib/stepup.mjs):
// the plain conversions between the server's JSON and WebAuthn's buffers, and the
// sheet's words. Checked by web/test/orbit-stop.test.js.

export function toBuf(b64url) {
  const s = String(b64url).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
export function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The server's creation options, with the ids and challenge as buffers.
export function creationOptions(o) {
  return {
    ...o,
    challenge: toBuf(o.challenge),
    user: { ...o.user, id: toBuf(o.user.id) },
    excludeCredentials: (o.excludeCredentials ?? []).map(c => ({ ...c, id: toBuf(c.id) }))
  };
}
export function requestOptions(o) {
  return { ...o, challenge: toBuf(o.challenge), allowCredentials: (o.allowCredentials ?? []).map(c => ({ ...c, id: toBuf(c.id) })) };
}

// A made passkey as the server takes it: the key as SPKI (getPublicKey), never CBOR.
export function registration(cred) {
  const r = cred.response;
  const key = typeof r.getPublicKey === 'function' ? r.getPublicKey() : null;
  const auth = typeof r.getAuthenticatorData === 'function' ? r.getAuthenticatorData() : null;
  if (!key || !auth) throw new Error('this browser can\'t hand over the passkey\'s key; set up Face ID in Safari on the iPhone or iPad');
  return { credentialId: toB64(cred.rawId), clientDataJSON: toB64(r.clientDataJSON), authenticatorData: toB64(auth), publicKey: toB64(key) };
}
export function assertion(cred) {
  const r = cred.response;
  return { credentialId: toB64(cred.rawId), clientDataJSON: toB64(r.clientDataJSON), authenticatorData: toB64(r.authenticatorData), signature: toB64(r.signature) };
}

// The confirm sheet's question, from the row the page already shows.
export function stopQuestion(row) {
  return { title: `Stop ${row.name}?`, detail: `${row.task}, running ${row.running}.` };
}
// A WebAuthn refusal in words: the user closed Face ID, or it timed out.
export function faceIdError(err) {
  if (err?.name === 'NotAllowedError') return 'Face ID was cancelled or timed out. Nothing was sent.';
  if (err?.name === 'InvalidStateError') return 'This device already has a passkey for stops.';
  return err?.message ?? 'Face ID failed. Nothing was sent.';
}

// How a made passkey comes to count (server/lib/stepup.mjs; board 0a4fdfbb): the very
// first one by a code at the Mac mini, every later one with Face ID on a device that
// already has it (a card in its Chat tab). The sheets' words for each, so a Stop and a
// Jarvis restart say the same. `what` is what the sheet is for ("A stop", "A restart").
export const setupWords = what => `${what} needs Face ID on this device. Set it up once: make the passkey here, then confirm it on a device that already has Face ID (or, when this is the first device to set it up, with a code at the Mac mini).`;
// A set-up made earlier that still waits: `how` is the status's `pendingHow` ('ask' or
// 'code'), `until` a clock time in words or null.
export function pendingWords(how, until = null) {
  const by = until ? ` until ${until}` : '';
  return how === 'ask'
    ? `A Face ID set-up from this device is waiting for Face ID on a device that already has it${by}. Confirm the card in that device's Chat tab.`
    : `A Face ID set-up from this device is waiting for its code at the Mac mini${by}. Confirm it there.`;
}
// Right after a set-up the server only asked for (its answer's `ask`, read by
// machine-ask.js's askedNote: { check, where }): where to confirm it.
export const askedWords = note => `Now confirm it with Face ID on ${note?.where ?? 'a device that already has Face ID'}: its Chat tab shows a card for the next 5 minutes, with this check word:`;
