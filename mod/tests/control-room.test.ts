import { expect, mock, test } from 'claude-code/testing'
import { NOW, PANE, PAYLOAD, TODOS, TOKEN_REFUSAL, stubServer } from './fixtures.ts'

const SURFACES = ['terminal', 'desktop', 'mobile', 'vscode'] as const

// Every stub a session needs, registered before the test's first call on $.
function setup(on: any, opts: { surfaces?: string[], server?: Parameters<typeof stubServer>[1] } = {}) {
  const clock = mock.clock(on, { now: NOW })
  const seen = stubServer(on, opts.server)
  const opened: any[] = []
  const closed: any[] = []
  const submitted: any[] = []
  const saved = new Map<string, unknown>()
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  on('session.surfaces', () => ({ value: opts.surfaces ?? ['terminal'] }))
  on('ui.open', ($: any, e: any) => { opened.push(e); return { value: { isPlaced: true } } })
  on('ui.close', ($: any, e: any) => { closed.push(e); return { value: undefined } })
  on('store.get', ($: any, e: any) => ({ value: saved.get(e.key) }))
  on('store.set', ($: any, e: any) => { saved.set(e.key, e.value); return { value: undefined } })
  on('prompt.submit', ($: any, e: any) => { submitted.push(e); return { text: e.text } })
  return { clock, seen, opened, closed, submitted, saved }
}

const start = ($: any, isInteractive = true) =>
  $.session.start({ surface: isInteractive ? 'terminal' : null, isInteractive, cwd: '/work' })

const run = ($: any, args = '', origin = { kind: 'composer' }) =>
  $.command.run({ command: 'control-room', args, origin, presentation: { isFullscreen: true, columns: 160 } })

// --- The command ---

test('/control-room summary prints the whole board as text', async ($, on) => {
  setup(on)
  await start($)
  const out = await run($, 'summary')
  expect(out.text).toContain('| Current session | 25% | 3h 01m |')
  expect(out.text).toContain('- **Credits** Cloud session credits $210.00 of $250.00 left')
  expect(out.text).toContain('- **P0** Retire the old NAS')
})

test('/control-room typed at the terminal opens the pane with the keyboard and prints nothing', async ($, on) => {
  const r = setup(on)
  await start($, false)
  const out = await run($)
  expect(r.opened).toEqual([expect.objectContaining({ id: 'control-room', title: 'Control Room', focus: true })])
  expect(out.text).toBeUndefined()
})

// Seen on 2026-10-08: the Claude iPad app draws no mod pane, only the row. A
// pane opened from the phone would sit on the mini's screen, polling for no one.
test('/control-room sent from a phone prints the summary and opens nothing', async ($, on) => {
  const r = setup(on, { surfaces: ['terminal', 'mobile'] })
  await start($, false)
  const out = await run($, '', { kind: 'bridge' })
  expect(r.opened).toEqual([])
  expect(out.text).toContain('| Current session | 25% | 3h 01m |')
})

test('/control-room with no surface that draws prints the summary and opens nothing', async ($, on) => {
  const r = setup(on, { surfaces: [] })
  await start($, false)
  const out = await run($, '', { kind: 'sdk' })
  expect(r.opened).toEqual([])
  expect(out.text).toContain('- **Projects** 1 of 3 running: invoice')
})

test('/control-room close closes the pane', async ($, on) => {
  const r = setup(on)
  await start($, false)
  await run($)
  await run($, 'close')
  expect(r.closed).toEqual([expect.objectContaining({ id: 'control-room' })])
})

test('an unknown argument explains the command instead of guessing', async ($, on) => {
  setup(on)
  await start($, false)
  const out = await run($, 'bogus')
  expect(out.text).toMatch(/Usage: \/control-room \[summary\|close\]/)
})

test('a server that never answers times out after 5 seconds and is reported as unreachable', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('http.fetch', async () => { await clock.sleep(60_000); return { value: { status: 200, ok: true, headers: {}, text: '{}' } } })
  await start($, false)
  const pending = run($, 'summary')
  await clock.advance(5_000)
  const out = await pending
  expect(out.text).toBe('**Control Room unreachable** at http://127.0.0.1:8322: timed out after 5s')
})

test('a refused connection is reported with the configured URL', { options: { dashboard_url: 'http://127.0.0.1:9999' } }, async ($, on) => {
  setup(on, { server: { dashboardDeny: 'connection refused' } })
  await start($, false)
  const out = await run($, 'summary')
  expect(out.text).toMatch(/^\*\*Control Room unreachable\*\* at http:\/\/127\.0\.0\.1:9999: .*connection refused/)
})

// --- Opening and polling ---

test('an interactive session opens the pane by itself, without taking the keyboard', async ($, on) => {
  const r = setup(on)
  await start($, true)
  expect(r.opened).toEqual([expect.objectContaining({ id: 'control-room' })])
  expect(r.opened[0].focus).toBeUndefined()
})

test('auto-open can be turned off, and a non-interactive session never opens it', { options: { auto_open: false } }, async ($, on) => {
  const r = setup(on)
  await start($, true)
  expect(r.opened).toEqual([])
})

test('a non-interactive session never opens the pane by itself', async ($, on) => {
  const r = setup(on)
  await start($, false)
  expect(r.opened).toEqual([])
})

test('an open pane re-reads the dashboard on the interval, and a closed one stops', { options: { refresh_seconds: 30 } }, async ($, on) => {
  const r = setup(on)
  await start($, false)
  await run($)
  const afterOpen = r.seen.dashboard
  await r.clock.advance(30_000)
  expect(r.seen.dashboard).toBe(afterOpen + 1)
  await run($, 'close')
  await r.clock.advance(90_000)
  expect(r.seen.dashboard).toBe(afterOpen + 1)
})

// --- The pane ---

test('the pane draws on every surface, and mobile gets no text fields', async ($, on) => {
  setup(on)
  await start($, false)
  await run($)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    for (const tab of ['tab-usage', 'tab-projects', 'tab-todos']) {
      await ui.press({ key: tab })
      await ui.drawn()
      if (surface === 'mobile') {
        expect(await ui.findAll({ type: 'Input' })).toEqual([])
        expect(await ui.findAll({ type: 'Select' })).toEqual([])
      }
    }
    await ui.unmount()
  }
})

test('the usage tab shows plan, credits, limits with heat, pace and resets', async ($, on) => {
  setup(on)
  await start($, false)
  await run($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ key: 'plan' }))?.text).toMatch(/Max · renews Oct 21/)
  expect((await ui.find({ key: 'credit-0' }))?.text).toMatch(/Cloud session credits.*\$210\.00 of \$250\.00 left/)
  expect((await ui.find({ key: 'credit-0-expiry' }))?.text).toMatch(/expires Nov 5/)
  expect((await ui.find({ key: 'usage-credits' }))?.text).toMatch(/none reported/)
  expect((await ui.find({ key: 'limit-0' }))?.text).toMatch(/Current session.*25%.*resets in 3h 01m.*under pace · projected 63% by reset/s)
  expect((await ui.find({ type: 'Text', text: '90%' }))?.props.color).toBe('error')
  expect((await ui.find({ key: 'limit-2' }))?.text).toMatch(/no reset time reported/)
  expect((await ui.find({ key: 'alert-0' }))?.text).toMatch(/Weekly · all models at 90%/)
  expect((await ui.find({ key: 'week-surface' }))?.text).toMatch(/Code 6\.7M.*Chat not measurable/)
})

test('the projects tab shows running state and crons, failing first', async ($, on) => {
  setup(on)
  await start($, false)
  await run($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-projects' })
  expect((await ui.find({ key: 'projects-summary' }))?.text).toMatch(/1 running · 3 total/)
  expect((await ui.find({ key: 'project-0' }))?.text).toMatch(/invoice.*running/)
  expect((await ui.find({ key: 'crons-summary' }))?.text).toMatch(/1 failing · 4 scheduled · 1 unknown/)
  expect((await ui.find({ key: 'cron-0' }))?.text).toMatch(/nightly.*Failed · 1/)
  expect((await ui.find({ key: 'cron-1' }))?.text).toMatch(/cloud-digest.*Unknown/)
})

test('an unreachable server keeps the last reading on screen, marked as such', async ($, on) => {
  const r = setup(on)
  await start($, false)
  await run($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ key: 'status' }))?.text).toMatch(/updated/)
  r.seen.down = true
  // Ten polls fail over these five minutes; none may replace the last reading.
  await r.clock.advance(5 * 60_000)
  expect((await ui.find({ key: 'plan' }))?.text).toMatch(/Max/)
  expect((await ui.find({ key: 'status' }))?.text).toMatch(/unreachable.*connection refused.*reading from 5m ago/)
})

// --- To-dos ---

const openTodos = async ($: any, surface: (typeof SURFACES)[number] = 'terminal') => {
  await start($, false)
  await run($)
  const ui = await $.ui.mount({ ...PANE, surface })
  await ui.press({ key: 'tab-todos' })
  return ui
}

test('to-dos group by stage with priority first, and by tag once asked, remembering the choice', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  expect((await ui.find({ key: 'group-0' }))?.text).toMatch(/IDEA/)
  expect((await ui.find({ key: 'todo-t3' }))?.text).toMatch(/Retire the old NAS/)
  await ui.press({ key: 'group-tag' })
  expect(r.saved.get('groupBy')).toBe('tag')
  expect((await ui.find({ key: 'group-0' }))?.text).toMatch(/INFRA/)
})

test('cycling a priority writes the change through the server', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.puts.length).toBe(1)
  expect(r.seen.puts[0].find((t: any) => t.id === 't1').priority).toBe('P2')
  expect(r.seen.headers[0]).toMatchObject({ 'Content-Type': 'application/json' })
})

test('moving a stage writes the next lane', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t4' })
  await ui.press({ key: 'stage-t4' })
  expect(r.seen.puts[0].find((t: any) => t.id === 't4').lane).toBe('done')
})

test('delete asks once more before it writes', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t5' })
  await ui.press({ key: 'delete-t5' })
  expect(r.seen.puts.length).toBe(0)
  await ui.press({ key: 'confirm-delete-t5' })
  expect(r.seen.puts[0].some((t: any) => t.id === 't5')).toBe(false)
  expect(r.seen.puts[0].length).toBe(TODOS.length - 1)
})

test('editing a to-do saves its new text', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t3' })
  await ui.press({ key: 'edit-t3' })
  await ui.input({ key: 'edit-input-t3', text: 'Retire the HP NAS' })
  expect(r.seen.puts[0].find((t: any) => t.id === 't3').text).toBe('Retire the HP NAS')
})

test('adding a to-do files it as an idea under the chosen tag', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.select({ key: 'new-tag', value: 'Infra' })
  await ui.input({ key: 'new-todo', text: 'Buy the M3 hub' })
  const added = r.seen.puts[0].find((t: any) => t.text === 'Buy the M3 hub')
  expect(added).toMatchObject({ lane: 'idea', tag: 'Infra' })
  expect(typeof added.id).toBe('string')
  // An empty due field means no date: no key, as the page writes it.
  expect('due' in added).toBe(false)
})

test('a new idea takes its due date in the same step, checked as Set due checks it', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.input({ key: 'new-due', text: ' 2026-11-25 ', kind: 'change' })
  // Drawn as typed, so emptying it after the add is a change the field sees.
  expect((await ui.find({ key: 'new-due' }))?.props.value).toBe(' 2026-11-25 ')
  await ui.input({ key: 'new-todo', text: 'Buy the M3 hub' })
  expect(r.seen.puts.length).toBe(1)
  expect(r.seen.headers[0]).toMatchObject({ 'If-Match': '"rev-1"' })
  expect(r.seen.puts[0].find((t: any) => t.text === 'Buy the M3 hub')).toMatchObject({ lane: 'idea', due: '2026-11-25' })
  // Both fields empty again, so the next idea does not inherit the date.
  expect((await ui.find({ key: 'new-due' }))?.props.value).toBe('')
  expect((await ui.find({ key: 'new-todo' }))?.props.value).toBe('')
  await ui.input({ key: 'new-todo', text: 'Second idea' })
  expect('due' in r.seen.puts[1].find((t: any) => t.text === 'Second idea')).toBe(false)
})

test('a bad date on a new idea sends nothing and keeps both fields to fix', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  for (const bad of ['2026-02-30', '2026-13-01', '2026-11-5', '11/25/2026', '2026-11-25T09:00', 'tomorrow', '2026-02-29']) {
    await ui.input({ key: 'new-due', text: bad, kind: 'change' })
    await ui.input({ key: 'new-todo', text: 'Book the dentist' })
    expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/^Not added: a due date is written YYYY-MM-DD, such as 2026-11-25, or left empty for no date/)
    expect((await ui.find({ key: 'new-due' }))?.props.value).toBe(bad)
    expect((await ui.find({ key: 'new-todo' }))?.props.value).toBe('Book the dentist')
  }
  expect(r.seen.puts.length).toBe(0)
  expect(r.seen.headers.length).toBe(0)
  await ui.input({ key: 'new-due', text: '2028-02-29', kind: 'change' })
  await ui.input({ key: 'new-todo', text: 'Book the dentist' })
  expect(r.seen.puts[0].find((t: any) => t.text === 'Book the dentist').due).toBe('2028-02-29')
  expect(await ui.find({ key: 'todos-error' })).toBeUndefined()
})

test('Enter in the due field adds a typed idea, and with no idea only checks the date', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.input({ key: 'new-due', text: 'tomorrow' })
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/^Not added: a due date is written YYYY-MM-DD/)
  await ui.input({ key: 'new-due', text: '2026-12-01' })
  expect(await ui.find({ key: 'todos-error' })).toBeUndefined()
  expect(r.seen.headers.length).toBe(0)
  await ui.input({ key: 'new-todo', text: 'Call the vet', kind: 'change' })
  await ui.input({ key: 'new-due', text: '2026-12-01' })
  expect(r.seen.puts[0].find((t: any) => t.text === 'Call the vet')).toMatchObject({ lane: 'idea', due: '2026-12-01' })
})

test('a good date in the due field clears only its own refusal, not another write\'s message', async ($, on) => {
  setup(on, { server: { putStatus: 400 } })
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/^Not saved: HTTP 400/)
  await ui.input({ key: 'new-due', text: '2026-12-01' })
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/^Not saved: HTTP 400/)
})

test('an empty idea adds nothing, whatever the due field holds', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.input({ key: 'new-due', text: 'tomorrow', kind: 'change' })
  await ui.input({ key: 'new-todo', text: '   ' })
  expect(r.seen.headers.length).toBe(0)
  expect(await ui.find({ key: 'todos-error' })).toBeUndefined()
})

test('a new idea the server does not take keeps its text and date to try again', async ($, on) => {
  setup(on, { server: { putStatus: 400 } })
  const ui = await openTodos($)
  await ui.input({ key: 'new-due', text: '2026-11-25', kind: 'change' })
  await ui.input({ key: 'new-todo', text: 'Buy the M3 hub' })
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/^Not saved: HTTP 400/)
  expect((await ui.find({ key: 'new-due' }))?.props.value).toBe('2026-11-25')
  expect((await ui.find({ key: 'new-todo' }))?.props.value).toBe('Buy the M3 hub')
})

test('a new idea refused with a 409 keeps its typing, and the other write stands', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  const elsewhere = TODOS.filter(t => t.id !== 't5')
  r.seen.beforePut = () => r.seen.setList(elsewhere)
  await ui.input({ key: 'new-due', text: '2026-11-25', kind: 'change' })
  await ui.input({ key: 'new-todo', text: 'Buy the M3 hub' })
  expect(r.seen.puts.length).toBe(0)
  expect(r.seen.list()).toEqual(elsewhere)
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/Not saved: the board changed elsewhere/)
  expect((await ui.find({ key: 'new-todo' }))?.props.value).toBe('Buy the M3 hub')
  expect((await ui.find({ key: 'new-due' }))?.props.value).toBe('2026-11-25')
})

test('work on it hands the to-do to Claude as the user\'s own request', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t3' })
  await ui.press({ key: 'work-t3' })
  expect(r.submitted.length).toBe(1)
  expect(r.submitted[0].text).toMatch(/Retire the old NAS/)
  // asUser shows on the prompt's origin: read bare, as the person's own words.
  expect(r.submitted[0].origin).toMatchObject({ kind: 'plugin', asUser: true })
})

test('a refused save says so and shows the server\'s list, not the unsaved one', async ($, on) => {
  const r = setup(on, { server: { putStatus: 400 } })
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/Not saved.*400/)
  expect((await ui.find({ key: 'item-t1' }))?.text).toMatch(/P1/)
})

test('on mobile the to-dos still move, prioritise and hand off, with no typing needed', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($, 'mobile')
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.puts.length).toBe(1)
  expect(await ui.find({ key: 'edit-t1' })).toBeUndefined()
  expect((await ui.find({ key: 'add-hint' }))?.text).toMatch(/Add to-dos from/)
  // No text fields on mobile: no add box, so no due field either.
  expect(await ui.find({ key: 'new-todo' })).toBeUndefined()
  expect(await ui.find({ key: 'new-due' })).toBeUndefined()
})

test('a save starts from the server\'s current list, so an edit made on the web page survives', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  // After the pane loaded, someone renames t3 on the web page.
  r.seen.setList(TODOS.map(t => (t.id === 't3' ? { ...t, text: 'Retire the NAS (edited on the web)' } : t)))
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  const written = r.seen.puts[0]
  expect(written.find((t: any) => t.id === 't3').text).toBe('Retire the NAS (edited on the web)')
  expect(written.find((t: any) => t.id === 't1').priority).toBe('P2')
})

test('a change to an item deleted elsewhere writes nothing and says so', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  r.seen.setList(TODOS.filter(t => t.id !== 't1'))
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.puts.length).toBe(0)
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/changed elsewhere/)
  expect(await ui.find({ key: 'item-t1' })).toBeUndefined()
})

test('requests that never come back are capped, so polling cannot pile onto a dead server', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let calls = 0
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('http.fetch', async () => { calls++; await clock.sleep(10 * 60_000); return { value: { status: 200, ok: true, headers: {}, text: '{}' } } })
  await start($, false)
  for (let i = 0; i < 2; i++) {
    const pending = run($, 'summary')
    await clock.advance(5_000)
    await pending
  }
  expect(calls).toBe(4)
  const out = await run($, 'summary')
  expect(calls).toBe(4)
  expect(out.text).toMatch(/4 requests are still unanswered/)
})

test('done items are hidden by default, counted, and shown on request', async ($, on) => {
  setup(on)
  const ui = await openTodos($)
  expect(await ui.find({ key: 'item-t2' })).toBeUndefined()
  expect((await ui.find({ key: 'toggle-done' }))?.text).toMatch(/Show done \(1\)/)
  await ui.press({ key: 'toggle-done' })
  expect((await ui.find({ key: 'item-t2' }))?.text).toMatch(/Mirror the disks/)
  expect((await ui.find({ key: 'toggle-done' }))?.text).toMatch(/Hide done/)
})

test('a long to-do is clipped so its chip and tag still fit the pane', async ($, on) => {
  const long = { id: 'long', text: 'L'.repeat(150), lane: 'idea', tag: 'Fantasy football', priority: 'P1' }
  setup(on, { server: { todos: [long] } })
  await start($, false)
  await run($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 40 } })
  await ui.press({ key: 'tab-todos' })
  const label = String((await ui.find({ key: 'todo-long' }))?.props.label ?? '')
  // chip (2) + gap (1) + label + gap (1) + tag must fit in 40 columns
  expect(2 + 1 + label.length + 1 + 'FANTASY FOOTBALL'.length).toBeLessThan(41)
  expect(label.endsWith('…')).toBe(true)
})

// --- The board's revision (If-Match) ---

test('a save hands back the revision its read carried, as If-Match', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.headers[0]).toMatchObject({ 'Content-Type': 'application/json', 'If-Match': '"rev-1"' })
  // The next save reads again and carries the revision that write made.
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.headers[1]).toMatchObject({ 'If-Match': '"rev-2"' })
  expect(r.seen.puts.length).toBe(2)
})

test('a write that lands between the read and the write is never overwritten: 409, the current board, and a reload message', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  const elsewhere = TODOS.map(t => (t.id === 't3' ? { ...t, text: 'Retire the NAS (edited on the web)' } : t))
  r.seen.beforePut = () => r.seen.setList(elsewhere)
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.refused.length).toBe(1)
  expect(r.seen.puts.length).toBe(0)
  // The server's board is the other writer's, untouched, and the pane shows it.
  expect(r.seen.list()).toEqual(elsewhere)
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/Not saved: the board changed elsewhere\. Reloaded the current board; make the change again\./)
  expect((await ui.find({ key: 'todo-t3' }))?.props.label).toMatch(/edited on the web/)
  expect((await ui.find({ key: 'item-t1' }))?.text).toMatch(/P1/)
  // No second try behind the person's back.
  expect(r.seen.headers.length).toBe(1)
})

test('after a 409 a reload that fails keeps the read list and says to reload', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  r.seen.beforePut = () => { r.seen.setList(TODOS.filter(t => t.id !== 't5')); r.seen.getsFail = true }
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.puts.length).toBe(0)
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/Not saved: the board changed elsewhere\. Press r to reload, then make the change again\./)
  expect((await ui.find({ key: 'item-t1' }))?.text).toMatch(/P1/)
})

test('a server that sends no ETag still takes the write (If-Match: *)', async ($, on) => {
  const r = setup(on, { server: { noEtag: true } })
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.headers[0]).toMatchObject({ 'If-Match': '*' })
  expect(r.seen.puts.length).toBe(1)
})

// --- Due dates ---

// Fixture dates are counted from the test clock's own local day, so the
// chips read the same in any timezone the kit runs in.
const today = (() => {
  const d = new Date(NOW)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
})()
const dayOf = (offset: number) => new Date(today + offset * 86_400_000).toISOString().slice(0, 10)
const DATED = [
  { id: 'd1', text: 'Renew the domain', lane: 'idea', priority: 'P2', due: dayOf(-1) },
  { id: 'd2', text: 'Call the plumber', lane: 'doing', priority: 'P1', due: dayOf(0) },
  { id: 'd3', text: 'Book the trip', lane: 'idea', priority: 'P2', due: dayOf(9) },
  { id: 'd4', text: 'No date here', lane: 'idea', priority: 'P2' }
]

test('due dates show on the row: overdue in red, soon in amber, later dim', async ($, on) => {
  setup(on, { server: { todos: DATED } })
  const ui = await openTodos($)
  const overdue = await ui.find({ key: 'due-chip-d1' })
  expect(overdue?.text).toMatch(/^Overdue \w{3} /)
  expect((await ui.find({ type: 'Text', text: overdue?.text }))?.props.color).toBe('error')
  expect((await ui.find({ key: 'due-chip-d2' }))?.text).toBe('Due today')
  expect((await ui.find({ type: 'Text', text: 'Due today' }))?.props.color).toBe('warning')
  const later = await ui.find({ key: 'due-chip-d3' })
  expect(later?.text).toMatch(/^Due \w{3} /)
  expect((await ui.find({ type: 'Text', text: later?.text }))?.props.dimColor).toBe(true)
  expect(await ui.find({ key: 'due-chip-d4' })).toBeUndefined()
})

test('setting a due date writes it as typed', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  expect((await ui.find({ key: 'due-t1' }))?.props.label).toBe('Set due')
  await ui.press({ key: 'due-t1' })
  await ui.input({ key: 'due-input-t1', text: ' 2026-11-25 ' })
  expect(r.seen.puts[0].find((t: any) => t.id === 't1').due).toBe('2026-11-25')
  expect(r.seen.headers[0]).toMatchObject({ 'If-Match': '"rev-1"' })
  expect(await ui.find({ key: 'due-input-t1' })).toBeUndefined()
})

test('a date the server would refuse is refused in the pane, before any request, and stays to be fixed', async ($, on) => {
  const r = setup(on)
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'due-t1' })
  for (const bad of ['2026-02-30', '2026-13-01', '2026-11-5', '11/25/2026', '2026-11-25T09:00', 'tomorrow', '2026-02-29']) {
    await ui.input({ key: 'due-input-t1', text: bad })
    expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/Not saved: a due date is written YYYY-MM-DD/)
    expect((await ui.find({ key: 'due-input-t1' }))?.props.value).toBe(bad)
  }
  expect(r.seen.puts.length).toBe(0)
  expect(r.seen.headers.length).toBe(0)
  // A leap day that exists is taken.
  await ui.input({ key: 'due-input-t1', text: '2028-02-29' })
  expect(r.seen.puts[0].find((t: any) => t.id === 't1').due).toBe('2028-02-29')
})

test('an empty date clears it, and the key goes rather than staying empty', async ($, on) => {
  const r = setup(on, { server: { todos: DATED } })
  const ui = await openTodos($)
  await ui.press({ key: 'todo-d3' })
  expect((await ui.find({ key: 'due-d3' }))?.props.label).toBe('Change due')
  await ui.press({ key: 'due-d3' })
  expect((await ui.find({ key: 'due-input-d3' }))?.props.value).toBe(dayOf(9))
  await ui.input({ key: 'due-input-d3', text: '' })
  const d3 = r.seen.puts[0].find((t: any) => t.id === 'd3')
  expect('due' in d3).toBe(false)
})

test('submitting the date an item already has writes nothing', async ($, on) => {
  const r = setup(on, { server: { todos: DATED } })
  const ui = await openTodos($)
  await ui.press({ key: 'todo-d3' })
  await ui.press({ key: 'due-d3' })
  await ui.input({ key: 'due-input-d3', text: dayOf(9) })
  expect(r.seen.headers.length).toBe(0)
  expect(await ui.find({ key: 'due-input-d3' })).toBeUndefined()
})

test('on mobile a due date shows and can be cleared, with no typing', async ($, on) => {
  const r = setup(on, { server: { todos: DATED } })
  const ui = await openTodos($, 'mobile')
  expect((await ui.find({ key: 'due-chip-d2' }))?.text).toBe('Due today')
  await ui.press({ key: 'todo-d2' })
  expect(await ui.find({ key: 'due-d2' })).toBeUndefined()
  await ui.press({ key: 'clear-due-d2' })
  expect('due' in r.seen.puts[0].find((t: any) => t.id === 'd2')).toBe(false)
  expect(r.seen.puts[0].find((t: any) => t.id === 'd1').due).toBe(dayOf(-1))
})

test('a due chip takes its room from the label, so the row still fits', async ($, on) => {
  const long = { id: 'long', text: 'L'.repeat(150), lane: 'idea', tag: 'Fantasy football', priority: 'P1', due: dayOf(-3) }
  setup(on, { server: { todos: [long] } })
  await start($, false)
  await run($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 56 } })
  await ui.press({ key: 'tab-todos' })
  const label = String((await ui.find({ key: 'todo-long' }))?.props.label ?? '')
  const chip = String((await ui.find({ key: 'due-chip-long' }))?.text ?? '')
  expect(chip).toMatch(/^Overdue /)
  expect(2 + 1 + label.length + 1 + chip.length + 1 + 'FANTASY FOOTBALL'.length).toBeLessThan(57)
})

// ---- an acknowledged failure, and the board's write token (boards 3d59b66b, 2228df3c) ----
// The same rules are checked outside the harness in server/test/mod-lows.test.mjs.

const envelope = (data: unknown) => ({ data, fetchedAt: NOW - 60000, status: 'ok', error: null })
const withHealth = (state: string) => ({ ...PAYLOAD, health: envelope({ jobs: null, services: [], boardToken: { state } }) })

test('a failing job the owner acknowledged says acked in its row and in the summary', async ($, on) => {
  const acked = (PAYLOAD.crons.data as any[]).map((c: any) => (c.name === 'nightly'
    ? { ...c, ack: { key: 'cron:launchd:net.example.nightly', kind: 'cron', by: 'owner', at: NOW - 3600000, until: NOW + 86400000, note: 'seen', since: NOW - 7200000, renewals: 0 } }
    : c))
  setup(on, { server: { dashboard: { ...PAYLOAD, crons: { ...PAYLOAD.crons, data: acked } } } })
  await start($, false)
  await run($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-projects' })
  expect((await ui.find({ key: 'crons-summary' }))?.text).toMatch(/1 failing \(1 acked\) · 4 scheduled · 1 unknown/)
  expect((await ui.find({ key: 'cron-0' }))?.text).toMatch(/nightly.*Failed · 1 · acked/)
})

test('with the board\'s write token on, the to-dos are shown read-only: no actions, no add form', async ($, on) => {
  const r = setup(on, { server: { dashboard: withHealth('on') } })
  const ui = await openTodos($)
  expect((await ui.find({ key: 'todos-locked' }))?.text).toMatch(/^Read-only here: the board's write token is on\./)
  await ui.press({ key: 'todo-t1' })
  expect(await ui.find({ key: 'actions-t1' })).toBeUndefined()
  expect(await ui.find({ key: 'prio-t1' })).toBeUndefined()
  expect(await ui.find({ key: 'new-todo' })).toBeUndefined()
  expect((await ui.find({ key: 'add-hint' }))?.text).toMatch(/Add to-dos on the web dashboard/)
  expect((await ui.find({ key: 'item-t1' }))?.text).toBeDefined()
  expect(r.seen.puts.length).toBe(0)
})

test('with the token off the to-dos write as before', async ($, on) => {
  const r = setup(on, { server: { dashboard: withHealth('off') } })
  const ui = await openTodos($)
  expect(await ui.find({ key: 'todos-locked' })).toBeUndefined()
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect(r.seen.puts.length).toBe(1)
})

test('a write the token refuses says so in plain words and makes the tab read-only', async ($, on) => {
  setup(on, { server: { putStatus: 403, putError: TOKEN_REFUSAL } })
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/^Not saved: the board's write token is on, and this pane has none\./)
  expect((await ui.find({ key: 'todos-locked' }))?.text).toMatch(/^Read-only here/)
  expect(await ui.find({ key: 'actions-t1' })).toBeUndefined()
})

test('a 403 that is not the token\'s keeps the tab writable and shows the server\'s words', async ($, on) => {
  setup(on, { server: { putStatus: 403, putError: 'cross-origin requests are not allowed' } })
  const ui = await openTodos($)
  await ui.press({ key: 'todo-t1' })
  await ui.press({ key: 'prio-t1' })
  expect((await ui.find({ key: 'todos-error' }))?.text).toMatch(/^Not saved: HTTP 403 · cross-origin/)
  expect(await ui.find({ key: 'todos-locked' })).toBeUndefined()
  expect(await ui.find({ key: 'actions-t1' })).toBeDefined()
})
