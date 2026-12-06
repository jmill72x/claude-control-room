// The Control Room as a pane in Claude Code, and as text where no pane draws.
//
// This module owns every mods API call; model.js holds the rules and view.js
// the drawing, both pure. The server stays the single source: the mod only
// reads /api/dashboard and /api/todos and writes /api/todos, exactly as the
// web page does, so the two can never disagree about what is true.

import { summaryText, cyclePriority, advanceStage, makeTodo, updateItem, removeItem, workPrompt, readDue, withDue, ADD_DUE_WORDS, boardLocked, LOCKED_SAVE } from './model.js'
import { paneTree, NO_TAG } from './view.js'

// The pane's id, the plugin's name and the /control-room command keep the old
// name (settings and habits name them); the words on screen say JarvisOS
// (board a2c3dba9; server/test/name-jarvisos.test.mjs holds them).
const PANE = 'control-room'
const TITLE = 'JarvisOS'
const DEFAULT_URL = 'http://127.0.0.1:8322'
// $.http.fetch has no timeout of its own. On 2026-10-02 the server went deaf
// for four days and every request to it hung; without this the pane would
// have hung with it.
const FETCH_TIMEOUT_MS = 5_000
// Requests that timed out but never settled. Past this many, polling waits
// for one to come back rather than piling more onto a dead socket.
const MAX_UNSETTLED = 4
// What a 409 says: someone else's write landed between this pane's read and
// its write, so nothing was written over it.
const STALE_MESSAGE = 'Not saved: the board changed elsewhere. Reloaded the current board; make the change again.'
const STALE_UNREAD = 'Not saved: the board changed elsewhere. Press r to reload, then make the change again.'

let options = {}
let paneOpen = false
let refreshing = null
let unsettled = 0

const st = {
  tab: 'usage',
  groupBy: 'stage',
  selected: null,
  confirmDelete: null,
  editing: null,
  editingDue: null,
  dueDraft: null,
  newTag: NO_TAG,
  // What the Add an idea fields hold, kept as typed so a refused add (a bad
  // date, a failed write) leaves both to fix rather than empty.
  newText: '',
  newDue: '',
  showDone: false,
  payload: null,
  fetchedAt: null,
  payloadError: null,
  todos: null,
  todosError: null,
  // True while the board's write token keeps this pane from writing (model.js, boardLocked).
  todosLocked: false,
  saving: false
}

// The manifest's userConfig default fills dashboard_url in on every load, so
// DEFAULT_URL only stands in when options are missing entirely. To point the
// mod elsewhere, change the setting (pluginConfigs), not this constant: a test
// copy that edited only the constant once wrote to the live board.
const baseUrl = () => String(options.dashboard_url || DEFAULT_URL).replace(/\/+$/, '')
const messageOf = err => String(err?.message ?? err ?? 'unknown error')
const newId = () =>
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`

// Races a request against a timer from $.clock, so a hung server reads as a
// timeout, and counts requests that are still outstanding after one.
async function timed($, request) {
  unsettled += 1
  const settled = request.finally(() => { unsettled -= 1 })
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = $.clock.after(FETCH_TIMEOUT_MS, () => reject(new Error(`timed out after ${FETCH_TIMEOUT_MS / 1000}s`)))
  })
  try {
    return await Promise.race([settled, timeout])
  } finally {
    timer?.cancel()
  }
}

async function getJson($, path) {
  const res = await timed($, $.http.fetch(baseUrl() + path))
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return JSON.parse(res.text)
}

// The board with its revision: the server sends it as an ETag (header names
// come lower-cased), and the PUT hands it back as If-Match.
async function getBoard($) {
  const res = await timed($, $.http.fetch(baseUrl() + '/api/todos'))
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const list = JSON.parse(res.text)
  if (!Array.isArray(list)) throw new Error('the server sent no list')
  return { list, etag: res.headers?.etag || null }
}

// Reads both endpoints. A failure never replaces the last good reading: the
// figures stay, and the error says why they are old.
async function refresh($) {
  if (refreshing) return refreshing
  if (unsettled >= MAX_UNSETTLED) {
    st.payloadError = `${unsettled} requests are still unanswered; waiting for one to return`
    $.ui.invalidate('ui.render')
    return
  }
  refreshing = (async () => {
    const [dashboard, todos] = await Promise.allSettled([getJson($, '/api/dashboard'), getJson($, '/api/todos')])
    if (dashboard.status === 'fulfilled') {
      st.payload = dashboard.value
      st.fetchedAt = await $.clock.now()
      st.payloadError = null
      // The board's write token, as the health panel says it: on locks the To-dos tab,
      // off opens it again; no word leaves it as it was (a refused write locks it too).
      const lock = boardLocked(st.payload)
      if (lock !== null) st.todosLocked = lock
    } else {
      st.payloadError = messageOf(dashboard.reason)
    }
    if (todos.status === 'fulfilled' && Array.isArray(todos.value)) {
      st.todos = todos.value
      if (!st.todos.some(t => t.id === st.selected)) st.selected = null
    }
    $.ui.invalidate('ui.render')
  })()
  try {
    await refreshing
  } finally {
    refreshing = null
  }
}

// Read-modify-write against the server's current list, so an edit made on
// the web page a moment ago is not overwritten by this pane's older copy.
// `change` returns null when its item is gone, and then nothing is written.
// The PUT carries the read's revision as If-Match, as the page and Jarvis's
// board-write do, so a write that lands between this read and this write is
// never overwritten: the server answers 409, and the pane re-reads and says so.
// A server that sent no ETag gets `*` (no check), as the page sends.
// Resolves true only when the server took the write.
async function saveTodos($, change) {
  st.saving = true
  st.todosError = null
  $.ui.invalidate('ui.render')
  try {
    const { list: current, etag } = await getBoard($)
    const next = change(current)
    if (next === null) {
      st.todos = current
      st.todosError = 'That to-do changed elsewhere; showing the current list'
      return
    }
    const res = await timed($, $.http.fetch(baseUrl() + '/api/todos', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': etag ?? '*' },
      body: JSON.stringify(next)
    }))
    // Never retried: the change was made from a list that is no longer the
    // board, so the person sees the new board and decides again. (The 428 a
    // browser gets for a PUT with no If-Match cannot reach this: it always sends one.)
    if (res.status === 409) {
      try {
        st.todos = (await getBoard($)).list
        st.todosError = STALE_MESSAGE
      } catch {
        st.todos = current
        st.todosError = STALE_UNREAD
      }
      return
    }
    if (!res.ok) {
      let detail = ''
      try { detail = JSON.parse(res.text)?.error ?? '' } catch { detail = '' }
      // Show what the server holds, not the change it refused.
      st.todos = current
      // The board's write token refused it (the server's own words name the token): the
      // pane has none, so it says so in plain words and stops offering writes until a
      // reading of the health panel says the token is off (model.js, boardLocked).
      if ((res.status === 403 || res.status === 503) && /write token/.test(detail)) {
        st.todosLocked = true
        st.todosError = LOCKED_SAVE
        return
      }
      st.todosError = `Not saved: HTTP ${res.status}${detail ? ` · ${detail}` : ''}`
      return
    }
    const written = JSON.parse(res.text)
    st.todos = Array.isArray(written) ? written : next
    return true
  } catch (err) {
    st.todosError = `Not saved: ${messageOf(err)}`
  } finally {
    st.saving = false
    $.ui.invalidate('ui.render')
  }
}

async function summary($) {
  return summaryText({
    payload: st.payload,
    todos: st.todos,
    now: await $.clock.now(),
    url: baseUrl(),
    error: st.payloadError,
    fetchedAt: st.fetchedAt
  })
}

const USAGE = 'Usage: /control-room [summary|close]. With no argument it opens the pane; summary prints the board as text; close closes the pane.'

export function register(on, opts) {
  options = opts ?? {}

  on('session.start', async ($, e, next) => {
    const saved = await $.store.get('groupBy')
    if (saved === 'tag' || saved === 'stage') st.groupBy = saved
    const every = Math.min(600, Math.max(10, Number(options.refresh_seconds) || 30)) * 1000
    $.clock.every(every, () => {
      if (paneOpen) void refresh($)
    })
    // Opened without being asked, so Claude Code places it only in a wide
    // terminal; it never takes the keyboard from the prompt.
    if (options.auto_open !== false && e.isInteractive && e.surface) {
      await $.ui.open({ id: PANE, title: TITLE })
      paneOpen = true
      void refresh($)
    }
    await $.command.register({
      name: 'control-room',
      description: 'Open the JarvisOS pane, or print the board as text with summary',
      argumentHint: '[summary|close]',
      immediate: true
    })
    return next(e)
  })

  on('command.run', { command: 'control-room' }, async ($, e) => {
    const arg = String(e.args ?? '').trim().toLowerCase()
    if (arg === 'close') {
      await $.ui.close({ id: PANE })
      paneOpen = false
      return {}
    }
    if (arg === 'summary') {
      await refresh($)
      return { text: await summary($) }
    }
    if (arg !== '') return { text: USAGE }
    // Text where no pane can be seen: nothing draws (claude -p, the Agent SDK),
    // or the command came over Remote Control. The Claude iPad app was checked
    // on 2026-10-08 and draws the command's row but no mod pane, and a pane
    // opened from there would only sit on the mini's screen, polling.
    if (e.origin?.kind === 'bridge' || (await $.session.surfaces()).length === 0) {
      await refresh($)
      return { text: await summary($) }
    }
    await $.ui.open({ id: PANE, title: TITLE, focus: true })
    paneOpen = true
    await refresh($)
    return {}
  })

  // An observer only: whatever happens here, the close goes ahead.
  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) paneOpen = false
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== PANE) return next(e)
    const el = $.ui.resolve(e)
    const now = await $.clock.now()
    const redraw = () => $.ui.invalidate('ui.render')
    const act = {
      tab: name => { st.tab = name; redraw() },
      refresh: () => refresh($),
      groupBy: g => {
        st.groupBy = g
        redraw()
        return $.store.set('groupBy', g)
      },
      select: id => {
        st.selected = st.selected === id ? null : id
        st.confirmDelete = null
        st.editing = null
        st.editingDue = null
        st.dueDraft = null
        redraw()
      },
      cyclePriority: id => saveTodos($, list => updateItem(list, id, cyclePriority)),
      advance: id => saveTodos($, list => updateItem(list, id, advanceStage)),
      workOn: id => {
        const todo = (st.todos ?? []).find(t => t.id === id)
        if (!todo) return
        // Not awaited: it resolves only when the turn starts, which waits for
        // Claude to be idle.
        void $.prompt.submit({ text: workPrompt(todo), asUser: true })
      },
      askDelete: id => { st.confirmDelete = id; redraw() },
      keep: () => { st.confirmDelete = null; redraw() },
      remove: id => {
        st.confirmDelete = null
        st.selected = null
        return saveTodos($, list => removeItem(list, id))
      },
      edit: id => { st.editing = id; redraw() },
      saveEdit: (id, value) => {
        st.editing = null
        const body = String(value ?? '').trim()
        if (!body) { redraw(); return undefined }
        return saveTodos($, list => updateItem(list, id, t => ({ ...t, text: body })))
      },
      editDue: id => { st.editingDue = id; st.dueDraft = null; redraw() },
      // Checked here, the way the server checks it, so a bad date never
      // reaches the server; the field stays open with what was typed.
      saveDue: (id, value) => {
        const read = readDue(value)
        if (read.error) {
          st.todosError = read.error
          st.dueDraft = String(value ?? '')
          redraw()
          return undefined
        }
        st.editingDue = null
        st.dueDraft = null
        const shown = (st.todos ?? []).find(t => t.id === id)
        if (shown && (shown.due ?? '') === read.due) { st.todosError = null; redraw(); return undefined }
        return saveTodos($, list => updateItem(list, id, t => withDue(t, read.due)))
      },
      clearDue: id => {
        st.editingDue = null
        st.dueDraft = null
        return saveTodos($, list => updateItem(list, id, t => withDue(t, '')))
      },
      setNewTag: value => { st.newTag = value; redraw() },
      toggleDone: () => { st.showDone = !st.showDone; redraw() },
      // The due field is optional and checked with Set due's readDue (the
      // server's isDueDate). A bad date sends nothing and keeps both fields.
      typeNew: value => { st.newText = String(value ?? '') },
      typeNewDue: value => { st.newDue = String(value ?? ''); redraw() },
      add: value => {
        const text = String(value ?? '')
        st.newText = text
        const read = readDue(st.newDue, ADD_DUE_WORDS)
        if (!text.trim()) return undefined
        if (read.error) { st.todosError = read.error; redraw(); return undefined }
        const todo = makeTodo({ text, tag: st.newTag === NO_TAG ? '' : st.newTag, due: read.due }, newId())
        const typed = { text, due: st.newDue }
        st.newText = ''
        st.newDue = ''
        return saveTodos($, list => [...list, todo]).then(ok => {
          // Not taken (a 409, a refusal, no answer): put the typing back to retry.
          if (ok) return
          st.newText = typed.text
          st.newDue = typed.due
          redraw()
        })
      },
      // Enter in the due field adds when an idea is typed; otherwise it only
      // checks the date, so a bad one is flagged before the idea is written.
      submitNewDue: value => {
        st.newDue = String(value ?? '')
        if (st.newText.trim()) return act.add(st.newText)
        const read = readDue(st.newDue, ADD_DUE_WORDS)
        // Clears only its own refusal, never another write's message.
        if (read.error) st.todosError = read.error
        else if (st.todosError?.startsWith(`${ADD_DUE_WORDS.refused}:`)) st.todosError = null
        redraw()
        return undefined
      }
    }
    return paneTree(el, st, act, { now, columns: e.props.bodyColumns, surface: e.surface, url: baseUrl() })
  })
}
