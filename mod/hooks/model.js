// Pure functions over the Control Room server's JSON: no `$`, no I/O, so the
// pane and the text summary share one set of rules and every rule is unit
// tested. The rules are the first web dashboard's, carried over as they were
// (that page was removed on 2026-11-18, so this file is now their only home):
// a value the server could not read is said to be unknown, never drawn as 0.

export const PRIORITIES = ['P0', 'P1', 'P2', 'P3']

export const LANES = [
  { key: 'idea', title: 'Idea', next: 'doing' },
  { key: 'doing', title: 'Doing', next: 'done' },
  { key: 'done', title: 'Done', next: 'idea' }
]
const LANE = Object.fromEntries(LANES.map(l => [l.key, l]))

export const rank = p => (PRIORITIES.includes(p) ? PRIORITIES.indexOf(p) : PRIORITIES.length)
export const tagKey = t => (typeof t === 'string' ? t.trim().toLowerCase() : '')

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const BLOCKS = '▁▂▃▄▅▆▇█'
const pad = n => String(n).padStart(2, '0')
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const clip = (s, n) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s)

// Theme keys rather than colours, so the pane follows the user's theme.
// The web page's three tiers: accent at the threshold, mid from 70% of it.
export function heat(pct, threshold = 85) {
  if (!Number.isFinite(pct)) return undefined
  if (pct >= threshold) return 'error'
  if (pct >= threshold * 0.7) return 'warning'
  return undefined
}

// A weekly projection rests on the last day's rate, not the week's straight line
// (server/lib/pace.mjs): the line says so, since "ahead of pace" beside a projection
// under 100% reads as a contradiction without it.
const rateNote = pace => (pace.basis === 'recent' && Number.isFinite(pace.basisMs) && pace.basisMs > 0
  ? ` at the last ${Math.max(1, Math.round(pace.basisMs / 3600000))} h rate` : '')

// Each state says exactly what is known; an unrecognised one says nothing.
export function paceNote(pace) {
  if (!pace) return ''
  switch (pace.state) {
    case 'unknown-window': return 'window length not yet observed'
    case 'too-early': return 'too early to project'
    case 'window-ended': return 'window ended · awaiting a fresh reading'
    case 'ahead': return `ahead of pace · projected ${pace.projectedPct}% by reset${rateNote(pace)}`
    case 'under': return `under pace · projected ${pace.projectedPct}% by reset${rateNote(pace)}`
    case 'on': return `on pace · projected ${pace.projectedPct}% by reset${rateNote(pace)}`
    default: return ''
  }
}

export function formatTokens(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(n)
}

// Minute precision: the pane redraws on a timer, so a seconds countdown would
// be stale the moment it was drawn.
export function formatUntil(ms) {
  const total = Math.floor(Math.max(0, ms) / MIN)
  if (total < 60) return `${total}m`
  if (total < 24 * 60) return `${Math.floor(total / 60)}h ${pad(total % 60)}m`
  return `${Math.floor(total / (24 * 60))}d ${Math.floor((total % (24 * 60)) / 60)}h`
}

export function formatAgo(ms) {
  const s = Math.floor(Math.max(0, ms) / 1000)
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

// A bare YYYY-MM-DD is a calendar date, read as local midnight; a full
// timestamp is an instant, shown as the local date it falls on.
export function parseDate(value) {
  if (typeof value !== 'string' || !value) return null
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatDate(value) {
  const d = parseDate(value)
  return d ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : '—'
}

export function daysUntil(value, now) {
  const d = parseDate(value)
  return d ? Math.ceil((d.getTime() - now) / DAY) : null
}

export const money = v => (Number.isFinite(v) ? `$${v.toFixed(2)}` : '—')

export function clockTime(now) {
  const d = new Date(now)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// An unknown percentage is hatched, never an empty bar, which would claim 0%.
export function bar(pct, width) {
  const w = Math.max(1, Math.floor(width))
  if (!Number.isFinite(pct)) return '╌'.repeat(w)
  const filled = Math.round((Math.min(100, Math.max(0, pct)) / 100) * w)
  return '█'.repeat(filled) + '░'.repeat(w - filled)
}

// Real readings only. When there are more than fit, evenly spaced ones are
// kept (always the first and the newest); nothing is averaged or filled in.
// Scaled to at least 100, as the web sparkline is, so 5% does not look full.
export function sparkline(series, width) {
  const points = Array.isArray(series)
    ? series.filter(p => Number.isFinite(p?.t) && Number.isFinite(p?.pct))
    : []
  if (points.length < 2) return null
  const w = Math.max(2, Math.floor(width))
  const picked = points.length <= w
    ? points
    : Array.from({ length: w }, (_, i) => points[Math.round((i * (points.length - 1)) / (w - 1))])
  const max = Math.max(100, ...points.map(p => p.pct))
  return picked
    .map(p => BLOCKS[Math.min(7, Math.max(0, Math.round((p.pct / max) * 7)))])
    .join('')
}

// A missing envelope is the strongest form of unavailable: nothing was heard.
export function envelopeOf(payload, key) {
  const e = payload?.[key]
  if (isObject(e) && typeof e.status === 'string') {
    return { data: e.data ?? null, status: e.status, error: e.error ?? null, fetchedAt: e.fetchedAt ?? null }
  }
  return { data: null, status: 'unavailable', error: 'no response from the server yet', fetchedAt: null }
}

export function staleNote(env, now) {
  if (env.status !== 'stale') return ''
  return Number.isFinite(env.fetchedAt) ? `stale · ${formatAgo(now - env.fetchedAt)}` : 'stale'
}

const listOf = env => (Array.isArray(env.data) ? env.data : [])

// A cron launchd loaded but never ran has no exit status: not failing, not
// OK. An ingested cron that reports neither is unknown.
export function cronState(c) {
  if (c.state === 'ok' || c.state === 'failed' || c.state === 'never') return c.state
  if (c.ok === false) return 'failed'
  if (c.ok === true) return 'ok'
  return 'unknown'
}

const CRON_ORDER = { failed: 0, unknown: 1, never: 2, ok: 2 }

export function cronList(payload) {
  return [...listOf(envelopeOf(payload, 'crons')), ...listOf(envelopeOf(payload, 'ingestCrons'))]
    .map((c, i) => ({ c, i }))
    .sort((a, b) =>
      CRON_ORDER[cronState(a.c)] - CRON_ORDER[cronState(b.c)] ||
      (a.c.nextRunAt ?? Infinity) - (b.c.nextRunAt ?? Infinity) ||
      a.i - b.i)
    .map(x => x.c)
}

// A job whose failure the owner has acknowledged on the page: the server puts the
// active ack on its row (`crons[].ack`, server/lib/acks.mjs decoratePayload). The job
// still failed, so it stays red and counted; "acked" says someone has seen it.
export const isAcked = c => isObject(c?.ack)

export function cronSummary(list) {
  const failing = list.filter(c => c.ok === false).length
  const acked = list.filter(c => c.ok === false && isAcked(c)).length
  const unknown = list.filter(c => cronState(c) === 'unknown').length
  return `${failing} failing${acked > 0 ? ` (${acked} acked)` : ''} · ${list.length} scheduled` + (unknown > 0 ? ` · ${unknown} unknown` : '')
}

// Whether this pane can write the board (server/lib/board-token.mjs): with the board's
// write token on, a write needs the token or the page on a paired device, and the pane has
// neither (its PUT is answered 403). The health panel says the token's mode: `on` or
// `broken` (a file that can't be used refuses a write with no token too) is locked,
// `off` is open, and anything else (an older server, no reading yet) is not known: null.
export function boardLocked(payload) {
  const state = envelopeOf(payload, 'health').data?.boardToken?.state
  if (state === 'on' || state === 'broken') return true
  return state === 'off' ? false : null
}
export const LOCKED_NOTE = 'Read-only here: the board\'s write token is on. Change the board on the web page (a paired device), or ask the lead.'
export const LOCKED_SAVE = 'Not saved: the board\'s write token is on, and this pane has none. Change it on the web page (a paired device), or ask the lead.'

// A missing `running` is not tracked: the server stopped polling running agents
// on 2026-10-30, so its projects carry none, and only the count is said.
// `running: null` (an ingested row) means it could not be read, which is not
// the same fact as idle.
export function projectList(payload) {
  const items = [...listOf({ data: envelopeOf(payload, 'sessions').data?.projects }), ...listOf(envelopeOf(payload, 'ingestProjects'))]
  const runningUnknown = items.some(p => p.running === null)
  const runningTracked = items.some(p => p.running === true || p.running === false)
  const summary = runningUnknown
    ? `${items.length} total · running unknown`
    : runningTracked
      ? `${items.filter(p => p.running === true).length} running · ${items.length} total`
      : `${items.length} total`
  return { items, summary, runningUnknown, runningTracked }
}

// The account's own usage response wins; hand-entered figures (the ingest
// feed, then config.json) only stand in when it cannot be read.
export function creditsView(payload) {
  const account = envelopeOf(payload, 'accountCredits')
  if (isObject(account.data) && Array.isArray(account.data.grants)) {
    const balance = account.data.usageCredits?.balance
    return { source: 'account', env: account, grants: account.data.grants, usageBalance: Number.isFinite(balance) ? balance : null }
  }
  const ingest = envelopeOf(payload, 'ingestCredits')
  const config = envelopeOf(payload, 'config')
  const fromIngest = isObject(ingest.data) ? ingest.data : null
  const hand = fromIngest ?? (isObject(config.data?.credits) ? config.data.credits : null)
  if (hand) {
    const dated = !hand.updatedAt && fromIngest && Number.isFinite(ingest.fetchedAt)
      ? new Date(ingest.fetchedAt).toISOString().slice(0, 10)
      : hand.updatedAt ?? null
    return {
      source: 'hand',
      env: fromIngest ? ingest : config,
      balance: Number.isFinite(hand.balance) ? hand.balance : null,
      spent: Number.isFinite(hand.spent) ? hand.spent : null,
      monthlyLimit: Number.isFinite(hand.monthlyLimit) ? hand.monthlyLimit : null,
      promoExpiresOn: hand.promoExpiresOn ?? null,
      updatedAt: dated
    }
  }
  return { source: null, reason: account.error ?? 'no credits source has reported' }
}

// --- Due dates ---
// An item's optional `due` is a plain local date, YYYY-MM-DD, with no time of
// day. The test is the server's own (isDueDate in server/todos.mjs): the shape,
// and a real calendar day, so 2026-02-30 and 2026-13-01 are refused. The chip
// is the web page's (web/src/lib/due.js), on calendar-day numbers rather than
// local Date objects, so a timezone or DST change cannot move a date by a day.
// The month and day checks overlap (either one beside the year is enough);
// both stay, so this reads line for line as the server's copy does.
const DUE = /^(\d{4})-(\d{2})-(\d{2})$/
export const isDueDate = v => {
  const m = typeof v === 'string' && DUE.exec(v)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

// What a typed due date means: '' clears it (or, on a new idea, means none),
// a real date sets it, anything else is refused with the reason, before any
// request goes out. `words` changes only the message, never the check.
export const ADD_DUE_WORDS = { refused: 'Not added', empty: 'for no date' }
export function readDue(value, words = {}) {
  const { refused = 'Not saved', empty = 'to clear it' } = words
  const typed = String(value ?? '').trim()
  if (typed === '') return { due: '' }
  if (isDueDate(typed)) return { due: typed }
  return { error: `${refused}: a due date is written YYYY-MM-DD, such as 2026-11-25, or left empty ${empty} (got ${JSON.stringify(clip(typed, 24))})` }
}

// As the page writes it: a date only when one is set; clearing drops the key.
export function withDue(todo, due) {
  const { due: _old, ...rest } = todo
  return due ? { ...rest, due } : rest
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayNumber = s => {
  const m = typeof s === 'string' && DUE.exec(s)
  if (!m) return null
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY)
}

// Today on this machine's clock, as YYYY-MM-DD.
export const localToday = now => {
  const d = new Date(now)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// The chip's words and state, or null for none:
//   overdue: passed and not done; soon: today or within 2 days;
//   later: further out; done: the item is done, the date shown plainly.
export function dueChip(due, lane, today) {
  const d = dayNumber(due)
  const t = dayNumber(today)
  if (d === null || t === null) return null
  const diff = d - t
  const weekday = WEEKDAYS[((d % 7) + 7 + 4) % 7] // 1970-01-01 was a Thursday
  const date = due.slice(0, 4) === today.slice(0, 4) ? due.slice(5) : due
  const state = lane === 'done' ? 'done' : diff < 0 ? 'overdue' : diff <= 2 ? 'soon' : 'later'
  let label
  if (state === 'done') label = `Due ${weekday} ${date}`
  else if (diff < 0) label = `Overdue ${weekday} ${date}`
  else if (diff === 0) label = 'Due today'
  else if (diff === 1) label = 'Due tomorrow'
  else label = `Due ${weekday} ${date}`
  return { label, state }
}

// Priority first, then the nearer due date, as the page sorts (no date last).
const dueKey = t => (isDueDate(t.due) ? t.due : '9999-99-99')
const byPriority = (a, b) => rank(a.priority) - rank(b.priority) || dueKey(a).localeCompare(dueKey(b))

// Stage: the three lanes. Tag: one group per tag, case-folded, ranked by its
// best OPEN priority, done items sinking within it. Both as the web page.
export function groupTodos(todos, groupBy) {
  const list = Array.isArray(todos) ? todos : []
  if (groupBy !== 'tag') {
    return LANES.map(lane => ({ key: lane.key, title: lane.title, items: list.filter(t => t.lane === lane.key).sort(byPriority) }))
  }
  const map = new Map()
  for (const t of list) {
    const k = tagKey(t.tag)
    if (!map.has(k)) map.set(k, { key: `tag:${k}`, title: (typeof t.tag === 'string' && t.tag.trim()) || 'No tag', items: [] })
    map.get(k).items.push(t)
  }
  return [...map.values()]
    .map(g => {
      g.items.sort((a, b) => (a.lane === 'done') - (b.lane === 'done') || byPriority(a, b))
      const open = g.items.filter(t => t.lane !== 'done')
      return { ...g, best: open.length ? Math.min(...open.map(t => rank(t.priority))) : PRIORITIES.length + 1 }
    })
    .sort((a, b) => a.best - b.best || a.title.localeCompare(b.title))
    .map(({ best, ...g }) => g)
}

// Tags as the add box offers them: one per case-folded tag, first-seen casing.
export function tagChoices(todos) {
  const seen = new Map()
  for (const t of Array.isArray(todos) ? todos : []) {
    const k = tagKey(t.tag)
    if (k && !seen.has(k)) seen.set(k, t.tag.trim())
  }
  return [...seen.values()]
}

export function cyclePriority(todo) {
  const i = PRIORITIES.indexOf(todo.priority)
  if (i === PRIORITIES.length - 1) {
    const { priority: _dropped, ...rest } = todo
    return rest
  }
  return { ...todo, priority: PRIORITIES[i + 1] }
}

export function advanceStage(todo) {
  return { ...todo, lane: LANE[todo.lane]?.next ?? 'idea' }
}

export const nextLaneTitle = todo => LANE[LANE[todo.lane]?.next ?? 'idea'].title

// A new idea; `due` is set only when it is a real date (the caller reads the
// typed text with readDue first), so no date means no key, as the page writes it.
export function makeTodo({ text, tag, due }, id) {
  const body = typeof text === 'string' ? text.trim() : ''
  if (!body) return null
  const label = typeof tag === 'string' ? tag.trim() : ''
  const todo = label ? { id, text: body, lane: 'idea', tag: label } : { id, text: body, lane: 'idea' }
  return isDueDate(due) ? { ...todo, due } : todo
}

// `null` when the item is gone (changed elsewhere), so the caller writes nothing.
export function updateItem(list, id, change) {
  if (!list.some(t => t.id === id)) return null
  return list.map(t => (t.id === id ? change(t) : t))
}

export function removeItem(list, id) {
  if (!list.some(t => t.id === id)) return null
  return list.filter(t => t.id !== id)
}

export function workPrompt(todo) {
  const facts = [todo.tag, todo.priority].filter(Boolean).join(', ')
  return `Let's work on this to-do from my Control Room board: "${todo.text}"${facts ? ` [${facts}]` : ''}.`
}

const unavailable = env => `unavailable — ${env.error ?? 'no reading yet'}`
const staleMark = (env, now) => {
  const note = staleNote(env, now)
  return note ? ` *(${note})*` : ''
}

// Free text from the server goes into a markdown row, so a stray * or | in a
// to-do cannot turn into formatting it never had.
export const md = s => String(s ?? '').replace(/([\\`*_|<>[\]~])/g, '\\$1')

function limitsBlock(payload, now) {
  const env = envelopeOf(payload, 'usage')
  const limits = Array.isArray(env.data?.limits) ? env.data.limits : null
  if (env.status === 'unavailable' || !limits) return { bullet: `- **Limits** ${unavailable(env)}` }
  const rows = limits.map(l => {
    const at = Date.parse(l.resetsAt)
    const used = Number.isFinite(l.pct) ? `${l.pct}%` : '—'
    return `| ${md(l.label)} | ${used} | ${Number.isFinite(at) ? formatUntil(at - now) : '—'} |`
  })
  const note = staleNote(env, now)
  return { table: ['| Limit | Used | Resets in |', '|---|--:|---|', ...rows].join('\n') + (note ? `\n\n*Limits ${note}*` : '') }
}

function creditsBullet(payload, now) {
  const view = creditsView(payload)
  if (view.source === 'account') {
    const parts = view.grants.map(g =>
      `${md(g.label)} ${money(g.remaining)} of ${money(g.limit)} left` + (g.expiresAt ? `, expires ${formatDate(g.expiresAt)}` : ''))
    if (parts.length === 0) parts.push('no included or promotional credit')
    if (view.usageBalance !== null) parts.push(`usage credits ${money(view.usageBalance)}`)
    return `- **Credits** ${parts.join('; ')}${staleMark(view.env, now)}`
  }
  if (view.source === 'hand') {
    return `- **Credits** ${money(view.balance)} balance (hand-entered, updated ${formatDate(view.updatedAt)})${staleMark(view.env, now)}`
  }
  return `- **Credits** unavailable — ${view.reason}`
}

function planBullet(payload, now) {
  const env = envelopeOf(payload, 'plan')
  const tier = env.status !== 'unavailable' ? env.data?.tier : null
  if (!tier) return `- **Plan** ${unavailable(env)}`
  const renews = envelopeOf(payload, 'config').data?.plan?.nextRenewal
  return `- **Plan** ${md(tier)}${renews ? `, renews ${formatDate(renews)}` : ''}${staleMark(env, now)}`
}

function projectsBullet(payload, now) {
  const env = envelopeOf(payload, 'sessions')
  if (env.status === 'unavailable') return `- **Projects** ${unavailable(env)}`
  const { items, runningUnknown, runningTracked } = projectList(payload)
  if (runningUnknown) return `- **Projects** ${items.length} total, running unknown${staleMark(env, now)}`
  if (!runningTracked) return `- **Projects** ${items.length} total${staleMark(env, now)}`
  const running = items.filter(p => p.running === true).map(p => md(p.name))
  return `- **Projects** ${running.length} of ${items.length} running${running.length ? `: ${running.join(', ')}` : ''}${staleMark(env, now)}`
}

function cronsBullet(payload, now) {
  const env = envelopeOf(payload, 'crons')
  const ingest = envelopeOf(payload, 'ingestCrons')
  if (env.status === 'unavailable' && ingest.status === 'unavailable') return `- **Crons** ${unavailable(env)}`
  const list = cronList(payload)
  const failing = list.filter(c => cronState(c) === 'failed').map(c => `${md(c.name)}${isAcked(c) ? ' (acked)' : ''}`)
  const unknown = list.filter(c => cronState(c) === 'unknown').length
  return `- **Crons** ${failing.length} of ${list.length} failing` +
    (failing.length ? `: ${failing.join(', ')}` : '') +
    (unknown ? ` · ${unknown} unknown` : '') +
    staleMark(env, now)
}

function todoBlock(todos, now) {
  if (!Array.isArray(todos)) return '**To-dos** unavailable'
  const count = lane => todos.filter(t => t.lane === lane).length
  const lines = [`**To-dos** ${plural(count('idea'), 'idea')} · ${count('doing')} doing · ${count('done')} done`]
  const today = localToday(now)
  // Read on phones, so one short line per item, not a paragraph.
  const item = t => {
    const chip = dueChip(t.due, t.lane, today)
    return `${md(clip(String(t.text ?? ''), 72))}${t.tag ? ` · ${md(t.tag)}` : ''}${chip ? ` · ${chip.state === 'overdue' ? `**${chip.label}**` : chip.label}` : ''}`
  }
  todos.filter(t => t.lane !== 'done' && rank(t.priority) <= 1).sort(byPriority).slice(0, 5)
    .forEach(t => lines.push(`- **${t.priority}** ${item(t)}`))
  todos.filter(t => t.lane === 'doing' && rank(t.priority) > 1).slice(0, 3)
    .forEach(t => lines.push(`- **Doing** ${item(t)}`))
  return lines.join('\n')
}

// An alert's words for the pane and the summary. A local script's alert (kind `local`,
// server/lib/local-alerts.mjs) carries a script's own title, so it says where it came
// from: "Jarvis failed to start (local script)" (Ultron's L2, 2026-11-19).
export const alertLabel = a => (typeof a?.text === 'string' && a.text !== ''
  ? (a.kind === 'local' ? `${a.text} (local script)` : a.text)
  : '')

// The board as markdown, for where no pane draws: `claude -p`, and the Claude
// app over Remote Control, which draws the command's row and no mod pane. The
// first line reads on after the "control-room:" prefix Claude Code adds. Claude
// reads it too, so it stays short.
export function summaryText({ payload, todos, now, url, error = null, fetchedAt = null }) {
  if (error && !payload) return `**Control Room unreachable** at ${url}: ${error}`
  const alerts = Array.isArray(payload?.alerts) ? payload.alerts.map(alertLabel).filter(Boolean) : []
  const head = error
    ? `**Control Room unreachable** at ${url}: ${error}. Last reading, from ${Number.isFinite(fetchedAt) ? formatAgo(now - fetchedAt) : 'an unknown time'}:`
    : `as of ${clockTime(now)} · ${alerts.length ? `**${plural(alerts.length, 'alert')}**` : 'no alerts'}`
  const limits = limitsBlock(payload, now)
  const blocks = [head]
  if (alerts.length) blocks.push(alerts.map(a => `- **${md(a)}**`).join('\n'))
  if (limits.table) blocks.push(limits.table)
  blocks.push([limits.bullet, creditsBullet(payload, now), planBullet(payload, now), projectsBullet(payload, now), cronsBullet(payload, now)].filter(Boolean).join('\n'))
  blocks.push(todoBlock(todos, now))
  return blocks.join('\n\n')
}
