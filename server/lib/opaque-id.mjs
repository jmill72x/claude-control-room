// A board id that may leave this process in words (moved here from
// lib/proactive-text.mjs so lib/bundle-text.mjs can share it; proactive-text.mjs still
// exports all three).
//
// Only an opaque shape (Ultron's M1, 11-18: the board takes any non-empty id, and a
// plain-looking one such as "Jarvis-system-note.approve-pending-pairing" would reach the
// lead verbatim). A UUID (the page's and Jarvis's) or a 13-digit time and a short random
// part (the mod's fallback when randomUUID is missing). Any other id is "an item", and
// the page and the lead find it by its other fields. The 8-hex and short-number shapes
// went (Ultron's N1, 11-18): no writer makes them (only the empty board's seed numbers
// its three items). On 2026-11-19 every open live item was a UUID (226) or the mod's
// shape (17).
export const OPAQUE_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9]{13}-[a-z0-9]{6,12})$/;
export const opaqueId = v => (typeof v === 'string' && OPAQUE_ID.test(v) ? v : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// How the lead's event says an id (Ultron's N1, 11-18): a UUID whole; the mod's shape by
// its 13-digit time only, since its random part may be up to 12 letters, enough for a
// word ("1763452800000-approvenowxx"). The page's view keeps the whole id for its link.
export const saidId = v => (typeof v !== 'string' ? null : UUID.test(v) ? v : OPAQUE_ID.test(v) ? v.slice(0, 13) : null);
