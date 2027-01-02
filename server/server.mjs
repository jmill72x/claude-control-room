// First, before any other import: while a fire drill's marker holds, this process waits here,
// dark, and nothing below has run (lib/drill-first.mjs; NEXT §191). Guarded by a source test
// (test/drill-gate.test.mjs): a merge must keep this the first import.
import { drillGate } from './lib/drill-first.mjs';
import { createServer } from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createStaticHandler, setBaseHeaders } from './lib/static.mjs';
import { createAvatarHandler } from './lib/avatars.mjs';
import { readRoster } from './lib/roster.mjs';
import { createHistory, RETENTION_MS } from './history.mjs';
import { buildUsagePanel } from './lib/usage-panel.mjs';
import { createCache } from './cache.mjs';
import { createRegistry } from './collectors/registry.mjs';
import { collectUsage } from './collectors/usage.mjs';
import { collectPlan, PLAN_INTERVAL_MS } from './collectors/plan.mjs';
import { collectSessions } from './collectors/sessions.mjs';
import { collectCrons } from './collectors/crons.mjs';
import { createHealth, JOB_STATUS_TIMEOUT_MS, runLaunchctlPrint, untilCached } from './collectors/health.mjs';
import { readHealConfig, withLoopParts } from './lib/heal.mjs';
import { killSwitch, unreadableSwitchPage, withShared, AUTONOMY_KILL_FILE } from './lib/kill-file.mjs';
import { createBundleLedger } from './lib/bundle-ledger.mjs';
import { createBundleDue, bundleStartLine, TRIPPED_FILE } from './lib/bundle-due.mjs';
import { createHealLedger } from './lib/heal-ledger.mjs';
import { createHealRunner } from './lib/heal-runner.mjs';
import { createMissedRunLoops } from './lib/heal-missed.mjs';
import { runCatalogProgram, runMissedRuns, runSelfRestart, createCheckoutReader } from './lib/heal-programs.mjs';
import { createRestartTell, ownLineTaken } from './lib/restart-line.mjs';
import { createRestartLoop, timedHoldOf, dayHoldOf, TELL_GRACE_MS, CHECK_EVERY_MS as RESTART_CHECK_MS } from './lib/heal-restart.mjs';
import { createHealTaps } from './lib/heal-routes.mjs';
import { createUpdatesYes, YES_FILE } from './lib/updates-yes.mjs';
import { createUpdatesDay, startKind, DAY_FILE } from './lib/updates-day.mjs';
import { createUpdatesRoutes } from './lib/updates-routes.mjs';
import { createKeepBuilding, KEEP_FILE, KEEP_ROW, KEEP_PASS_MS, KEEP_FRESH_MS, KEEP_LEDGER_MAX_BYTES } from './lib/keep-building.mjs';
import { createKeepRoutes } from './lib/keep-building-routes.mjs';
import { createOpenWrites } from './lib/open-writes.mjs';
import { createWhatsLive, readBuildStamp, LOOK_EVERY_MS, FIRST_LOOK_MS } from './lib/whats-live.mjs';
import { matchingAck, applyAcks, ackLogLine, ackNotice } from './lib/acks.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { readHealthConfig } from './lib/health.mjs';
import { createToPush } from './collectors/to-push.mjs';
import { readToPushConfig } from './lib/to-push.mjs';
import { vetPrograms } from './lib/program-check.mjs';
import { collectAccountCredits } from './collectors/account-credits.mjs';
import { runNotifier, entrySender } from './collectors/notifier.mjs';
import { createSentStore } from './lib/sent-store.mjs';
import { getTopic, lookupTopic, publish, sendAlert, sendAlertOrThrow, sendFeedAlert, sendFeedAlertOnce, entryAlert, sendAckPepper, sendAckNtfy, setAlertDeviceLeg, setAlertCounter } from './notify.mjs';
import { discordSwitch, readDiscordSwitch, DISCORD_SWITCH_PATH, DISCORD_SWITCH_NAME } from './lib/discord-switch.mjs';
import { createAlertDeviceLeg } from './lib/alert-devices.mjs';
import { createSwitchWatch, SWITCH_STATE_FILE, SWITCH_WORDS, SWITCH_WATCH_MS } from './lib/discord-switch-watch.mjs';
import { createChatEventHandler, CHAT_NTFY_TITLE, oneLine } from './lib/chat-events.mjs';
import { NTFY } from './lib/ntfy-note.mjs';
import { createAnsweredElsewhere } from './lib/answered-elsewhere.mjs';
import { createAnsweredHere } from './lib/answered-here.mjs';
import { createCardWatch, createHoldAlert, seedOf, leadFiles, askWindow } from './lib/card-watch.mjs';
import { createCardLines, goingNow, whoNow, namesOn } from './lib/card-line.mjs';
import { createCardAsker } from './lib/card-asker.mjs';
import { createCardCount, CARD_COUNT_FILE_MAX_BYTES } from './lib/card-count.mjs';
import { createCardWeek, CARD_WEEK_PASS_MS } from './lib/card-week.mjs';
import { createAckNotices } from './lib/ack-notice-limit.mjs';
import { createTodoStore } from './todos.mjs';
import { createAckStore } from './acks.mjs';
import { loadConfig } from './lib/config.mjs';
import { createHandler, createIngestHandler, createTokenOnTcpGuard, BOARD_MAX_BODY, INGEST_ROUTES } from './routes.mjs';
import { createIngestRefusalAlert } from './lib/ingest-refusal-alert.mjs';
import { createTunnelAlert } from './lib/tunnel-alert.mjs';
import { startIngestSocket, ingestConfigLeftover } from './lib/ingest-socket.mjs';
import { createWatchdog } from './lib/watchdog.mjs';
import { readAllowedHosts, allowedHostSet, loopbackHostSet, withHostGuard } from './lib/host-guard.mjs';
import { createNeedsYouStore } from './lib/needs-you.mjs';
import { createLeadTurn } from './lib/lead-turn.mjs';
import { createBusyHold, createTurnReader, BUSY_HOLD_KILL_FILE, HOLD_MAX_MS, OLD_PAGE_MAX_MS } from './lib/busy-hold.mjs';
import { createHandedCount, HANDED_FILE_MAX_BYTES } from './lib/handed-count.mjs';
import { createOneScreen, createKept, ONE_SCREEN_KILL_FILE, SPOOL_FILE, ONE_SCREEN_FILE_MAX_BYTES } from './lib/one-screen.mjs';
import { createChatStore, isOwnerChat, ATTACHMENT_MAX_BYTES } from './lib/chat-store.mjs';
import { createRoutineChat, isRoutineMessage } from './lib/routine-chat.mjs';
import { createDeviceStore, isPairedApprover } from './lib/chat-devices.mjs';
import { createSocketRouter } from './lib/chat-socket.mjs';
import { createNightCard } from './lib/night-card.mjs';
import { createHere, hereOn } from './lib/here.mjs';
import { createChatRoutes, createAdminRouter, readChatConfig } from './lib/chat-routes.mjs';
import { prepareSocketPath } from './lib/chat-listen.mjs';
import { createEvents, readEventsConfig, isQuiet } from './lib/events.mjs';
import { threadTimes, threadPast, describeWait, approvalWaits, cardWaits, mergeCardWaits, pageWaits, pageAnswered, createApprovalReminders, pushedFor, stuckCards, fileView, toolLabel, hasCardFor, readReminderConfig, ownerSeen, NIGHT_WORDS } from './lib/approval-wait.mjs';
import { waitsCovered } from './lib/alert-covered.mjs';
import { tellApprovalsMode } from './lib/approvals-mode-note.mjs';
import { createEventSocketRouter } from './lib/event-socket.mjs';
import { createChannelVerifier, readChannelServer } from './lib/chat-verify.mjs';
import { createPushService, loadVapid, readCountedDevices } from './lib/chat-push.mjs';
import { readPiPackConfig, startPiPack, PI_PACK_SOCKET } from './lib/pi-pack.mjs';
import { createRepush, readRepushConfig, acknowledgedBy, REPUSH_EVERY_MS, REPUSH_MAX, REPUSH_KILL_FILE, REPUSH_KINDS, FILE_MAX_BYTES as REPUSH_FILE_MAX_BYTES } from './lib/repush.mjs';
import { parityStartLine, createApprovals, readApprovalsConfig } from './lib/approvals.mjs';
import { createFeedReader, readFeedConfig } from './lib/feed.mjs';
import { createFeedRoutes, deviceReadGuard } from './lib/feed-routes.mjs';
import { createReviewQueue, readReviewQueueConfig } from './lib/review-queue.mjs';
import { createReviewQueueRoutes } from './lib/review-queue-routes.mjs';
import { createOutside, prepareOutside, OUTSIDE_DIR } from './lib/outside.mjs';
import { createOutsideRoutes } from './lib/outside-routes.mjs';
import { createWaited, WAITED_FILE_MAX_BYTES, PASS_MS as WAITED_PASS_MS } from './lib/waited.mjs';
import { createWaitedRoutes } from './lib/waited-routes.mjs';
import { createUsed, USED_FILE_MAX_BYTES } from './lib/used.mjs';
import { createUsedRoutes } from './lib/used-routes.mjs';
import { createFilled, readFilledConfig, FILLED_FILE_MAX_BYTES } from './lib/filled.mjs';
import { createFilledRoutes } from './lib/filled-routes.mjs';
import { createRetire, readRetireConfig, fileGone, ledgerPlain, readPluginSwitch, readLaunch, PLUGIN_SWITCH_NAME, LAUNCH_NAME, RETIRE_FILE_MAX_BYTES, SAID_FOR_MS, DAY_MS as RETIRE_DAY_MS } from './lib/retire.mjs';
import { createRetireRoutes } from './lib/retire-routes.mjs';
import { createReached, reachedOn, REACHED_FILE_MAX_BYTES } from './lib/reached.mjs';
import { createPapers, readPapersConfig } from './lib/papers.mjs';
import { createPapersRoutes } from './lib/papers-routes.mjs';
import { createRefs } from './lib/refs.mjs';
import { createRefsRoutes } from './lib/refs-routes.mjs';
import { createPlainWords } from './lib/plain-words.mjs';
import { createChoices } from './lib/chat-choices.mjs';
import { askLine } from './lib/ask-push.mjs';
import { createFind } from './lib/find.mjs';
import { createFindRoutes } from './lib/find-routes.mjs';
import { createAnswers } from './lib/answers.mjs';
import { createAnswersRoutes } from './lib/answers-routes.mjs';
import { createPutOff } from './lib/put-off.mjs';
import { createPutOffRoutes } from './lib/put-off-routes.mjs';
import { createReminders, createReminderFile, PASS_MS as REMINDERS_PASS_MS, REMINDERS_KILL_FILE } from './lib/reminders.mjs';
import { createRemindersRoutes } from './lib/reminders-routes.mjs';
import { createStoryQuestion, readStoryConfig, readQueue, whileOn, STORY_FILE_MAX_BYTES, STORY_PASS_MS } from './lib/story-question.mjs';
import { createStoryRoutes } from './lib/story-routes.mjs';
import { createFindings, subjectReads } from './lib/findings.mjs';
import { createFindingsRoutes } from './lib/findings-routes.mjs';
import { createMorning } from './lib/morning-words.mjs';
import { createMorningRoutes } from './lib/morning-routes.mjs';
import { createSince } from './lib/since.mjs';
import { createSinceRoutes } from './lib/since-routes.mjs';
import { createWithout, createLanded } from './lib/without.mjs';
import { createWithoutRoutes } from './lib/without-routes.mjs';
import { createWeek } from './lib/week.mjs';
import { createWeekRoutes } from './lib/week-routes.mjs';
import { createDatesRoutes } from './lib/dates-routes.mjs';
import { createCardNotices, createCardNoticeRoutes } from './lib/card-notices.mjs';
import { createPageBroke, PAGE_BROKE_FILE_MAX_BYTES, PAGE_BROKE_PASS_MS } from './lib/page-broke.mjs';
import { createPageBrokeRoutes } from './lib/page-broke-routes.mjs';
import { createTapsRefused } from './lib/taps-refused.mjs';
import { createTellWhen, cardHolds, BELLS_FILE_MAX_BYTES, PASS_MS as BELLS_PASS_MS } from './lib/tell-when.mjs';
import { createTellWhenRoutes } from './lib/tell-when-routes.mjs';
import { createStarts } from './lib/starts.mjs';
import { createAskLog } from './lib/ask-log.mjs';
import { buildAlerts } from './lib/alerts.mjs';
import { createBoardAuth, boardTokenPathFor, BOARD_TOKEN_ENV_IGNORED_LINE, BOARD_TOKEN_ENV_STOP_LINE, BOARD_TOKEN_ENV_STOP_EXIT, defaultBoardMarkerPath } from './lib/board-token.mjs';
import { holdBoardTold, flushBoardTold } from './lib/board-told.mjs';
import { createBoardOffPush, BOARD_PUSH, BOARD_OFF_PRIORITY } from './lib/board-token-push.mjs';
import { createProactive, createSoonPass, readProactiveConfig, proactiveStart, targetNamer, nextQuietEnd, CHECK_EVERY_MS as PROACTIVE_EVERY_MS } from './lib/proactive.mjs';
import { IDLE } from './lib/proactive-text.mjs';
import { createProactiveRoutes } from './lib/proactive-routes.mjs';
import { buildRoom } from './lib/build-room.mjs';
import { createNextOrder } from './lib/next-order.mjs';
import { createShortcutKeys, sweepAtStart } from './lib/shortcut-keys.mjs';
import { createShortcutRoutes, createShortcutAdminRouter, readShortcutsConfig, SERVER_REQUEST_TIMEOUT_MS } from './lib/shortcut-routes.mjs';
import { createHeicConverter, SIPS } from './lib/heic-convert.mjs';
import { readSpeechConfig, clearSpeechCache, SAY } from './lib/chat-speech-config.mjs';
import { readVoiceConfig, createVoice, checkLine, HELPER } from './lib/chat-voice.mjs';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { chmod } from 'node:fs/promises';
import { get } from 'node:http';
import { aggregate } from './lib/aggregate.mjs';
import { buildHourly } from './lib/hourly.mjs';
import { buildAgentWork, agentHours } from './lib/agent-work.mjs';
import { readOtelConfig, createOtelStore, createOtelReceiver, buildOtelPanel, createCheckLog } from './lib/otel.mjs';
import { buildLiveAgents, endedThreads, finishedRuns, runIds, runState, sessionsMissedSome, sessionsMayHideRun } from './lib/live-agents.mjs';
import { pathId, pathIds, newSalt, unreadLine } from './lib/path-id.mjs';
import { createStepUp, deviceEvent, passkeyStartLine } from './lib/stepup.mjs';
import { createMachineAsks, readNamedEnd, writeNamedEnd } from './lib/machine-asks.mjs';
import { createPairGuard, pairStartLine, DEVICES_FILE, PASSKEYS_FILE, SEEN_FILE } from './lib/pair-files.mjs';
import { createPairCopies, COPIES_DIR } from './lib/pair-copies.mjs';
import { createAgentStop } from './lib/agent-stop.mjs';
import { createBackupTopic } from './lib/backup-topic.mjs';
import { createBackupRoutes } from './lib/backup-routes.mjs';
import { createDeviceChecks } from './lib/device-checks.mjs';
import { createTried, FILE_MAX_BYTES as TRIED_FILE_MAX_BYTES, PASS_MS as TRIED_PASS_MS } from './lib/tried.mjs';
import { createTriedRoutes } from './lib/tried-routes.mjs';
import { createProven, PROVEN_FILE_MAX_BYTES } from './lib/proven.mjs';
import { createProvenRoutes } from './lib/proven-routes.mjs';
import { createSwitches, SWITCHES_FILE } from './lib/switches.mjs';
import { createSwitchRoutes } from './lib/switches-routes.mjs';
import { createStartSwitch, CHANNEL_FLAG_NAME, APPROVALS_FLAG_NAME } from './lib/start-switch.mjs';
import { markerPath as drillMarkerPath } from './lib/drill-gate.mjs';
import { createDrill, FILE_MAX_BYTES as DRILL_FILE_MAX_BYTES, PASS_MS as DRILL_PASS_MS } from './lib/drill.mjs';
import { createDrillRoutes } from './lib/drill-routes.mjs';
import { createFront, createOwedFile, OWED_FILE } from './lib/front.mjs';
import { createFrontRoutes } from './lib/front-routes.mjs';
import { createComing, COMING_FILE_MAX_BYTES, FIRST_LOOK_MS as COMING_FIRST_LOOK_MS, PASS_MS as COMING_PASS_MS } from './lib/coming.mjs';
import { createComingRoutes } from './lib/coming-routes.mjs';
import { createOwes, OWES_FILE_MAX_BYTES, PASS_MS as OWES_PASS_MS } from './lib/owes.mjs';
import { createOwesRoutes } from './lib/owes-routes.mjs';
import { createReady, readReadyConfig, READY_FILE_MAX_BYTES, ROW as READY_LIST_ROW, FIRST_LOOK_MS as READY_FIRST_LOOK_MS, PASS_MS as READY_PASS_MS } from './lib/ready.mjs';
import { createReadyRoutes } from './lib/ready-routes.mjs';
import { createRelease, readReleaseConfig, releasePlaces, runsGoing, KILL_FILE as RELEASE_KILL_FILE, LEDGER_MAX_BYTES as RELEASE_LEDGER_MAX_BYTES, PASS_MS as RELEASE_PASS_MS } from './lib/release-run.mjs';
import { createReleaseRoutes } from './lib/release-routes.mjs';
import { createRecover, readRecoverConfig, leadHealth, KILL_FILE as RECOVER_KILL_FILE } from './lib/jarvis-recover.mjs';
import { buildProjects } from './lib/projects.mjs';
import { installLogStamps } from './lib/log-stamp.mjs';
import { createProjectAlerts } from './lib/project-alerts.mjs';
import { createPostFinder } from './lib/feed-post.mjs';
import { createLocalAlerts, KILL_FILE as LOCAL_ALERTS_KILL_FILE } from './lib/local-alerts.mjs';
import { readBoardArchiveConfig, createArchiveSweeper } from './lib/board-archive.mjs';

// Before anything logs, so every line in the service log carries its time.
installLogStamps();
// When this run of the server began, for the Control Room chip on the health strip.
const STARTED_AT = Date.now();

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8322);
const WEB_DIR = join(HERE, '..', 'web', 'dist');

const config = await loadConfig(join(HERE, 'config.json'));
// The agents' names, the avatar folder and the job names (lib/roster.mjs). A bad
// entry is left out; say which, once, so a typo in config.json doesn't just vanish.
const roster = readRoster(config);
for (const problem of roster.problems) console.error(`config: ${problem}`);
// The health strip's job-status path, services and the Pi watch's files
// (lib/health.mjs), checked the same way.
const healthSettings = readHealthConfig(config);
for (const problem of healthSettings.problems) console.error(`config: ${problem}`);
// The To push tile's git-read path and repos (lib/to-push.mjs), checked the same way.
const toPushSettings = readToPushConfig(config, roster.agents.map(a => a.key));
for (const problem of toPushSettings.problems) console.error(`config: ${problem}`);
// The Host allowlist (lib/host-guard.mjs): loopback on this port, plus the names in
// config's `allowedHosts` (the Tailscale Serve name). `hostCheck` is "log" until a
// day of logs shows the list is right, then "enforce".
const hosts = readAllowedHosts(config);
for (const problem of hosts.problems) console.error(`config: ${problem}`);
if (hosts.names.length === 0) console.error('config: allowedHosts names no host, so only 127.0.0.1 and localhost on this port pass the Host check');
// job-status and git-read run on a timer, so each must be a program only this user
// can change (lib/program-check.mjs). One that isn't is left out like a bad entry,
// and that feature reads "not set up" until it is fixed and the service restarts.
const programProblems = await vetPrograms([
  ['health.jobStatus', healthSettings, 'jobStatus'],
  ['toPush.gitRead', toPushSettings, 'gitRead']
]);
for (const problem of programProblems) console.error(`config: ${problem}`);
// Usage by agent from OpenTelemetry (lib/otel.mjs): off unless config's `otel.enabled` is
// true. Its receiver is a listener of its own on loopback, never this port or the tailnet.
const otelSettings = readOtelConfig(config, { dashboardPort: PORT });
for (const problem of otelSettings.problems) console.error(`config: ${problem}`);
const cache = createCache();
let tellWhen = null; // "Tell me when it's done" (below), told of each save of the board
// The board's file: the store's, and the proactive check's read (one path, Ultron's L6).
const TODOS_PATH = join(HERE, 'todos.json');
const todos = createTodoStore(TODOS_PATH, { onSaved: list => tellWhen?.boardSaved(list) });
// The done-lane archive (board 17924110; lib/board-archive.mjs): off unless config's
// `board.archiveDays` is set. Its file is the store's default, data/todos-archive.json
// beside the other runtime data (gitignored), the path restore-todos.mjs names too.
const archiveSettings = readBoardArchiveConfig(config);
for (const problem of archiveSettings.problems) console.error(`config: ${problem}`);
const archiveSweeper = archiveSettings.on ? createArchiveSweeper({ store: todos, days: archiveSettings.days }) : null;
if (archiveSweeper) {
  archiveSweeper.start();
  console.log(`board: the done-lane archive is on: Done items finished ${archiveSettings.days} or more days ago move to data/todos-archive.json (checked hourly)`);
} else {
  console.log(`board: the done-lane archive is off${archiveSettings.state === 'unset' ? ' (no board block in config)' : ''}`);
}
// Acknowledged alerts (lib/acks.mjs), beside notified.json; gitignored with it.
const ackStore = createAckStore(join(HERE, 'data', 'acks.json'));
const registry = createRegistry(cache);

const history = createHistory({ dir: join(HERE, 'data') });
await history.warm();

// Every five minutes: the usage bars track a five-hour window, so an hourly
// poll was tried and rejected (2026-10-30). The pace code and the credits
// cache's 30-minute limit are both built on this cadence.
registry.register('usage', async () => {
  const parsed = await collectUsage({ history });
  const now = Date.now();
  // RETENTION_MS, not a local 30 days: the store's in-memory window, the span
  // asked for here and the sparkline range in usage-panel.mjs are one setting.
  return buildUsagePanel({
    parsed,
    records: history.recent(now - RETENTION_MS),
    now,
    historyStatus: history.status()
  });
  // A notifier pass follows each reading at once (collectors/registry.mjs, `then`): a
  // limit warning is then as late as the poll, not the poll plus the notifier's tick. And
  // each failed one: that the readings have stopped is told at the second (lib/usage-gate.mjs).
}, 5 * 60 * 1000, { then: 'notifier', thenAfterFailure: true });
// The health strip (collectors/health.mjs): job-status every minute, whose
// verdicts the crons panel then takes over launchd's own, so the morning brief,
// the page, the mod and the alerts agree on every job.
// The self-healing loops (lib/heal-runner.mjs; docs/design/2026-11-12-self-healing-loops.md):
// loop 1 marks a job quiet when job-status calls it overdue for its log's age alone and
// launchd's run counter shows it ran clean. Off unless config's `heal.enabled` is true;
// the kill switch is the file `heal-off` beside the chat's sockets (no restart needed).
// Its only launchd call is `launchctl print`, the same read-only call the health strip makes.
const healSettings = readHealConfig(config);
for (const problem of healSettings.problems) console.error(`config: ${problem}`);
// The board write token's path (lib/board-token.mjs; boardAuth is made below), decided
// this early so a start that must stop does so before it listens or touches anything else.
// JARVIS_OS_BOARD_TOKEN is a scratch server's alone: under launchd it is ignored, with one
// line, so a variable launchd hands down can never switch the token off (Ultron's 12-15
// M2); but only when the start is this server's own job, by the label of config's heal
// self target, and a start that looks like launchd's but isn't that job stops (his 12-17 L1).
const boardTokenWhere = boardTokenPathFor({ ownLabel: [...healSettings.targets.values()].find(t => t.kind === 'self')?.label ?? null });
if (boardTokenWhere.stop) {
  console.error(BOARD_TOKEN_ENV_STOP_LINE);
  process.exit(BOARD_TOKEN_ENV_STOP_EXIT);
}
if (boardTokenWhere.ignored) console.error(BOARD_TOKEN_ENV_IGNORED_LINE);
const boardTokenPath = boardTokenWhere.path;
// Loop 2's detector, the machine's read-only missed-runs, runs on a timer like job-status, so
// it must pass the same ownership rule (a script with no package beside it).
for (const problem of await vetPrograms([['heal.missedRuns', healSettings, 'missedRuns', { standalone: true }]])) console.error(`config: ${problem}`);
const healOffPath = join(homedir(), '.local', 'state', 'jarvis-os', 'heal-off');
// Every kill switch is read through killSwitch (lib/kill-file.mjs; Ultron's 12-07 L5): by
// lstat, a file that can't be read reads as on, and that is said once a spell in the log.
// The two that silence alerts (local-alerts-off, events-off) also page, below.
// The autonomy all-stop (lib/kill-file.mjs, withShared; Run B, board 2f194102): the file
// `autonomy-off` beside the others reads as on for all four of heal-off, events-off,
// proactive-off and idle-off, and so for the bundle path. One reader, joined to the four
// here and nowhere else; each own file still works alone. It stops events to the lead,
// so a file that can't be read pages like events-off (once the pager below exists).
let autonomyPage = null;
const autonomyOff = killSwitch(join(homedir(), '.local', 'state', 'jarvis-os', AUTONOMY_KILL_FILE), { name: AUTONOMY_KILL_FILE, onError: (name, code) => (autonomyPage ? autonomyPage(name, code) : false) });
const healOff = withShared(killSwitch(healOffPath, { name: 'heal-off' }), autonomyOff);
// One ledger for every loop: the caps count across them.
const healLedger = createHealLedger({ path: join(HERE, 'data', 'heals.json') });
const heal = createHealRunner({
  settings: healSettings,
  ledger: healLedger,
  launchctlPrint: runLaunchctlPrint,
  killed: healOff,
  jobNames: roster.jobs
});
// Loop 2 (lib/heal-missed.mjs): a run missed during a restart gets a card in Needs you,
// and only a tap on it acts (lib/heal-routes.mjs, through the chat's device rules). Its
// one launchctl write is the catalog's `kickstart gui/<uid>/<label>` (no -k), the label
// from config; its ack goes in by "heal" and is noticed like any other. It shares loop
// 1's switch (`heal.status()`: config, the ledger, the kill switch).
const missed = createMissedRunLoops({
  settings: healSettings,
  ledger: healLedger,
  status: () => heal.status(),
  launchctlPrint: runLaunchctlPrint,
  runProgram: (entry, target) => runCatalogProgram(entry, target),
  missedRuns: healSettings.missedRuns ? () => runMissedRuns(healSettings.missedRuns) : null,
  addAck: (ack, now) => ackStore.add(ack, now),
  jobNames: roster.jobs,
  notify: async (message, { priority = 'default', ntfyTitle = null } = {}) => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message, ntfyTitle, priority }),
  onAck: stored => {
    console.log(ackLogLine(stored));
    ackNotices.notice(stored.key, ackNotice(stored, Date.now(), { via: 'heal-card' }));
  }
});
if (missed.catalogProblem()) console.error(`heal: loop 2's catalog entries were refused (${missed.catalogProblem()}); no missed-run cards`);
// Each start is kept with its commit (lib/starts.mjs; board f2de89a1): how the page can say that
// something went live while the owner was away.
const startsFile = createSentStore(join(HERE, 'data', 'starts.json'));
await startsFile.sweep(); // what a cut-short write left
const starts = createStarts({ on: Boolean(toPushSettings.gitRead), store: startsFile, startedAt: STARTED_AT });
// Loop 3 (lib/heal-restart.mjs): a merge that changes server/ gets a Restart card, and only
// a tap acts: the catalog's `kickstart -k` on config's self target, which must be the job
// launchd started this process as. The checkout is read through git-read (toPush.gitRead,
// vetted above), never git itself, and the new process checks the restart it comes from.
// It reads heal-off itself too (`killed`, the switch's `.read`: whether the file is there
// or could not be read), only to tell the owner's switch from a heals problem when a tap's
// restart is called off (Ultron's 12-07 re-read of L3; his 12-08 L2: an unreadable file
// is no switch of the owner's). A restart waits for what the page is still sending
// (lib/open-writes.mjs) and isn't made while an approval card he can allow is open; the lead is
// told of it before and after (lib/events.mjs, restart).
const openWrites = createOpenWrites();
// Set once the chat is on and the events' ledger is read; before that no card is open here, and a
// line is offered again a minute later.
const restartHooks = { openCard: () => false, releasing: () => false, leadHears: () => false, tell: async () => ({ status: 'off' }), passkey: () => null, dayHold: () => 'not-known', timedHold: () => 'not-known', approver: () => null };
// "Let updates in until 7 AM" (lib/updates-yes.mjs; NEXT §196): the owner's yes, with Face ID, to
// a night of these restarts without a tap on each. Its file is beside the sockets; the loop asks
// it at each look, and until the chat is on nothing is restarted by it.
const updatesYes = createUpdatesYes({ path: join(homedir(), '.local', 'state', 'jarvis-os', YES_FILE), approver: id => restartHooks.approver(id), onChange: () => restartLoop.yesChanged() });
updatesYes.load();
// Updates by themselves by day (lib/updates-day.mjs): a second, standing yes with hours, in its own
// file beside that one. Only its row in Switches gives it (`own`, below), with Face ID; no line of
// config and no variable does. Guarded by a source test (test/updates-day.test.mjs). It counts
// only while the device that gave it is an approver that still has its passkey.
const updatesDay = createUpdatesDay({ path: join(homedir(), '.local', 'state', 'jarvis-os', DAY_FILE), approver: id => restartHooks.approver(id) && restartHooks.passkey(id), mayGive: () => restartLoop.dayMay(), onChange: () => restartLoop.yesChanged() });
updatesDay.load();
const restartLoop = createRestartLoop({
  settings: healSettings,
  ledger: healLedger,
  status: () => heal.status(),
  killed: healOff.read,
  git: toPushSettings.gitRead ? createCheckoutReader({ gitRead: toPushSettings.gitRead, repo: join(HERE, '..') }) : null,
  launchctlPrint: runLaunchctlPrint,
  runProgram: (entry, target) => runSelfRestart(entry, target),
  self: { label: process.env.XPC_SERVICE_NAME ?? null, launchd: process.ppid === 1, pid: process.pid },
  firstPass: () => registry.whenFirstPass(),
  failingNow: () => Object.entries(cache.snapshot()).filter(([, v]) => v.error).map(([k]) => k),
  startedAt: STARTED_AT,
  onCommit: starts.note,
  releasing: () => restartHooks.releasing(),
  openCard: () => restartHooks.openCard(),
  sending: () => openWrites.count(),
  pageBuild: () => whatsLive.view().page,
  tell: line => restartHooks.tell(line),
  yes: updatesYes,
  timedHold: () => restartHooks.timedHold(),
  leadHears: () => restartHooks.leadHears(),
  day: updatesDay,
  dayHold: () => restartHooks.dayHold(),
  startWas: () => startKind({ gate: drillGate, yes: updatesDay.current() }),
  notify: async (message, { priority = 'default', ntfyTitle = null } = {}) => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message, ntfyTitle, priority })
});
if (restartLoop.catalogProblem()) console.error(`heal: loop 3's catalog entry was refused (${restartLoop.catalogProblem()}); no restart cards`);
await heal.load();
// Not awaited: checking a restart waits for the first collector pass, after listen.
restartLoop.start().catch(err => console.error(`heal: the restart loop's start failed (${err?.message ?? err})`));
setInterval(() => { restartLoop.pass().catch(err => console.error(`heal: the restart pass failed (${err?.message ?? err})`)); }, RESTART_CHECK_MS).unref();
// What is live, for the line under the Now chip (lib/whats-live.mjs; board c151649b): this
// process's commit, which loop 3 read at start, and the served build's, each against main.
// Read on a timer of its own through the same vetted git-read; the dashboard only hands out
// what the last look found.
const whatsLive = createWhatsLive({
  git: toPushSettings.gitRead ? createCheckoutReader({ gitRead: toPushSettings.gitRead, repo: join(HERE, '..') }) : null,
  started: () => restartLoop.commit(),
  readBuild: () => readBuildStamp(join(WEB_DIR, 'build.json'))
});
setTimeout(() => { whatsLive.look(); }, FIRST_LOOK_MS).unref();
setInterval(() => { whatsLive.look(); }, LOOK_EVERY_MS).unref();
if (heal.catalogProblem()) console.error(`heal: the catalog was refused (${heal.catalogProblem()}); heals stay off`);
{
  const { status, why } = heal.status();
  console.log(`heal: ${status}${why ? ` (${why})` : ''}, ${healSettings.targets.size} target${healSettings.targets.size === 1 ? '' : 's'}; missed-runs ${healSettings.missedRuns ? 'set' : 'not set, so no missed-run cards'}`);
}
// Its first pass waits for the crons panel's first (untilCached, capped), so the first
// payload after a start already marks an acked job (board 20620d37).
// `boardToken`: the write token's mode for the strip (boardAuth is made below; the
// collectors start after it, at startAll).
const health = createHealth({ settings: healthSettings, jobNames: roster.jobs, cache, startedAt: STARTED_AT, quietOf: (label, since) => heal.quietOf(label, since), firstCrons: () => untilCached(cache, 'crons'), boardToken: () => boardAuth.view() });
// The first crons pass waits for job-status's first answer (whenAsked), or its
// overlay misses the times an ack is matched by; the timeout is job-status's own.
// Then the heal runner sees the overlaid panel (an acked instance opens no loop).
registry.register('crons', async () => {
  const crons = await collectCrons();
  await Promise.race([health.whenAsked(), delay(JOB_STATUS_TIMEOUT_MS + 5e3, null, { ref: false })]);
  const overlaid = health.overlay(crons);
  const now = Date.now();
  let acks = [];
  try { acks = await ackStore.read(now); } catch { acks = []; }
  // A fault in the runner never costs the crons panel: the panel goes out as overlaid.
  let out = overlaid;
  try {
    out = await heal.pass(overlaid, {
      acked: c => Boolean(matchingAck({ kind: 'cron', key: `cron:launchd:${c.label}`, since: c.lastRunAt }, acks, now))
    });
  } catch (err) {
    console.error(`heal: the pass failed (${err?.message ?? err})`);
  }
  // Loop 2's cards and the runs its taps started; it reads the panel and never changes it.
  try {
    await missed.pass(out);
  } catch (err) {
    console.error(`heal: the missed-run pass failed (${err?.message ?? err})`);
  }
  return out;
}, 60 * 1000);
registry.register('health', () => health.collect(), 60 * 1000);
// Waiting on you's To push tile (collectors/to-push.mjs): git-read on each repo
// in config, one after another, every 5 minutes. Counts and branch names only.
const toPush = createToPush({ settings: toPushSettings });
registry.register('toPush', () => toPush.collect(), 5 * 60 * 1000);
// Credits come from the CLI's cached usage response, which the usage collector's
// own `/usage` poll refreshes every five minutes. Reading a local file is cheap,
// so poll it every minute; the parser refuses a cache older than 30 minutes.
registry.register('accountCredits', () => collectAccountCredits(), 60 * 1000);
// The subscription tier, from the same file: no `claude` is started for it (README, "How
// often the server starts claude").
registry.register('plan', () => collectPlan(), PLAN_INTERVAL_MS);
// Kept from pass to pass, so each minute reads only the transcripts that changed.
const transcriptCache = new Map();
// Which roster agent each top-level session is, by its id: the session named for
// the lead (`agent-name`), or a `--agent` run (`agent-setting`). For the waits
// (lib/needs-you.mjs), whose hook names a session, never an agent.
const sessionAgents = new Map();
const rosterName = word => {
  const w = String(word ?? '').trim().toLowerCase();
  return roster.agents.find(a => a.key.toLowerCase() === w || a.name.toLowerCase() === w)?.name ?? null;
};
// The lead's roster name: the sessions named so are his, and their permission waits
// are his approval cards (lib/approval-wait.mjs).
const LEAD_NAME = roster.agents[0]?.name ?? null;
// The name a subagent's type gives it. Never the lead's: a subagent of a type that is called as he
// is would read as his own prompt, so it has no name.
const runName = type => {
  const name = rosterName(type);
  return name === LEAD_NAME ? null : name;
};
// Each session's threads from the last sessions pass (lib/approval-wait.mjs,
// threadTimes): their newest requests, for which permission waits are still held, and
// each subagent's type, for a card's words.
let threadsNow = new Map();
// The tool on the chat's newest open card, for a wait of the lead's whose hooks name no
// tool (set once the chat is on; board e7427be1).
let cardToolHint = null;
// The lead's session moved on (lib/answered-elsewhere.mjs): the page's cards for the
// prompts before that moment close, his own thread's at once and a subagent's once its
// own thread is past it (each sessions pass, below). Made once the chat is on; a no-op
// until then. Declared before the sessions pass, which uses it. Guarded by a source test
// (test/approvals-parity.test.mjs): a merge must keep `onMoved` on the ingest socket's handler.
let answeredElsewhere = null;
// The same events say whether a turn of the lead's own runs (lib/lead-turn.mjs), for the chat's
// status. By his session's name only, so nothing runs until the first sessions pass has named it.
const leadTurn = createLeadTurn({ isLead: id => LEAD_NAME !== null && (sessionAgents.get(id) ?? null) === LEAD_NAME });
const onMoved = value => {
  try { leadTurn.note(value); } catch (err) { console.error(`chat: the turn's reading failed (${err?.code ?? err?.name ?? 'error'})`); }
  return answeredElsewhere?.note(value) ?? 0;
};
// The cards answered in JarvisOS and what became of each answer (lib/answered-here.mjs; board
// 383b8656). Made once the chat is on.
let answeredHere = null;
// The lead's sessions and their own transcripts as the last sessions pass found them, for
// the card watch (lib/card-watch.mjs; board 48308589), which reads on from where that pass's
// read of each ended and closes a card within seconds of its call's answer.
let leadFilesNow = [];
// The permission waits across a restart (lib/needs-you.mjs, snapshotOf and restore; board
// cf9b6496): data/needs-you.json (0600), written on each change and each sessions pass. The
// last process's copy is read once here, before anything writes, and put back at the first
// sessions pass, whose transcripts then judge each wait; until then nothing is written.
const needsYouFile = createSentStore(join(HERE, 'data', 'needs-you.json'));
const staleWaitsTemps = await needsYouFile.sweep();
if (staleWaitsTemps > 0) console.log(`needs-you: removed ${staleWaitsTemps} temp file${staleWaitsTemps === 1 ? '' : 's'} an interrupted write left`);
let priorWaits = await needsYouFile.read();
let waitsSaving = false, waitsDirty = false, waitsSaveSaid = false;
async function saveWaits() {
  if (priorWaits !== null) return;
  if (waitsSaving) { waitsDirty = true; return; }
  waitsSaving = true;
  try {
    do { waitsDirty = false; await needsYouFile.write(needsYou.snapshot(Date.now())); } while (waitsDirty);
    waitsSaveSaid = false;
  } catch (err) {
    if (!waitsSaveSaid) console.error(`needs-you: the waits could not be written for the next start (${err?.code ?? err?.name ?? 'error'})`);
    waitsSaveSaid = true;
  } finally { waitsSaving = false; }
}
const needsYou = createNeedsYouStore({
  whoFor: id => sessionAgents.get(id) ?? null,
  isLead: id => LEAD_NAME !== null && (sessionAgents.get(id) ?? null) === LEAD_NAME,
  detailFor: (w, asks) => describeWait(w, asks, { typeOf: (sid, key) => threadsNow.get(sid)?.types.get(key) ?? null, rosterName: runName }),
  hintFor: (sid, now) => cardToolHint?.(sid, now) ?? null,
  onChange: () => { void saveWaits(); },
  // The chat's cards a session's prompts may be: a prompt whose card was answered in JarvisOS,
  // the answer taken by the channel, waits on nobody from then on, wherever a wait is read.
  cardsFor: sid => answeredHere?.cards(sid) ?? [],
  bareFor: (sid, at) => answeredHere?.bare(sid, at) ?? false,
  markOk: ans => answeredHere?.taken(ans) ?? false,
  onAnswered: a => console.log(oneLine(`needs-you: a permission wait (${a.tool ?? 'no tool known'}${a.run ? `, ${a.run}` : ''}) ${a.how === 'refused' ? 'ended as its card refused itself' : `was answered in JarvisOS (${a.how})`}; it no longer counts as waiting`))
});
// The lead's approval cards now (lib/approval-wait.mjs): for the reminders, the answer
// watch's file and the idle wake-up. The hooks' waits, and the subagents' cards the chat
// keeps open (cardWaits; board 3af59c93: the 11-12 hooks lose a subagent's wait at the
// session's next tool use). `chatCardWaits` is set once the chat is on.
let chatCardWaits = () => [];
const approvalWaitsNow = now => {
  let cards = [];
  try { cards = chatCardWaits() ?? []; } catch { cards = []; }
  return mergeCardWaits(approvalWaits(needsYou.view(now), LEAD_NAME, { threadOf: key => needsYou.permissionThread(key, now) }), cards);
};
// Each subagent transcript's live-row id by its thread, from the last sessions pass
// (lib/live-agents.mjs, runIds): which Now-tab row a card is. Sent only one
// at a time: a waiting run's, to the page, and to the lead in a stuck card's event.
let runIdsNow = new Map();
// The subagent threads that pass saw stopped (lib/live-agents.mjs, endedThreads): a stopped
// run is not one a waiting card may be.
let endedNow = new Map();
// The builds and reviews that pass saw finished, and whether it read every transcript
// (lib/live-agents.mjs, finishedRuns; board f2de89a1). Null before the first pass. Never sent:
// a paired device gets counts from it (lib/since.mjs).
let finishedNow = null;
// How a run stands by that pass, by its row's id (lib/live-agents.mjs, runState), for the bells
// (lib/tell-when.mjs). Null before the first pass; never sent.
let runReads = null;
// Whether the Chat tab can take a wait's answer now (the reminders' hasCard; set once
// the chat is on).
let pageHasCard = () => false;
// The same waits for the page (lib/approval-wait.mjs, pageWaits; board c096fc21): the
// Now tab marks the waiting run's row "waiting on your OK", or names the card once the
// run has left the live list. Plus the other sessions' permission waits, as before.
const pageApprovalWaits = now => pageWaits(approvalWaitsNow(now), {
  view: needsYou.view(now),
  leadName: LEAD_NAME,
  rowOf: r => runIdsNow.get(r.sessionId)?.get(r.agent) ?? null,
  refsOf: id => answeredElsewhere?.refsOf(id) ?? answeredHere?.refsOf(id) ?? null,
  pastOf: r => threadPast(threadsNow, r) === true,
  threadOf: key => needsYou.permissionThread(key, now),
  chatFor: w => pageHasCard(w),
  discord: () => !discordFeedsOff()
});
// The prompts answered in JarvisOS whose call goes on, for the page (`approvalsAnswered`) and
// the restart sheet: a run let go an hour ago is one a restart would end.
const pageApprovalsAnswered = now => pageAnswered(answeredHere?.list(needsYou.answered(now)) ?? [], {
  rowOf: r => runIdsNow.get(r.sessionId)?.get(r.agent) ?? null,
  refsOf: id => answeredHere?.refsOf(id) ?? null,
  pastOf: r => threadPast(threadsNow, r, endedNow.get(r.sessionId)) === true
});
// Each roster agent's tokens by the hour from the transcripts, for the OpenTelemetry
// cross-check (lib/otel.mjs). Kept here, not in the sessions panel, so the page never gets it.
let transcriptHours = null;
// What the last sessions pass could not read (lib/path-id.mjs, unreadLine's key).
let unreadKey = null;
// This process's salt for the two "could not read" lists' hashes, so a guessed folder path
// can't be checked against them (board d057ed73, Ultron's 12-05 L4). In memory only.
const unreadSalt = newSalt();
registry.register('sessions', async () => {
  const readAt = Date.now();
  const { transcripts, coworkSessions, unavailableRoots, unreadablePaths, unreadableRecentPaths, sessionNames, closedSessions } = await collectSessions({ cache: transcriptCache });
  const now = Date.now();
  // The paths a pass could not read go to the log, once each time the set changes; the
  // page gets their hashes (below).
  const unread = unreadLine(unreadKey, unavailableRoots, unreadablePaths);
  unreadKey = unread.key;
  if (unread.line !== null) console.log(unread.line);
  sessionAgents.clear();
  for (const t of transcripts) {
    if (t.subagent || !t.sessionId) continue;
    const name = rosterName(t.agentName) ?? rosterName(t.agentSetting);
    if (name) sessionAgents.set(t.sessionId, name);
  }
  // A stopped subagent sends no SubagentStop, so its asks would hold a permission wait
  // open (board 2c49fcfa): its transcript says it stopped (lib/needs-you.mjs, endThreads).
  transcriptHours = agentHours({ transcripts, sessionNames, roster, now });
  const ended = endedThreads(transcripts, now);
  const stopped = needsYou.endThreads(ended, now);
  if (stopped.dropped > 0) console.log(`needs-you: ${stopped.dropped} ask${stopped.dropped === 1 ? '' : 's'} of stopped subagents dropped, ${stopped.ended} wait${stopped.ended === 1 ? '' : 's'} ended, ${stopped.open} open`);
  // A permission wait lives while its thread's transcript shows it held, past the
  // 30-minute lapse, and ends once the thread wrote a request after it (board e7427be1).
  // Both by this pass's clock: a line dated ahead of it is no time (Ultron's 12-05 L7).
  threadsNow = threadTimes(transcripts, now);
  runIdsNow = runIds(transcripts, now);
  endedNow = ended;
  finishedNow = { list: finishedRuns({ transcripts, closedSessions, roster, now }), whole: !sessionsMissedSome({ unreadablePaths, unavailableRoots }) };
  const states = new Map();
  runReads = {
    at: now,
    stateOf(id) {
      if (!states.has(id)) states.set(id, runState(transcripts.find(t => pathId(t.filePath) === id), { roster, closedSessions, now }));
      return states.get(id);
    }
  };
  // The first pass puts back the last process's permission waits (board cf9b6496); the
  // confirm below judges them by these same transcripts.
  if (priorWaits !== null) {
    const back = needsYou.restore(priorWaits, STARTED_AT, now);
    priorWaits = null;
    if (back.restored > 0) console.log(`needs-you: ${back.restored} permission wait${back.restored === 1 ? '' : 's'} put back from before the restart (${back.asks} ask${back.asks === 1 ? '' : 's'}), checked against the transcripts now`);
  }
  const confirmed = needsYou.confirm(threadsNow, now);
  if (confirmed.ended > 0 || confirmed.dropped > 0) console.log(`needs-you: the transcripts show ${confirmed.dropped} ask${confirmed.dropped === 1 ? '' : 's'} answered and ${confirmed.ended} permission wait${confirmed.ended === 1 ? '' : 's'} over (a request written after it), ${confirmed.open} open`);
  void saveWaits();
  // The page's cards whose own thread moved past them close; a card the lead's turn left
  // waiting closes here once its thread is known (lib/answered-elsewhere.mjs; board 28644093).
  const leadSessions = LEAD_NAME === null ? [] : [...sessionAgents].filter(([, name]) => name === LEAD_NAME).map(([sid]) => sid);
  // When his own transcript last got a request keeps his open turn alive (lib/lead-turn.mjs).
  for (const sid of leadSessions) try { leadTurn.active(sid, threadsNow.get(sid)?.main); } catch (err) { console.error(`chat: the turn's reading failed (${err?.code ?? err?.name ?? 'error'})`); }
  // When each of them last wrote tells the pass which are this process's (an open call
  // there of any age can be a card's; board 7d284b3a).
  leadFilesNow = leadFiles(transcriptCache, leadSessions);
  try { answeredElsewhere?.pass({ threads: threadsNow, sessions: leadSessions, stopped: ended, readAt, written: new Map(leadFilesNow.map(s => [s.sessionId, s.writtenAt])) }); } catch (err) { console.error(`chat: the answered-elsewhere pass failed (${err?.code ?? err?.name ?? 'error'})`); }
  try { answeredHere?.pass({ read: threadsNow, sessions: leadSessions }); } catch (err) { console.error(`chat: the answered cards' pass failed (${err?.code ?? err?.name ?? 'error'})`); }
  return {
    ...aggregate(transcripts, now),
    // Burn and the week's heat map on the Orbit page (lib/hourly.mjs).
    hourly: buildHourly(transcripts, now),
    // The agent views on the Orbit page (lib/agent-work.mjs). The schedules name
    // a routine's runs; before the first crons pass they are not read yet, and
    // those runs go unnamed for that minute.
    agentWork: buildAgentWork({ transcripts, sessionNames, roster, crons: cache.get('crons', now).data, now }),
    // The live agents panel on the Overview (lib/live-agents.mjs): runs going now.
    liveAgents: buildLiveAgents({ transcripts, sessionNames, closedSessions, roster, now }),
    // What the pass could not read, as hashes: the page and the restart warning read only
    // how many (lib/path-id.mjs; board 5057beb8, Ultron's L5). The paths are in the log.
    // Salted, so a hash can't be matched to a guessed folder (never the rows' own ids).
    unavailableRoots: pathIds(unavailableRoots, unreadSalt),
    unreadablePaths: pathIds(unreadablePaths, unreadSalt),
    // How many of them could hide a run live now, for the idle wake-up (lib/live-agents.mjs,
    // sessionsMayHideRun; Ultron's 12-07 L1): a count, so nothing more of a path goes out.
    unreadableRecent: unreadableRecentPaths.length,
    projects: buildProjects({
      coworkSessions,
      transcripts
    }, now)
  };
}, 60 * 1000);

// Usage by agent from OpenTelemetry (lib/otel.mjs; README, "Usage by agent from
// OpenTelemetry"). With `otel.enabled`, a receiver on 127.0.0.1 at `otel.port` takes OTLP
// metrics as JSON (no logs, no traces), counts each roster agent's tokens by the hour into
// data/otel.json, and the panel sets them beside the transcripts' counts. It feeds no
// alert, push or event: what it shows is a second count, and a gap goes to the log once.
let otelReceiver = 'off';
const otelStore = otelSettings.on ? createOtelStore({ path: join(HERE, 'data', 'otel.json') }) : null;
if (otelStore) {
  const loaded = await otelStore.load();
  const otelHandler = createOtelReceiver({ store: otelStore, port: otelSettings.port, roster });
  const otelServer = createServer(async (req, res) => {
    setBaseHeaders(res);
    try {
      await otelHandler(req, res);
    } catch (err) {
      console.error(`otel: a post failed (${err?.code ?? err?.name ?? 'error'})`);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', Connection: 'close' });
      res.end('{}');
    }
  });
  // A slow sender can't hold a connection open: the whole request within 10 s.
  otelServer.requestTimeout = 10e3;
  otelServer.headersTimeout = 5e3;
  otelServer.maxHeadersCount = 64;
  // A handful of exporters at once is a busy day; idle keep-alive sockets go after 2 s (Ultron's L3).
  otelServer.maxConnections = 32;
  otelServer.keepAliveTimeout = 2e3;
  otelServer.on('error', err => {
    otelReceiver = 'failed';
    console.error(`otel: the receiver could not listen on 127.0.0.1:${otelSettings.port} (${err?.code ?? 'error'}); usage by agent reads "not running"`);
  });
  otelServer.on('close', () => { otelReceiver = 'failed'; console.error('otel: the receiver stopped listening'); });
  otelServer.listen(otelSettings.port, '127.0.0.1', () => {
    otelReceiver = 'listening';
    console.log(`otel: listening on 127.0.0.1:${otelSettings.port} for metrics only (POST /v1/metrics, JSON); store ${loaded}`);
  });
} else {
  console.log(`otel: ${otelSettings.state === 'unset' ? 'off (no otel block in config)' : 'off'}`);
}
const otelCheckLog = createCheckLog();
registry.register('otel', async () => {
  if (otelStore) await otelStore.save();
  const panel = buildOtelPanel({ settings: otelSettings, receiver: otelReceiver, snapshot: otelStore?.snapshot() ?? null, transcript: transcriptHours, roster, now: Date.now() });
  otelCheckLog(panel.check);
  return panel;
}, 60 * 1000);

// The board's size against its PUT cap (routes.mjs), so an alert warns at 75%
// while there is still room to archive the done lane. The size is the list's as a writer
// sends it (todos.mjs, bodySize: the compact JSON the cap measures, not the indented
// file, which is some 6% longer; board d057ed73): a stat a minute, and one read of the
// file when it changed.
// `archive` says whether the done-lane archive is on, its days, its size and the last run.
registry.register('board', async () => ({
  bytes: await todos.bodySize(),
  cap: BOARD_MAX_BODY,
  archive: {
    ...(archiveSweeper ? archiveSweeper.status() : { on: false, days: null, last: null }),
    ...(await todos.archiveSize().catch(() => ({ items: null, bytes: null, unreadable: true })))
  }
}), 60 * 1000);

// What the notifier has told (lib/sent-store.mjs): written through a temp file, 0600.
// A write the last run was stopped in the middle of left its temp file; those go now,
// before this run's first write. Guarded by a source test (test/sent-store-sweep.test.mjs).
const sentStore = createSentStore(join(HERE, 'data', 'notified.json'));
const staleSentTemps = await sentStore.sweep();
if (staleSentTemps > 0) console.log(`notifier: removed ${staleSentTemps} temp file${staleSentTemps === 1 ? '' : 's'} an interrupted write left beside the notifier's file`);

// How many alerts were sent to a paired device (lib/reached.mjs): names and numbers, for "Discord: what
// is left". Config's `retire.count` false, or `retire.off` true, and nothing is counted. Guarded by a
// source test (test/reached.test.mjs). It goes on only while the ingest socket is on (`ingestOk`, below;
// asked before that is made it throws, which is a no): a look of its timer notices a lost socket too.
const reachedFile = reachedOn(config) ? createReminderFile(join(HERE, 'data', 'reached.json'), { maxBytes: REACHED_FILE_MAX_BYTES }) : null;
if (reachedFile !== null) await reachedFile.sweep();
const reached = createReached({ store: reachedFile, targets: () => remindTargets(), feeds: () => { const v = discordSwitchView(); return v?.on === true ? v.since : null; }, hears: () => ingestOk(), log: line => console.log(oneLine(line)) });
await reached.load();
setAlertCounter(reached.server);

// Events (lib/events.mjs): made from the notifier's alerts after acks, once the chat
// is on (below). Until then, and with the chat off, the hook is absent.
let events = null;
// A limit warning's Web Push to the paired devices (lib/chat-push.mjs, limitWarning):
// set once the chat is on (below); until then a warning goes to ntfy and #pepper only.
let limitPush = null;
// Whether an alert's device copy would be a second ping about cards already pushed
// (lib/alert-covered.mjs; asked only while Discord is switched off): set once the chat's push
// is on (below); until then nothing is covered.
let alertCovered = null;
const eventsSettings = readEventsConfig(config);
for (const problem of eventsSettings.problems) console.error(`config: ${problem}`);
const serviceNames = new Set(healthSettings.services.map(s => s.name));

registry.register('notifier', async () => {
  // No ntfy topic is a normal state, and no longer a reason to skip the run:
  // every alert also goes to #pepper, which needs no topic, and publish() turns
  // a missing one into a not-sent result. `configured` still means ntfy's topic.
  const topic = await getTopic();
  const now = Date.now();
  const out = await runNotifier({
    // The waits (lib/needs-you.mjs) ride along as a panel the alerts read.
    snapshot: { ...cache.snapshot(now), needsYou: { status: 'ok', data: needsYou.view(now), fetchedAt: now, error: null } },
    config,
    now,
    readSent: sentStore.read,
    writeSent: sentStore.write,
    acks: await ackStore.read(now),
    startedAt: STARTED_AT,
    // A limit's full line names #jarvis as its feed (lib/limit-warnings.mjs); every
    // other alert goes to #pepper. ntfy gets only the entry's ntfy title, in fixed words
    // (notify.mjs, entryAlert; lib/ntfy-note.mjs): never a command, a link or a label.
    send: reached.limits(entrySender({ alert: entryAlert({ topic, covered: entry => alertCovered?.(entry) === true }), devices: limitPush })),
    events: events && ((alerts, info) => events.fromAlerts(alerts, { ...info, jobNames: roster.jobs, serviceNames, excludeKeys: eventsSettings.excludeKeys })),
    // A heal hold skips a key the events ledger has (Ultron's L4, 11-13).
    eventKnown: key => Boolean(events?.knows(key)),
    // Back under every full limit: one "limit reset" event to the lead (lib/events.mjs).
    limitReset: events && (() => events.limitReset())
  });
  return { configured: Boolean(topic), ...out };
}, 5 * 60 * 1000);

// Approvals (lib/approvals.mjs): the mode from config (off unless "deny" or "on"), the
// kill file beside the sockets, and the classifier-block window fed by the needs-you
// ingest. Made once the chat is on; until then a block is only logged.
let approvals = null;
// What each card is (lib/card-line.mjs; NEXT §187). Made with the chat, as `approvals` is.
let cardLines = null;
const CARD_LINE_LOOK_MS = 5000;
const onBlock = value => approvals?.noteBlock(value) ?? false;
// A Bash command's exact text from the report-only hook (lib/exact-commands.mjs). Its time alone
// also says that a prompt was there, card or none (lib/answered-here.mjs, noteReport).
const onExact = value => {
  answeredHere?.noteReport(value?.sessionId, Date.now());
  return approvals?.noteExact(value) ?? 'off';
};
// A routine's message for the chat (lib/routine-chat.mjs): the morning brief and the
// weekly digest, posted to the ingest socket by the routine itself. Made once the chat
// is on; until then the route answers 503. The kill file is beside the sockets.
// Guarded by a source test (test/routine-chat.test.mjs): a merge must keep `onRoutine`
// on the ingest socket's handler, and the chat's own store behind it.
let routineChat = null;
const onRoutine = value => routineChat?.post(value) ?? { ok: false, status: 503, error: 'the chat is off' };
// A local script's alert (lib/local-alerts.mjs): posted to the ingest socket, shown in
// the strip and Needs you from the moment the server starts, and pushed to the paired
// devices once the chat's push is on (`localAlertPush`, set below). Guarded by a source
// test (test/local-alerts.test.mjs): a merge must keep `onLocalAlert` on the ingest
// socket's handler and `localAlerts` on the TCP handler's view. An acknowledged alert
// is never pushed again (an ack covers its repeats: one key per condition), and the kill
// file `local-alerts-off` beside the sockets stops every push at once, no restart; the
// alerts are still shown.
let localAlertPush = null;
// The Discord switch and sendAlert's device leg (board e5157761, Retire Discord Phase 1,
// Ultron's 12-15 M5 and M6): while `discord-feeds-off` in the JarvisOS state folder is a
// plain file of this user's (lib/discord-switch.mjs, read at each alert; anything odd
// there reads as off, said in the log), or the poster says it kept a post in the feed
// instead of sending it, every sendAlert also goes to the paired devices in ntfy's fixed
// words (lib/alert-devices.mjs, the push service's alertCopy, set below once the chat's
// push is made; until then, and with push off, the leg delivers nothing). Guarded by a
// source test (test/alert-devices.test.mjs).
let alertCopyPush = null;
// Which post of the Feed an alert is about, for both kinds that open it (lib/feed-post.mjs).
let postReader = null;
const findPost = createPostFinder({ feed: () => postReader });
const discordFeedsOff = discordSwitch(DISCORD_SWITCH_PATH);
setAlertDeviceLeg({ devices: createAlertDeviceLeg({ push: () => alertCopyPush, findPost }), switchedOff: discordFeedsOff });
console.log(`discord: the switch (${DISCORD_SWITCH_NAME}) reads ${discordFeedsOff() ? 'on: Discord is switched off for the feeds and alerts, and alerts go to the paired devices in its place' : 'off: alerts post to Discord'}`);
// The switch as the watch (below) last saw it, `{ on, since }`, for /api/dashboard's
// `discordSwitch` (the page's "Discord is off for the feeds since …" banner; board bd50bcd2): null
// until the watch has made its start's read.
let discordSwitchView = () => null;
// The board write token's removal to the paired devices (lib/chat-push.mjs, boardTokenOff):
// set once the chat's push is made (below), and handed to boardOffPush after the chat's block.
let boardOffDevices = null;
// Re-sends of pushes nobody opened (lib/repush.mjs; board a75fa56b): off unless the Switches'
// `repush` row is on (lib/switches.mjs, read at each use); config's `repush.enabled` is that
// row's default. Made once the chat's push is on (below); until then, and with
// the flag unset, the hooks that would feed it find null and nothing is kept or sent.
// Guarded by a source test (test/repush.test.mjs).
let repush = null;
const repushSettings = readRepushConfig(config);
for (const problem of repushSettings.problems) console.error(`config: ${problem}`);
// An alert switch whose file can't be read silences alerts with no one choosing it, so it
// pages, at high priority, through ntfy and #pepper (sendAlert), the way that needs neither
// switch (Ultron's 12-07 L5). `what` is what the switch has stopped.
const pageSwitch = what => async (name, code) => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message: unreadableSwitchPage(name, code, what), ntfyTitle: NTFY.killSwitch, priority: 'high' });
autonomyPage = pageSwitch('no event is delivered to Jarvis, and the proactive check, the idle wake-up, the self-healing loops and the bundle check are stopped');
// Made at its first read: the state folder's path is set further down.
let localAlertsOff = null;
const localAlertsKilled = () => (localAlertsOff ??= killSwitch(join(stateDir, LOCAL_ALERTS_KILL_FILE), { name: LOCAL_ALERTS_KILL_FILE, onError: pageSwitch('no local or project alert is pushed to the devices') }))();
const localAlerts = createLocalAlerts({
  push: () => localAlertPush,
  killed: localAlertsKilled,
  isAcked: async alert => matchingAck(alert, await ackStore.read(Date.now()), Date.now()) !== null,
  onPushed: told => { reached.landed(told.key, told.at); repush?.note({ kind: 'alert', ...told }); },
  onOver: key => reached.cleared(key)
});
// A clears' count the store still holds (its minute not over) is logged as the process
// exits (Ultron's 11-28 L2): process.exit (the watchdog, the listener closing) and a
// crash. Not launchd's SIGTERM: nothing in the server catches a signal, so a restart
// ends it at once (test/heal-restart.test.mjs pins that), and a count held then is lost.
process.on('exit', () => localAlerts.close());
const onLocalAlert = value => reached.local(value, () => localAlerts.post(value));
// A caller's clear (board a29e2dbc): one exact alert goes, so its next post pushes
// again, and the count takes that for another alert. On the ingest socket's handler only, like the post.
const onLocalAlertClear = value => { reached.cleared(value.key); return localAlerts.clear(value); };
// A push for another project's job (lib/project-alerts.mjs; board 9d5a7f83), on the ingest
// socket's handler only, for the roster's agents but the lead. Limits of its own; the local
// alerts' kill file stops it too. Guarded by a source test (test/project-alerts.test.mjs).
let projectAlertPush = null;
const projectAlerts = createProjectAlerts({ push: () => projectAlertPush, killed: localAlertsKilled, findPost });
const onProjectAlert = value => reached.project(value, () => projectAlerts.post(value));
// The ingest is served on its own socket (below); the TCP port refuses every ingest
// post (routes.mjs). Config's old `ingest` key chose the TCP route's transition, gone
// since board 4f457fe5: one left in config is ignored, with one line.
const ingestLeftover = ingestConfigLeftover(config);
if (ingestLeftover) console.log(`config: ${ingestLeftover}`);
const ackNotices = createAckNotices({
  sendPepper: notice => sendAckPepper(notice),
  sendNtfy: push => sendAckNtfy(push),
  onError: err => console.error('ack: the notice failed', err?.code ?? err?.name ?? 'error')
});
// The board's write token (lib/board-token.mjs; board aa307679): dormant until its file
// exists, beside the sockets (or where JARVIS_OS_BOARD_TOKEN says, for a scratch server
// that launchd did not start). With the file there, a board write needs its token in
// X-Board-Token, or to be the page's on a paired device: the chat's read rule (deviceReadGuard: the cookie,
// and the owner's login when one is set), known only once the chat has loaded its
// devices, so it is set below, beside the Feed's. With the chat off no device is paired
// and only the token writes. The first line it logs says which mode the server started
// in. Guarded by a source test (test/board-token.test.mjs): a merge must keep `boardAuth`
// on the handler and the page's rule set.
// The acks' write routes stand behind the same check (board 3ad5dadb). A replaced token,
// a removed file and a refused write each become a Control Room event for the lead
// (lib/events.mjs, `board`; board e5e837ed, L1 and L2): fixed words, at most one an hour
// per kind. With the chat off there are no events, and the log lines are all there is.
// The health collector asks the mode every minute (L4), which is what notices a change
// when no write comes.
// A file that can't be used is an event too, and so is what the token's marker finds at
// the start: the file removed or written while this server was down (boards be178c63,
// 01c44f6a). The start's read comes before the events exist (the chat makes them, below),
// so what it tells waits in `boardTold` and goes once they do; with the chat off it is
// dropped there, as every board event is.
let boardPageWriter = null;
let channelLine = null; // whether the lead's channel is connected, for GET /api/health
// Run B's bundle check (made below, once the kill switches exist): in mode on, a token
// removed, replaced or broken trips its breaker (lib/bundle-due.mjs, noteToken).
let bundles = null;
// A removed token file (a token was on, or the marker says one was) also goes to the
// owner's phone, once a spell (lib/board-token-push.mjs; board a56680f6, Ultron's 12-17
// M1): the lead's event alone told only whom the token guards against. ntfy's fixed title
// and #pepper go at once; the paired devices' half waits for the chat's push (`ready`,
// below). Fixed words, no quiet hours, no kill switch; the rollback stays the file's removal.
// A replaced or rewritten token file goes the same way, in its own words (board 53607d86,
// Ultron's 12-17 L6). A Keychain lookup that fails is a failed try, not "no topic" (L5:
// lookupTopic). A #pepper post that may have gone is done, and its "not sent" log key goes
// with it (sendFeedAlertOnce; his 12-17 L2 on board d89ab36f). A removal's push is kept on the token's marker until it is over (L2, L3):
// `save` writes what it has done, `settled` writes its last record and removes the marker
// in one step of the token's queue (Ultron's 12-17 T1), and a start that finds one still
// owed takes it back (`onOffOwed`, below). Both are called only after a pass, which only a
// word from boardAuth (below) starts.
const boardOffPush = createBoardOffPush({
  ntfy: async kind => publish({ topic: await lookupTopic(), ntfyTitle: BOARD_PUSH[kind].ntfyTitle, priority: BOARD_OFF_PRIORITY }),
  feed: kind => sendFeedAlertOnce({ title: 'JarvisOS', message: BOARD_PUSH[kind].words, logKey: `board-token-${kind}` }),
  save: record => boardAuth.keepOff(record),
  settled: record => boardAuth.dropOff(record)
});
const boardTold = [];
const boardAuth = createBoardAuth({
  path: boardTokenPath,
  marker: defaultBoardMarkerPath(boardTokenPath),
  pairedDevice: req => {
    if (!boardPageWriter) return false;
    boardPageWriter(req); // throws for anyone but a paired device (and the owner's login)
    return true;
  },
  // Each listener on its own (Ultron's 12-17 low 4 on board 95bd0117): one that throws
  // never keeps the next from hearing. The phone's push first: its spell is taken, or its
  // `again` mark dropped, in the same look that told the word.
  onChange: what => {
    try { boardOffPush.note(what).catch(() => {}); } catch { /* the push's own trouble */ }
    try { bundles?.noteToken(what).catch(() => {}); } catch { /* the bundles' own trouble */ }
    return events ? events.board(what) : holdBoardTold(boardTold, what);
  },
  holdOff: () => boardOffPush.owed('off'),
  onOffOwed: record => boardOffPush.resume(record)
});
await boardAuth.status();
// The TCP port takes no write token (board ed679e56): while the token's file is there, any
// request on the port that carries the token's header is refused before every route
// (`routes`, below), its value never compared; the token is taken on the ingest's socket
// only (createIngestHandler, below). Nothing here reads the socket's state: a socket that
// is off or lost leaves this port exactly as strict. Guarded by a source test
// (test/board-socket.test.mjs).
const tokenOnTcp = createTokenOnTcpGuard({ boardAuth, onBoardRefusal: kind => events?.board('write-refused', { reason: kind }) });
// The day's approval cards by kind (lib/card-count.mjs; NEXT §205): a fixed key and a number
// for each day, in a file of its own. Counted as a card ends (createCardLines, below).
const cardCountFile = createReminderFile(join(HERE, 'data', 'card-count.json'), { maxBytes: CARD_COUNT_FILE_MAX_BYTES });
await cardCountFile.sweep();
const cardCount = createCardCount({ store: cardCountFile });
await cardCount.load();
const api = createHandler({
  cache, todos, config, acks: ackStore, needsYou, localAlerts, boardAuth,
  // Each write the token's check refused, by kind: counted into one event an hour.
  onBoardRefusal: kind => events?.board('write-refused', { reason: kind }),
  // Each ingest post the TCP port refused (board 01c73164, Ultron's 12-04 L1): one alert
  // a day at most, #pepper the words and ntfy its fixed title (lib/ingest-refusal-alert.mjs).
  onIngestRefusal: createIngestRefusalAlert({
    routes: INGEST_ROUTES,
    send: async words => sendAlertOrThrow({ topic: await getTopic(), title: 'JarvisOS', message: words, ntfyTitle: NTFY.ingestRefused, logKey: 'ingest-refusal' })
  }),
  // `approvalWaits` in /api/dashboard: the Now tab's approval waits (pageApprovalWaits).
  approvalWaits: now => pageApprovalWaits(now),
  approvalsAnswered: now => pageApprovalsAnswered(now),
  // Each ack and renewal (lib/acks.mjs, ackNotice; notify.mjs, sendAckPepper and
  // sendAckNtfy): #pepper gets the details, limited per alert key (the first at once,
  // later ones for the key in 10 minutes counted and sent with the next or at the
  // window's end); ntfy gets a fixed title in fixed words at low priority, at most one an hour across
  // every key and 12 a local day (lib/ack-notice-limit.mjs). Guarded by a source test
  // (test/ack-notice-limit.test.mjs): a merge must keep this line.
  onAckNotice: (notice, key) => ackNotices.notice(key, notice),
  // GET /api/loops and the dashboard's `loops` (lib/heal-runner.mjs and lib/heal-missed.mjs, view).
  loops: () => withLoopParts(heal.view(), [missed.view(), restartLoop.view()]),
  // GET /api/todos/archive says the archive's setting (null: off).
  archiveDays: archiveSettings.days,
  channelLine: () => channelLine?.() ?? null,
  // The restart loop read the commit once, at start; null where it couldn't, or without git-read.
  running: () => ({ commit: restartLoop.commit(), startedAt: STARTED_AT }),
  // `discordSwitch` in /api/dashboard: the Discord switch's watch's view (below).
  discordSwitch: () => discordSwitchView(),
  // `cardCount` in /api/dashboard: the last days' approval cards by kind, numbers only.
  cardCount: () => cardCount.view(),
  // `whatsLive` in /api/dashboard: the last look's answer, in memory.
  whatsLive: () => whatsLive.view()
});

// The chat (jarvis-os-chat-spec.md): on only when config has a `chat` block with the
// owner's `login` and the Host check enforces (lib/chat-routes.mjs, readChatConfig);
// anything less is a `config:` line and the chat stays off. Its store under data/chat
// (0700), the channel's Unix socket and the admin socket under ~/.local/state/jarvis-os
// (0700, sockets 0600; an override's folder is checked the same way, and a socket a
// live server answers on is never unlinked: lib/chat-listen.mjs), each with its own
// router; the page routes join the TCP router below, behind the Host check. Pairings,
// verdicts, a refused second channel and a takeover are logged and pushed like an alert;
// the last two at most once per kind per 10 minutes, with a count of those held back.
let chat = null;
// The Shortcut routes (lib/shortcut-routes.mjs): made with the chat, and only when
// config's `chat.shortcuts` is true. Null otherwise, and /api/shortcut/* is a 404.
let shortcuts = null;
let chatDevicesForFeed = null; // the Feed's reads take the chat's device cookie
let piPackFrom = null;          // what the pack for the Pi is made of: the paired devices and the push key
const RETIRE_PASS_MS = 5 * 60e3;
const retireReads = {};        // what "Discord: what is left" reads of the chat's parts, set with them
let chatStoreForFind = null;   // and Find reads the chat's messages
// Answers on a Needs you card (lib/answers.mjs): made with the chat, whose store keeps them.
let cardAnswers = null;
// What the lead found about a failure, on its card (lib/findings.mjs): made with the events.
let cardFindings = null;
// What a chat message is about, sent with Ask Jarvis (lib/refs.mjs): made with the chat.
let askRefs = null;
// An item In plain words (lib/plain-words.mjs): made with the chat, whose store keeps them.
let plainWords = null;
// The Shortcut keys, for the proactive check's expiry rule: set once they are loaded.
let shortcutKeysForProactive = null;
// The idle wake-up's reset on the owner's chat messages (board e10a01ed): the store's
// read of the last one, set with the chat; and what a new one asks of the check's
// timer, set once the passes run (an extra pass at the end of the settle).
let ownerChatForProactive = null;
let ownerWroteForProactive = () => {};
// Read aloud in the Mac's own voice (lib/chat-speech.mjs): set once it has started.
let speech = null;
// Not now on a Needs you card (lib/put-off.mjs; board f4d73848): which of the board's questions
// the owner put away, and until which morning. What a cut-short write left goes first.
const putOffFile = createSentStore(join(HERE, 'data', 'put-off.json'));
const stalePutOffTemps = await putOffFile.sweep();
if (stalePutOffTemps > 0) console.log(`put off: removed ${stalePutOffTemps} temp file${stalePutOffTemps === 1 ? '' : 's'} an interrupted write left`);
const putOff = createPutOff({ store: putOffFile, board: () => todos.readState() });
await putOff.load();
// When each question on the board was first seen (lib/ask-log.mjs; board f2de89a1): looked at
// every few minutes, and whenever a page asks what is new since the owner was last here.
const asksFile = createSentStore(join(HERE, 'data', 'asks-seen.json'));
await asksFile.sweep(); // what a cut-short write left
const askLog = createAskLog({ readBoard: () => readFile(TODOS_PATH, 'utf8'), store: asksFile, putOff: putOff.holds });
const lookAtAsks = () => { askLog.pass().catch(err => console.error(`asks seen: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
lookAtAsks();
setInterval(lookAtAsks, PROACTIVE_EVERY_MS).unref();
// Whether an iPhone or iPad is in use, for the lead's events alone (lib/here.mjs), from the marks of the
// pages' touches (frontRoutes, below). Guarded by a source test (test/here.test.mjs).
const here = createHere({ on: hereOn(config), tell: f => events?.back(f), cards: from => chatStoreForFind?.refusedCount(from, Date.now()) ?? null, asks: askLog.since });
// The taps of an approver device that were refused, by reason (lib/taps-refused.mjs): told to the lead and
// read with Heads up, never in /api/dashboard. Guarded by a source test (test/taps-refused.test.mjs).
const tapsRefused = createTapsRefused({ tell: async run => (events ? events.tapsRefused(run) : { status: 'off' }) });
// The words Listen reads on This morning (lib/morning-words.mjs), made when a page asks, from
// everything Needs you shows as it is then and whether today's brief came: what this server's
// other routes answer the page from, so the words never say all is well over a card on the
// page. The feed's reader and the drafts' are made further down, before the server listens.
const morning = createMorning({
  reads: {
    todos: () => todos.read(),
    putOff: () => putOff.holds,
    feed: () => feedReader.read(),
    panels: () => cache.snapshot(Date.now()),
    alerts: async () => { const at = Date.now(); return applyAcks([...localAlerts.view(at), ...buildAlerts(cache.snapshot(at), config, at)], await ackStore.read(at), at); },
    waits: () => { const at = Date.now(); return { approvals: pageApprovalWaits(at), sessions: needsYou.view(at).filter(w => w.kind !== 'permission' && w.rest !== true) }; },
    heals: () => withLoopParts(heal.view(), [missed.view(), restartLoop.view()]).proposals,
    drafts: () => reviewQueue.read()
  },
  jobNames: roster.jobs
});
const chatSettings = readChatConfig(config, hosts.mode);
for (const problem of chatSettings.problems) console.error(`config: ${problem}`);
const stateDir = join(homedir(), '.local', 'state', 'jarvis-os');
const speechCachePath = join(stateDir, 'speech-cache');
const channelSocketPath = process.env.JARVIS_OS_SOCKET || join(stateDir, 'channel.sock');
const adminSocketPath = process.env.JARVIS_OS_ADMIN_SOCKET || join(stateDir, 'admin.sock');
// The event socket (lib/event-socket.mjs) and the kill switch (lib/events.mjs).
const eventSocketPath = process.env.JARVIS_OS_EVENTS_SOCKET || join(stateDir, 'events.sock');
const eventsOffPath = join(stateDir, 'events-off');
const eventsOff = withShared(killSwitch(eventsOffPath, { name: 'events-off', onError: pageSwitch('no event is delivered to Jarvis') }), autonomyOff);
// The proactive check's kill file and the idle wake-up's own (their settings are read
// further down, where the check is made).
const proactiveOffPath = join(stateDir, 'proactive-off');
const idleOffPath = join(stateDir, 'idle-off');
const proactiveOff = withShared(killSwitch(proactiveOffPath, { name: 'proactive-off' }), autonomyOff);
const idleOff = withShared(killSwitch(idleOffPath, { name: 'idle-off' }), autonomyOff);
// Remind me (lib/reminders.mjs; board 54b42be4): read here, before the server listens, and sent
// once the chat's push is set up (below). Guarded by a source test (test/reminders.test.mjs).
const remindersFile = createReminderFile(join(HERE, 'data', 'reminders.json'));
await remindersFile.sweep();
let remindPush = null;
let remindTargets = () => [];
const reminders = createReminders({ store: remindersFile, board: () => todos.readState(), push: (body, opts) => remindPush(body, opts), targets: () => remindTargets(), killed: killSwitch(join(stateDir, REMINDERS_KILL_FILE), { name: REMINDERS_KILL_FILE }) });
await reminders.load();
// "Tell me when it's done" (lib/tell-when.mjs; NEXT §199): the bells he set on a run, a board item
// or the update, read here and told once the chat's push is set up. It only reads what the rest of
// this file keeps. Guarded by a source test (test/tell-when.test.mjs).
const bellsFile = createReminderFile(join(HERE, 'data', 'tell-when.json'), { maxBytes: BELLS_FILE_MAX_BYTES });
await bellsFile.sweep();
let bellPush = null;
let waitedPush = null; // for "Nothing waits a day unseen" (lib/waited.mjs), made further down
tellWhen = createTellWhen({
  store: bellsFile,
  board: () => todos.readState(),
  runs: () => runReads,
  liveRuns: () => cache.get('sessions', Date.now())?.data?.liveAgents?.runs ?? [],
  // The open cards, and the ones answered here whose command still runs, as the restart sheet reads them.
  waits: id => { const at = Date.now(); return cardHolds(id, [...pageApprovalWaits(at), ...pageApprovalsAnswered(at)]); },
  update: {
    offered: () => restartLoop.view().proposals.length > 0,
    going: () => restartLoop.going(),
    endSince: at => restartLoop.endSince(at),
    newSince: at => starts.since(at).n > 0
  },
  agents: roster.agents,
  push: (body, opts) => bellPush(body, opts),
  targets: () => remindTargets(),
  quiet: at => isQuiet(at)
});
await tellWhen.load();
// "Try it once" (lib/tried.mjs, NEXT §188): what he said of each new thing, on which kind of device.
// Guarded by a source test (test/tried.test.mjs).
const triedFile = createReminderFile(join(HERE, 'data', 'tried.json'), { maxBytes: TRIED_FILE_MAX_BYTES });
await triedFile.sweep();
const tried = createTried({ store: triedFile, live: { desks: () => Object.keys(roster.tagOwners).length > 0, ready: () => readyList?.isOn() === true }, tell: async fields => (events ? events.tried(fields) : { status: 'off' }) });
await tried.load();
// The question of the day (lib/story-question.mjs; board 4ecc6e0d): made with the chat, whose store
// keeps the answers, and only with config's `storyQuestion`; null is off. Guarded by a source test
// (test/story-question.test.mjs).
const storySettings = readStoryConfig(config);
for (const problem of storySettings.problems) console.error(`config: ${problem}`);
let storyQuestion = null;
let questionPush = null;
// Releases from the page (lib/release-run.mjs; NEXT §198): made with the chat, off until its
// Switches row is on.
let releaseRun = null;
// Switches (lib/switches.mjs; NEXT §189): the settings the owner changes from the page with
// Face ID. Config's values are only the defaults, read here and nowhere else; every use asks
// `switches.get(row)` at the time, so a change counts with no restart. The store is
// switches.json beside the sockets, and the Discord row is the Discord switch's own file.
// Guarded by a source test (test/switches.test.mjs).
const switchDefaults = { night: readReminderConfig(config).night, repush: repushSettings.on ? 'on' : 'off', story: 'on', front: 'off', release: readReleaseConfig(config).on ? 'on' : 'off', waited: 'on' };
let front = null; // which devices are in use (lib/front.mjs; NEXT §193), made only while push is on
// "Start Jarvis without Discord" (lib/start-switch.mjs): the file his start reads, by one path here and on
// the Discord card. Whether he is connected is what GET /api/health says; what is only not ready are the
// card's own sources, there once the chat is up. Guarded by a source test (test/start-switch.test.mjs).
const pluginSwitchPath = join(stateDir, PLUGIN_SWITCH_NAME);
const startSwitch = createStartSwitch({
  path: pluginSwitchPath, launchPath: join(stateDir, LAUNCH_NAME), channelPath: join(stateDir, CHANNEL_FLAG_NAME), approvalsPath: join(stateDir, APPROVALS_FLAG_NAME),
  hears: () => channelLine?.().connected === true, allows: () => approvals?.status().mode === 'on',
  reads: { backup: () => retireReads.backup?.(), iphones: () => retireReads.iphones?.(), feeds: () => readDiscordSwitch(DISCORD_SWITCH_PATH), drills: () => retireReads.drills?.(), proof: () => retireReads.proof?.() }
});
const switches = createSwitches({ path: join(stateDir, SWITCHES_FILE), discordPath: DISCORD_SWITCH_PATH, defaults: { ...switchDefaults, coming: 'on' }, own: { day: updatesDay.row, start: startSwitch.row }, available: { day: () => updatesDay.row.read().value === 'on' || restartLoop.dayMay() !== 'unready', coming: () => comingHand !== null, repush: () => repush !== null, story: () => storyQuestion !== null, release: () => releaseRun?.there() === true, [READY_LIST_ROW]: () => readyList !== null, front: () => front !== null } });
// "A tap is coming" (lib/coming.mjs; NEXT §203): what the ingest socket's route is told, one line at
// a time. Read here, before that socket listens; the chat sets up the rest (coming.begin, below). Its
// row in Switches turns off the notification alone. `comingHand` is a second createFront, so "is a
// device in his hand" can be asked with the front row off. Guarded by a source test (test/coming.test.mjs).
let comingHand = null;
const comingFile = createReminderFile(join(HERE, 'data', 'coming.json'), { maxBytes: COMING_FILE_MAX_BYTES });
await comingFile.sweep();
const coming = createComing({ store: comingFile, on: () => switches.get('coming') !== 'off', quiet: at => isQuiet(at) });
await coming.load();
// "Always something ready" (lib/ready.mjs; NEXT §207): the list of builds that are ready to start,
// told on the ingest socket's route. It lists, checks and tells; nothing here starts a run. Made at
// every start unless config's `ready` block turns it off, and on only while its row in Switches is,
// asked at each of its doors: else the route answers 503, the page shows nothing of it and the idle
// wake-up names nothing. Read here, before that socket listens; the chat sets up the rest
// (readyList.begin, below). Guarded by a source test (test/ready.test.mjs).
const readySettings = readReadyConfig(config);
for (const problem of readySettings.problems) console.error(`config: ${problem}`);
let readyList = null;
if (readySettings.on) {
  const readyFile = createReminderFile(join(HERE, 'data', 'ready.json'), { maxBytes: READY_FILE_MAX_BYTES });
  await readyFile.sweep();
  readyList = createReady({ store: readyFile, repos: () => toPushSettings.repos.map(r => r.name), board: async () => JSON.parse(await readFile(TODOS_PATH, 'utf8')), worktrees: readySettings.worktrees, designs: readySettings.designs, listOn: () => switches.get(READY_LIST_ROW) === 'on', on: () => switches.get('ready') !== 'off', quiet: at => isQuiet(at) });
  await readyList.load();
}
// "Jarvis owes you" (lib/owes.mjs): what the lead said he would tell the owner, written down on the
// ingest socket's route. Read here, before that socket listens; it asks the bells how a tie ended and
// tells the lead of a late one, never a device. Guarded by a source test (test/owes.test.mjs).
let owesOnline = () => false; // set with the chat
const owesFile = createReminderFile(join(HERE, 'data', 'owes.json'), { maxBytes: OWES_FILE_MAX_BYTES });
await owesFile.sweep();
const owes = createOwes({ store: owesFile, board: async () => (await todos.readState()).todos, ends: tellWhen, online: () => owesOnline(), tell: async fields => (events ? events.owesLate(fields) : { status: 'off' }) });
await owes.load();
setInterval(() => { owes.pass().catch(err => console.error(`owes: a look failed (${err?.code ?? err?.name ?? 'error'})`)); }, OWES_PASS_MS).unref();
// The question of the day as the page and its timer see it: null while its row says paused.
const storyNow = () => (storyQuestion !== null && switches.get('story') !== 'paused' ? storyQuestion : null);
// Set once the Discord switch's watch is made (below): a flip from the page is seen at once.
let lookAtDiscordSwitch = () => {};
// Run B, the bundle check (lib/bundle-due.mjs; board 2f194102). Its mode is the code
// constant BUNDLE_MODE, shipped as soak: nothing here sets it. It makes no event in soak
// and starts nothing in any mode. The stops: any of the four switches (each with
// autonomy-off joined in) reads as on; the names are for the log and the page.
const autonomyStops = () => [
  ['events-off', eventsOff], ['proactive-off', proactiveOff], ['idle-off', idleOff], ['heal-off', healOff], [AUTONOMY_KILL_FILE, autonomyOff]
].filter(([, sw]) => sw()).map(([name]) => name);
// Set once the chat has made them: the events module's bundle maker (handed out once),
// and the chat store's lookups.
let bundleMaker = null;
let bundleStore = null;
bundles = createBundleDue({
  ledger: createBundleLedger({ path: join(HERE, 'data', 'bundles.json') }),
  makeEvent: fields => (bundleMaker ? bundleMaker(fields) : { status: 'no-events' }),
  findEvent: id => bundleStore?.get(id) ?? null,
  // The newest stored messages, for the check a start owes (an event with no ledger line).
  recentEvents: () => (bundleStore ? bundleStore.list({ after: Math.max(0, bundleStore.seq - 100), limit: 100 }) : []),
  readBoard: async () => { const list = JSON.parse(await readFile(TODOS_PATH, 'utf8')); return Array.isArray(list) ? list : null; },
  usage: () => cache.snapshot(Date.now())?.usage ?? null,
  stops: autonomyStops,
  tokenState: () => boardAuth.status(),
  trippedPath: join(stateDir, TRIPPED_FILE)
});
// What the token's first read told (above, before this existed): the file removed or
// written while the server was down counts for the breaker like any other telling.
for (const what of boardTold) bundles.noteToken(what).catch(() => {});
// Who may say hello after a bye (lib/chat-verify.mjs): config's `chat.channelServer` and
// the lead's launcher's `launch.json`.
const channelServer = readChannelServer(config);
if (chatSettings.on) for (const problem of channelServer.problems) console.error(`config: ${problem}`);
const launchPath = join(stateDir, 'launch.json');
// The ingest's socket (lib/ingest-socket.mjs): every /api/ingest/* route, 0600 in the
// 0700 state folder, whether or not the chat is on. A problem keeps it off and says why.
// It is the board's socket too (board ed679e56): the board's read and write, by the
// token's socket rule (`boardAuth.checkSocket`, which only this handler asks), so the
// lead's write tool sends the token where no sandboxed command can connect. A refused
// write there is an event like one on the port. Guarded by a source test
// (test/board-socket.test.mjs).
const boardOnSocket = { todos, boardAuth, onBoardRefusal: kind => events?.board('write-refused', { reason: kind }) };
const ingestSocketPath = process.env.JARVIS_OS_INGEST_SOCKET || join(stateDir, 'ingest.sock');
await mkdir(stateDir, { recursive: true, mode: 0o700 });
await chmod(stateDir, 0o700);
// Tried at once and then every 10 s, four tries in all (startIngestSocket); not
// awaited, so a slow socket never holds the dashboard's start. Off after the last
// try: one alert to #pepper (fixed words; ntfy its fixed title), and while it stays off,
// the page's approvals are Deny-only (`ingestOk`, below). Once
// on, a close, an error or a removed or replaced socket file turns it off the same way,
// with its own alert words (INGEST_LOST_ALERT), once per run.
const ingestSocket = startIngestSocket({
  path: ingestSocketPath,
  handler: createIngestHandler({ ...boardOnSocket, cache, needsYou, onBlock, onExact, onMoved, onRoutine, onComing: value => coming.post(value), onReady: readyList === null ? null : value => readyList.post(value), readyOn: () => readyList?.isOn() === true, onOwes: value => owes.post(value), onLocalAlert, onLocalAlertClear, onProjectAlert, projectAgents: roster.agents }),
  onOff: async (_, words) => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message: words, ntfyTitle: NTFY.ingestOff })
});
ingestSocket.done.then(s => {
  if (s.on) console.log(`ingest: socket at ${ingestSocketPath}; the TCP port takes no ingest posts`);
});
// Whether the hooks' posts reach the server: Ultron's 4-M1, guarded by a source test
// (test/ingest-socket.test.mjs). `check()` lstats the socket file on each approval
// (its device and inode against the ones bound), so a lost socket is noticed, alerted
// and makes the page's approvals Deny-only. The socket is the only way in.
const ingestOk = () => ingestSocket.check();
// "Keep building until the reset" (lib/keep-building.mjs; NEXT §202): the owner's yes, with Face
// ID, that the lead's agent starts need no usage card over the weekly line until the week
// resets, 98% or 24 hours. Its row in Switches starts off, and while it is off no yes is
// offered or written. The file is read here whatever the row says and with the chat off too,
// every KEEP_PASS_MS and at every look of a page: one that is on and is not the yes this
// process gave is ended, and the owner paged. Only the route below (createKeepRoutes, in the
// chat's routes) calls `grant`. Guarded by a source test (test/keep-building-routes.test.mjs).
const keepLedger = createSentStore(join(HERE, 'data', 'keep-building.json'), { maxBytes: KEEP_LEDGER_MAX_BYTES });
await keepLedger.sweep();
// The feed file the alerts go to, read only when an earlier process may have said an end already.
const keepFeed = createFeedReader({ dir: readFeedConfig(config).dir, agents: ['pepper'] });
const keepBuilding = createKeepBuilding({
  path: join(stateDir, KEEP_FILE), ledger: keepLedger,
  enabled: () => switches.get(KEEP_ROW) === 'on',
  approver: id => (chatDevicesForFeed === null ? null : chatDevicesForFeed.list().some(d => d.id === id && !d.revokedAt && d.approver === true)),
  reading: () => history.recent(Date.now() - 2 * KEEP_FRESH_MS).reduce((a, r) => (a === null || r.t >= a.t ? r : a), null),
  sessions: () => cache.get('sessions', Date.now()),
  inFeed: async (line, since) => (await keepFeed.read()).posts.some(p => p.at >= since && p.text.trim() === oneLine(line)),
  feed: line => sendFeedAlert({ title: 'JarvisOS', message: oneLine(line) }),
  tell: async fields => (events ? events.keepBuilding(fields) : { status: 'off' }),
  push: async body => (limitPush ? limitPush(body) : null),
  page: async ({ message, ntfyTitle }) => sendAlertOrThrow({ topic: await getTopic(), title: 'JarvisOS', message, ntfyTitle, priority: 'high' }),
  log: line => console.log(oneLine(line))
});
await keepBuilding.load();
setInterval(() => { keepBuilding.pass().catch(err => console.error(`keep-building: a look failed (${err?.code ?? err?.name ?? 'error'})`)); }, KEEP_PASS_MS).unref();
let socketsReady = false;
if (chatSettings.on) {
  // The channel refuses a socket looser than 0600 in a folder looser than 0700; the
  // default folder is made so here, every start, and any folder is then checked.
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await chmod(stateDir, 0o700);
  const prepared = [];
  for (const path of [channelSocketPath, adminSocketPath]) prepared.push(await prepareSocketPath(path));
  for (const problem of prepared.flatMap(p => p.problems)) console.error(`chat: ${problem}; the chat stays off`);
  socketsReady = prepared.every(p => p.ok);
}
if (chatSettings.on && socketsReady) {
  const chatDir = join(HERE, 'data', 'chat');
  await mkdir(chatDir, { recursive: true, mode: 0o700 });
  await chmod(chatDir, 0o700);
  // Each chat event is one log line, and the alerted kinds push too: #pepper the words,
  // ntfy a fixed title in fixed words (it shows on a lock screen, L10; lib/ntfy-note.mjs). The words, the one-line guard
  // and the alerted kinds are in lib/chat-events.mjs; a refused channel or a takeover
  // pushes at most once per kind per 10 minutes (lib/chat-alert-limit.mjs).
  // A verdict's two halves go apart: #pepper each time, ntfy through its day budget
  // (lib/chat-events.mjs, VERDICT_NTFY_DAY_MAX; board a0c129c9).
  const chatEvents = createChatEventHandler({
    send: async (message, { covered = null } = {}) => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message, ntfyTitle: CHAT_NTFY_TITLE, covered }),
    sendPepper: message => sendFeedAlert({ title: 'JarvisOS', message }),
    sendNtfy: push => sendAckNtfy(push, { label: 'chat' })
  });
  const chatStore = createChatStore({ dir: chatDir, log: line => console.error(line) });
  const loaded = await chatStore.load();
  // The owner's chat messages start the idle wake-up's back-off again (board e10a01ed);
  // an event, a routine's post, the lead's own message, a verdict or a stop never does.
  ownerChatForProactive = after => chatStore.ownerChatAfter(after);
  chatStore.subscribe(e => { if (e?.type === 'message' && isOwnerChat(e.message)) ownerWroteForProactive(e.message.at); });
  // The lead's own chat message (not a routine's brief or digest) says he is answering:
  // the "Jarvis is not answering" alerts raised before it go (lib/local-alerts.mjs,
  // resolveDown; board 80bd2708).
  chatStore.subscribe(e => {
    const m = e?.type === 'message' ? e.message : null;
    if (m && m.from === 'jarvis' && m.kind === 'chat' && !isRoutineMessage(m)) localAlerts.resolveDown(m.at ?? Date.now(), 'the lead wrote in the chat');
  });
  console.log(`chat: ${loaded.messages} messages on file, seq ${loaded.seq}, epoch ${loaded.epoch}`);
  // The cards the last process had open (lib/chat-store.mjs, channelHello; board ee0bd552):
  // put back only if the same channel process says hello, then judged by the next pass.
  if (loaded.permissionsOnFile > 0) console.log(`chat: ${loaded.permissionsOnFile} open permission card${loaded.permissionsOnFile === 1 ? '' : 's'} on file from the last start, held until the channel says hello`);
  await chatStore.pruneAttachments();
  // Uploads never sent before the last stop: no message carries them, so after an
  // hour they go (lib/chat-store.mjs, pruneOrphans).
  const orphans = await chatStore.pruneOrphans();
  if (orphans) console.log(`chat: removed ${orphans} unsent upload${orphans === 1 ? '' : 's'} left from before the start`);
  // The routines' messages (the brief, the digest) go into this store; `routine-chat-off`
  // beside the sockets refuses them with no restart (lib/routine-chat.mjs).
  const routineOffPath = join(stateDir, 'routine-chat-off');
  const routineOff = killSwitch(routineOffPath, { name: 'routine-chat-off' });
  routineChat = createRoutineChat({ store: chatStore, killed: routineOff });
  console.log(`routine-chat: on${routineOff() ?' (the kill file is there: every post is refused)' : ''}; the brief and the digest post to the ingest socket`);
  // A revoked device takes the Shortcut keys it made with it (set below, once the
  // keys exist; lib/shortcut-keys.mjs, revokeMadeBy). One revoked while keys were off
  // is caught by the start's sweep there (sweepAtStart).
  let onDeviceRevoked = null;
  // The two pairing files' guard (lib/pair-files.mjs, board 087549a9): a file that is there
  // and can't be read as this server writes it, or one that is gone, closes pairing for
  // the run and pages, at high priority, by the way that needs no paired device (ntfy and
  // #pepper). Its note of which files were ever there is kept beside the sockets, outside
  // the data folder. Both stores get it; it judges once both have read (below).
  const pairGuard = createPairGuard({
    notePath: join(stateDir, SEEN_FILE),
    page: async (message, ntfyTitle) => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message, ntfyTitle, priority: 'high' })
  });
  // A dated copy of both files at each real change, beside the note (lib/pair-copies.mjs). Only
  // bin/pair-copies, at a terminal with this server stopped, puts one back.
  const pairCopies = createPairCopies({
    dir: join(stateDir, COPIES_DIR),
    pair: () => ({ devices: chatDevices.rows(), passkeys: stepUp.rows() }),
    problems: pairGuard.problems,
    page: async (message, ntfyTitle) => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message, ntfyTitle, priority: 'default' })
  });
  // Face ID for stops (lib/stepup.mjs): a device's passkey goes with its revoke or its approver mark.
  const stepUp = createStepUp({ path: join(chatDir, PASSKEYS_FILE), onEvent: event => chatEvents(event), closed: pairGuard.closed, onSaved: count => { pairGuard.seen(PASSKEYS_FILE, count); pairCopies.changed(); }, onRefused: (id, why) => { tapsRefused.refused({ id, approver: isPairedApprover(chatDevices.list(), id) }, why); } });
  const chatDevices = createDeviceStore({
    path: join(chatDir, DEVICES_FILE),
    closed: pairGuard.closed,
    onSaved: () => { pairGuard.seen(DEVICES_FILE); pairCopies.changed(); },
    onEvent: event => {
      const logged = chatEvents(event);
      // A revoke whose own write failed holds in memory alone: a copy still says it was made.
      if (event?.kind === 'revoked') pairCopies.changed();
      if (event?.kind === 'revoked') onDeviceRevoked?.(event.device, { deviceUnwritten: event.unwritten === true });
      deviceEvent(stepUp, event)?.catch(err => console.error(`stop: a device's passkey could not be removed (${err?.code ?? err?.name ?? 'error'})`));
      return logged;
    }
  });
  await chatDevices.load();
  // A passkey counts only for a device that is a paired approver as the files are read;
  // a row for any other is taken out of the file, unless the device list itself could
  // not be read, or the guard's note says a passkey counted before and none would be
  // left: this server takes the last one away only while it runs, so the rows stay as
  // found and the judgement below closes pairing (lib/stepup.mjs, load).
  const passkeys = await stepUp.load({ isApprover: id => isPairedApprover(chatDevices.list(), id), devicesRead: chatDevices.wasRead(), held: pairGuard.held });
  console.log(passkeyStartLine(passkeys, stepUp.fileState()));
  // Both files are read: what the start may conclude from them, and from how many
  // passkeys count. Until this line the guard is closed, and so are both stores.
  await pairGuard.judge({ [DEVICES_FILE]: chatDevices.fileState(), [PASSKEYS_FILE]: { ...stepUp.fileState(), count: passkeys.count } });
  // The pair as this start found it, if the newest copy is of another one (the first start with copies, an edit by hand).
  pairCopies.changed();
  // What the admin socket may only ask for (lib/machine-asks.mjs, board 14c24c04): the
  // approver mark and a Shortcut code wait for Face ID on an approver device, and so do
  // a passkey once any device holds one and the last holder's off or revoke (boards
  // 0a4fdfbb, 5cf02159). Guarded by a source test (test/machine-asks.test.mjs): both
  // admin routers, the page and the Face ID set-up routes get this one set.
  // The last refusal or taking back is kept in a file beside the devices, so a restart
  // inside its ten minutes does not turn it into "the server restarted" (Ultron's low on the ask hold, board 66782e2b).
  const namedEndPath = join(chatDir, 'last-named-end.json');
  const machineAsks = createMachineAsks({
    stepUp, devices: chatDevices, onEvent: chatEvents,
    named: await readNamedEnd(namedEndPath),
    saveNamed: end => writeNamedEnd(namedEndPath, end).catch(err => console.error(`machine-ask: the last refusal could not be kept (${err?.code ?? err?.name ?? 'error'}); a restart in the next 10 minutes forgets it`))
  });
  console.log(pairStartLine({ paired: chatDevices.list().filter(d => !d.revokedAt).length, holders: machineAsks.holders().length, problems: pairGuard.problems() }));
  chatDevicesForFeed = chatDevices;
  chatStoreForFind = chatStore;
  events = createEvents({ store: chatStore, ledgerPath: join(HERE, 'data', 'events.json'), killSwitchPath: eventsOffPath, killed: eventsOff, sources: eventsSettings.sources, triagePerDay: eventsSettings.triagePerDay, here: here.said });
  await events.load();
  // The bundle maker, taken here before anything else is handed the events module, so
  // no other holder can reach it (lib/events.mjs, takeBundleDue; Ultron's 12-16 L3).
  bundleMaker = events.takeBundleDue();
  bundleStore = chatStore;
  // What the board token's first read had to tell, from before there were events.
  flushBoardTold(boardTold, what => events.board(what));
  // A "goes down now" by a yes waits until the lead's channel has taken it (lib/restart-line.mjs).
  restartHooks.tell = createRestartTell({
    make: line => events.restart(line),
    told: id => ownLineTaken(chatStore.get(id)),
    cursor: () => chatStore.deliveredSeq,
    graceMs: TELL_GRACE_MS
  });
  // Each other holder of the events module gets only the call it uses (Ultron's 12-16 L3).
  const eventsFor = {
    channel: { deliverable: (m, at) => events.deliverable(m, at) },
    shortcuts: { presence: report => events.presence(report) },
    eventSocket: { post: body => events.post(body) }
  };
  console.log(`events: on${events.killed() ? ' (the kill switch is on: events are stored, never delivered)' : ''}, ${eventsSettings.sources.size} socket source${eventsSettings.sources.size === 1 ? '' : 's'} allowed`);
  // Blocks count from the lead's session, or from one the sessions panel can't name;
  // another agent's own run (`--agent`) is not the lead's prompt.
  const leadName = roster.agents[0]?.name ?? null;
  const approvalSettings = readApprovalsConfig(config);
  for (const problem of approvalSettings.problems) console.error(`config: ${problem}`);
  approvals = createApprovals({
    mode: approvalSettings.mode, patterns: approvalSettings.patterns, killPath: join(stateDir, 'approvals-off'), exists: killSwitch(join(stateDir, 'approvals-off'), { name: 'approvals-off' }), onEvent: chatEvents,
    bash: approvalSettings.bash, bashCommands: approvalSettings.bashCommands,
    writeFolders: approvalSettings.writeFolders, writeProtected: approvalSettings.writeProtected,
    isLead: id => { const who = sessionAgents.get(id) ?? null; return who === null || who === leadName; },
    // Exact-command reports count from the lead's session by name only.
    isLeadSession: id => leadName !== null && (sessionAgents.get(id) ?? null) === leadName,
    // "parity": Allow wherever the channel's relay offers it (lib/approvals.mjs, header).
    rules: approvalSettings.rules, hidden: approvalSettings.hidden,
    // Deny-only while the ingest socket is off and the TCP route closed (4-M1).
    ingestOk,
    // The open cards, so a kept exact-command report rechecks them at once and a
    // marked card is redrawn (Ultron's M1 and L1, 11-13). Guarded by a source test.
    cards: chatStore
  });
  // Whether the channel's relay lets an answer through, for what became of it (Ultron's L1 on
  // board 383b8656).
  chatStore.setRelayMode(() => approvals.channelRelay);
  // `assess`: a card put back after a restart gets the gate's reasons again (board ee0bd552).
  answeredElsewhere = createAnsweredElsewhere({ store: chatStore, isLeadSession: id => leadName !== null && (sessionAgents.get(id) ?? null) === leadName, assess: q => approvals.assess(q) });
  // The answers given here (lib/answered-here.mjs; board 383b8656). The wait is marked as the
  // channel takes the answer, before the call it lets go can restart this server.
  answeredHere = createAnsweredHere({
    store: chatStore,
    refsOf: id => answeredElsewhere.refsOf(id),
    isLead: id => LEAD_NAME !== null && (sessionAgents.get(id) ?? null) === LEAD_NAME,
    waitParts: () => ({ leadName: LEAD_NAME, pastOf: r => threadPast(threadsNow, r, endedNow.get(r.sessionId)) === true, typeOf: (sid, key) => threadsNow.get(sid)?.types.get(key) ?? null, rosterName: runName })
  });
  chatStore.setCardRun(p => answeredHere.runName(p));
  chatStore.subscribe(e => { if (e?.type === 'verdict-taken') needsYou.settle(Date.now()); else answeredHere.note(e); });
  // What each card is, in three lines on the card and one in its push (lib/card-line.mjs;
  // NEXT §187): a mark, never a guard. Whose it is comes from the chat's own wait for the
  // card, so not before the sessions pass that finds its threads; a subagent's kind from its
  // live row, when the card is exactly one run's. What goes on meanwhile comes from the
  // sessions panel, only while its count is whole. `ownLabel`: this server's own launchd
  // label, so a restart of it is named as one.
  const liveRunsNow = () => cache.get('sessions', Date.now())?.data?.liveAgents?.runs ?? [];
  const cardRunKind = p => {
    const subs = (answeredElsewhere?.refsOf(p.requestId) ?? []).filter(t => typeof t?.agent === 'string' && t.agent !== '');
    const row = subs.length === 1 ? runIdsNow.get(subs[0].sessionId)?.get(subs[0].agent) ?? null : null;
    return row === null ? null : liveRunsNow().find(r => r?.id === row)?.kind ?? null;
  };
  // Before that pass, who asked by the lead's own prompt hook, which wrote it down as the card
  // opened (lib/card-asker.mjs): for these lines only, and the transcripts' word ends it.
  const cardAsker = createCardAsker({
    dir: join(homedir(), '.local', 'state', 'jarvis', 'prompt-wait'), nameOf: runName, onChange: () => cardLines.refresh(),
    sessions: () => [...leadFilesNow].sort((a, b) => (b.writtenAt ?? 0) - (a.writtenAt ?? 0)).map(s => s.sessionId)
  });
  chatStore.subscribe(e => { if (e?.type === 'permission' && e.redraw !== true && e.request?.state === 'open' && e.request.restored !== true) cardAsker.look(e.request); });
  cardLines = createCardLines({
    store: chatStore, lead: LEAD_NAME,
    who: p => cardAsker.whose(p, answeredElsewhere?.refsOf(p.requestId) ?? null, whoNow(cardWaits([p], { threadsOf: id => answeredElsewhere?.refsOf(id) ?? null, leadName: LEAD_NAME, typeOf: (sid, key) => threadsNow.get(sid)?.types.get(key) ?? null, rosterName: runName })[0], { kindOf: () => cardRunKind(p) })),
    askerWait: p => cardAsker.pushWait(p),
    going: () => goingNow(cache.get('sessions', Date.now()), { mayHide: sessionsMayHideRun }),
    // What a card is called (NEXT §205): on unless config says `chat.cardNames: false`. An
    // agent is named only by its own roster key, to the letter. Each card's kind is counted
    // once, as it ends (lib/card-count.mjs).
    names: () => namesOn(config), home: homedir(),
    agentName: type => roster.agents.find(a => a.key === type)?.name ?? null,
    counted: (key, card) => { cardCount.note(key, card, roster.agents.map(a => a.name)); },
    exactMode: () => approvals.bashMode === 'exact' && approvals.serverMode() !== 'off',
    ownLabel: process.ppid === 1 ? process.env.XPC_SERVICE_NAME ?? null : null
  });
  // One log line as a card ends: its kind, whose it was and how long it waited, no text of it.
  chatStore.subscribe(e => { if (e?.type === 'permission-closed') cardLines.ended(e.request); });
  // While a card is open: once a sessions pass has found whose it is, it is drawn again
  // with that (a redraw: no second push).
  setInterval(() => { try { if (chatStore.openPermissions().length > 0) cardLines.refresh(); } catch { /* the next look */ } }, CARD_LINE_LOOK_MS).unref();
  // A card that refused itself ends its prompt's wait too (NEXT §180).
  chatStore.subscribe(e => { if (e?.type === 'refused-cards') needsYou.settle(Date.now()); });
  // Every 2 s while a card is open: the new bytes of the lead's transcripts, and a card
  // closes once every call of its tool in its window has its answer there.
  createCardWatch({
    store: chatStore,
    leads: () => leadFilesNow,
    seedFor: path => seedOf(transcriptCache.get(path)),
    known: path => transcriptCache.has(path),
    closeAnswered: ids => answeredElsewhere.closeAnswered(ids),
    // The threads the PermissionRequest hook says asked for a card's tool as it opened: a
    // card closes only once each shows a call of its own (board 71bdc8ad). None while the
    // live hooks post no PermissionRequest to needs-you (deploy/add-needs-you-matching.py
    // --apply, NEXT.md §28, not run yet).
    asking: c => needsYou.asksBetween(c.tool, ...askWindow(c)),
    // A link or a special file among the lead's session folders holds every card for as
    // long as it is there: told once it has stood five minutes, one alert a day at most,
    // #pepper the words and ntfy its fixed title (board d057ed73, Ultron's 12-05 L6).
    onHeld: createHoldAlert({ send: async words => sendAlertOrThrow({ topic: await getTopic(), title: 'JarvisOS', message: words, ntfyTitle: NTFY.cardWatch, priority: 'low', logKey: 'card-watch-hold' }) })
  }).start();
  approvals.killed();
  // `serverMode` is config and the kill file; `mode` also needs the channel's word, which comes with its hello.
  console.log(`chat: approvals ${approvals.configured}${approvals.serverMode() !== approvals.configured ? ' (the kill file holds them off)' : ''}; Bash ${approvalSettings.bash === 'exact' ? `by the hook's exact command (${approvalSettings.bashCommands.length} listed)` : 'Deny-only'}; ${approvalSettings.writeFolders.length} write folder${approvalSettings.writeFolders.length === 1 ? '' : 's'}, ${approvalSettings.writeProtected.length} protected place${approvalSettings.writeProtected.length === 1 ? '' : 's'} inside them`);
  // Parity says so in a line of its own: the line above then describes rules that are not applied.
  if (approvals.rules === 'parity') console.log(parityStartLine(approvals));
  // The accepted write folders, by name, so a start shows what the page may allow writes in.
  if (approvals.configured !== 'off') console.log(`chat: approvals write folders: ${approvalSettings.writeFolders.length ? approvalSettings.writeFolders.join(', ') : 'none'}`);
  // Whether a card that comes now, at night, comes to nobody (lib/night-card.mjs): then the channel may refuse it sooner.
  // (Before the chat routes are there, `chat` is null and the question throws: somebody may be here.)
  const nightCard = createNightCard({ devices: () => chatDevices.list(), lastStream: id => chat.lastStream(id), counted: () => countedDevices(), offered: () => chatStore.awayLimit !== null, log: line => console.log(line) });
  setInterval(() => nightCard.look(), 60e3).unref();
  // A message he sends in the middle of a turn of the lead's waits until it ends (lib/busy-hold.mjs), and
  // how each one arrived is counted (lib/handed-count.mjs), both by the lead's own session file.
  const handedCount = createHandedCount({ store: createReminderFile(join(HERE, 'data', 'handed-over.json'), { maxBytes: HANDED_FILE_MAX_BYTES }), look: () => busyHold.read(), log: line => console.log(oneLine(line)) });
  await handedCount.load();
  const busyHold = createBusyHold({
    reader: createTurnReader({ leads: () => leadFilesNow, endedAt: id => leadTurn.endedAt(id), watch: handedCount }),
    off: killSwitch(join(stateDir, BUSY_HOLD_KILL_FILE), { name: BUSY_HOLD_KILL_FILE }),
    // (Before the chat routes are there no page is known, so the shorter wait.)
    limit: () => (chat?.oldPageOpen() === false ? HOLD_MAX_MS : OLD_PAGE_MAX_MS),
    lately: t => chatStore.ownerDidSince(t), leadSaid: t => chatStore.leadSaidSince(t),
    sent: (m, how) => handedCount.sent(m, how), log: line => console.log(oneLine(line))
  });
  void busyHold.check();
  setInterval(() => void busyHold.check(), 60e3).unref();
  // A message of the lead's own is at most about a phone screen long (lib/one-screen.mjs). `kept`: the
  // channel's file of the replies it could not send while this server was down.
  const oneScreen = createOneScreen({
    chat: chatStore, off: killSwitch(join(stateDir, ONE_SCREEN_KILL_FILE), { name: ONE_SCREEN_KILL_FILE }),
    kept: createKept(join(homedir(), '.local', 'state', 'jarvis', SPOOL_FILE)),
    file: createReminderFile(join(HERE, 'data', 'one-screen.json'), { maxBytes: ONE_SCREEN_FILE_MAX_BYTES }), log: line => console.log(oneLine(line))
  });
  await oneScreen.load();
  const socketRouter = createSocketRouter({ store: chatStore, events: eventsFor.channel, approvals, bundles, busy: busyHold, oneScreen, onEvent: chatEvents, verifyRestart: createChannelVerifier({ channelServer: channelServer.path, launchPath }), verifyEveryHello: Boolean(channelServer.path), nobodyHere: nightCard.nobodyHere, standing: m => cardFindings?.standing(m) ?? null });
  channelLine = socketRouter.channelLine;
  // Web Push (lib/chat-push.mjs): on with config's `push.subject` and the VAPID key
  // in the Keychain; otherwise a `push:` line says why and the chat runs without it.
  const { vapid, problems: pushProblems } = await loadVapid({ config });
  for (const problem of pushProblems) console.error(`push: ${problem}`);
  // The public key, whole: every device's page gets it (GET /api/push/key), and the Pi is given it once, by hand.
  if (vapid) console.log(`push: notifications on, public key ${vapid.publicKey}`);
  piPackFrom = { devices: chatDevices, vapid };
  // The device that counts as reaching the owner: his phone's id alone, never the iPad's, which
  // at home would hold back the phone's ntfy (config's `push.countedDevices`). "1 of 2" is right.
  // Beside config's, the iPhone counted from its own page (lib/backup-routes.mjs).
  const counted = readCountedDevices(config);
  for (const problem of counted.problems) console.error(`config: ${problem}`);
  const countedDevices = () => [...counted.ids, ...chatDevices.countedIds()];
  if (vapid) {
    const targets = chatDevices.pushTargets();
    console.log(`push: ${targets.filter(t => countedDevices().includes(t.id)).length} of ${targets.length} devices with notifications on are counted (Count this iPhone, or push.countedDevices)`);
  }
  // An approval or chat push that reached a device starts (or moves) its re-send entry; an
  // approval reminder only moves one that exists (lib/repush.mjs). Null with the flag off.
  // `front`: a card goes to the device in use first, while the Switches' `front` row is on; the
  // devices that wait are in data/owed-pushes.json meanwhile, and are told at a start (sendOwed,
  // below). Guarded by a source test (test/front.test.mjs).
  if (vapid) front = createFront({ devices: chatDevices, lastStream: id => chat?.lastStream(id) ?? null, enabled: () => switches.get('front') === 'on', quiet: at => isQuiet(at) });
  const push = createPushService({ devices: chatDevices, store: chatStore, socket: socketRouter, lastStream: id => chat?.lastStream(id) ?? null, vapid, countedDevices, front, owedFile: createOwedFile(join(HERE, 'data', OWED_FILE)), quiet: at => isQuiet(at), cardWords: { body: () => cardLines.pushBody(), wait: p => cardLines.pushWait(p) }, chatWords: () => askLine({ store: chatStore, buttons: () => switches.get('choices') !== 'off' }), onEvent: chatEvents, onPushed: told => (told.kind === 'reminder' ? repush?.defer('approval', told.at) : repush?.note(told)) });
  // With `only`: a later try goes to the devices the first one missed, not to all again.
  limitPush = (body, opts) => push.limitWarning(body, opts);
  remindPush = (body, opts) => push.remind(body, opts);
  bellPush = (body, opts) => push.bell(body, opts);
  waitedPush = body => push.waited(body);
  questionPush = (body, opts) => push.question(body, opts);
  owesOnline = () => socketRouter.status().channelConnected === true;
  remindTargets = () => (push.on() ? chatDevices.pushTargets() : []);
  localAlertPush = (alert, opts) => push.localAlert(alert, opts);
  projectAlertPush = alert => push.projectAlert(alert);
  alertCopyPush = (ntfyTitle, opts) => push.alertCopy(ntfyTitle, opts);
  boardOffDevices = kind => (kind === 'changed' ? push.boardTokenChanged() : push.boardTokenOff());
  // "A tap is coming": a card that opens ends the line; the notification, and Not for an hour.
  chatStore.subscribe(e => { if (e?.type === 'permission' && e.redraw !== true && e.request?.state === 'open') coming.cardOpened(e.request.relayedAt).catch(() => {}); });
  if (vapid) comingHand = createFront({ devices: chatDevices, lastStream: id => chat?.lastStream(id) ?? null, enabled: () => switches.get('coming') !== 'off' });
  coming.begin({
    push: body => push.coming(body),
    targets: () => remindTargets(),
    inHand: () => comingHand !== null && comingHand.inUse().length > 0,
    say: ({ clientId, text, device, meta }) => chatStore.append({ from: 'jeff', kind: 'chat', text, device, clientId, state: 'queued', meta }),
    online: () => socketRouter.status().channelConnected === true
  });
  const comingPass = () => { coming.pass().catch(err => console.error(`coming: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
  setTimeout(() => { comingPass(); setInterval(comingPass, COMING_PASS_MS).unref(); }, COMING_FIRST_LOOK_MS).unref();
  // "Always something ready": a tap under Up next becomes his own message once its wait is over, and
  // the notification that few builds are ready. Nothing here starts a build.
  if (readyList !== null) {
    readyList.begin({
      say: ({ clientId, text, device, meta }) => chatStore.append({ from: 'jeff', kind: 'chat', text, device, clientId, state: 'queued', meta }),
      push: body => push.ready(body),
      targets: () => remindTargets(),
      online: () => socketRouter.status().channelConnected === true
    });
    const readyPass = () => { readyList.pass().catch(err => console.error(`ready: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
    setTimeout(() => { readyPass(); setInterval(readyPass, READY_PASS_MS).unref(); }, READY_FIRST_LOOK_MS).unref();
  }
  // Alerted at every start with approvals on, and at any start whose mode differs from
  // the last start's (kept in data/chat/approvals-mode.json), off included. After the push
  // service is made: with Discord switched off, the devices are how a change is told. One that
  // says what the last start's said stays in the Feed then (lib/approvals-mode-note.mjs). Not
  // awaited: a poster that hangs must not hold the sockets below shut (Ultron's 12-21 L2).
  // Guarded by a source test (test/alert-covered.test.mjs).
  const modePath = join(chatDir, 'approvals-mode.json');
  void tellApprovalsMode({
    approvals, settings: approvalSettings, tell: chatEvents,
    read: () => readFile(modePath, 'utf8'),
    write: text => writeFile(modePath, text, { mode: 0o600 })
  });
  // The re-sends themselves, made whenever push is on, and sending only while the Switches'
  // `repush` row is on (`enabled`, asked at every note and pass). The ledger is
  // data/repush.json (0600): read once here (never a link, a FIFO or a file past 64 KB:
  // lib/sent-store.mjs), so a restart goes on from the counts it had, and nothing restored
  // is re-sent in the first five minutes. Its pass runs in the approval reminders' own
  // timer, after their step (below), so a reminder due the same minute moves an entry
  // before the ledger looks at it. The kill file `repush-off` beside the sockets stops
  // every re-send at once, no restart.
  if (vapid) {
    const repushFile = createSentStore(join(HERE, 'data', 'repush.json'), { maxBytes: REPUSH_FILE_MAX_BYTES });
    const staleRepushTemps = await repushFile.sweep();
    if (staleRepushTemps > 0) console.log(`repush: removed ${staleRepushTemps} temp file${staleRepushTemps === 1 ? '' : 's'} an interrupted write left`);
    const ledger = createRepush({
      store: repushFile,
      kinds: switchDefaults.repush === 'on' ? repushSettings.kinds : REPUSH_KINDS,
      enabled: () => switches.get('repush') === 'on',
      send: (kind, opts) => reached.resent(kind, push.resend(kind, opts)),
      quiet: at => isQuiet(at),
      killed: killSwitch(join(stateDir, REPUSH_KILL_FILE), { name: REPUSH_KILL_FILE }),
      acknowledged: acknowledgedBy({
        devices: () => chatDevices.list().filter(d => !d.revokedAt),
        lastStream: id => chat?.lastStream(id) ?? null,
        openCards: () => chatStore.openPermissions().filter(p => !push.isShort(p)).length, // (a short night card rings once an hour at most: lib/chat-push.mjs)
        alertState: key => localAlerts.pushState(key)
      })
    });
    await ledger.load(Date.now());
    repush = ledger;
    console.log(`repush: ${switches.get('repush') === 'on' ? 'on' : 'off (its switch in Chat\'s settings turns it on, with no restart)'}; when on, a push no device has opened is sent again every ${REPUSH_EVERY_MS / 60e3} min, at most ${REPUSH_MAX} times`);
  } else if (switches.get('repush') === 'on') {
    console.log('repush: switched on, but push is off, so nothing is re-sent');
  }
  push.sendOwed();
  // Approval cards left waiting (lib/approval-wait.mjs; board e7427be1). A wait of the
  // lead's whose hooks name no tool takes the tool of the chat's newest open card relayed
  // in the two minutes before it (a label only). Each minute: a reminder to the paired
  // devices once a card has waited 10 minutes, then each 30, at most six, held in quiet
  // hours; data/approval-waits.json for the jarvis repo's answer watch; and an event to the
  // lead for a subagent's card that has waited 10 minutes.
  cardToolHint = (sid, now) => {
    if (LEAD_NAME === null || sessionAgents.get(sid) !== LEAD_NAME) return null;
    const card = chatStore.openPermissions().filter(p => now - p.relayedAt <= 2 * 60e3 && p.relayedAt <= now + 5e3).sort((a, b) => b.relayedAt - a.relayedAt)[0];
    return card ? toolLabel(card.tool) : null;
  };
  // The reminder sends the owner to the chat only while a card there can take the answer
  // (lib/approval-wait.mjs, cardTakesWait; board 88c1d4ec, Ultron's L4): an open card that
  // offers Allow, that a sessions pass put in the wait's session, for the named ask's own
  // tool and thread. The page's card ends before the wait does (its window, a restart it
  // didn't come back from).
  const hasCard = hasCardFor({ waitThread: key => needsYou.permissionThread(key, Date.now()), openCards: () => chatStore.openPermissions(), canAllow: p => approvals.view(p).canAllow, threadsOf: id => answeredElsewhere?.threadsOf(id) ?? null });
  // A subagent's card the chat keeps open is a wait whatever the hooks said (board
  // 3af59c93): the reminders, the answer watch's file and the idle wake-up's words.
  // A thread the latest pass shows past the card no longer counts (the card's threads
  // are found at its first pass, and kept).
  // A card relayed before the current channel session began is no wait: its process is
  // gone (board fab14fd3).
  // One answered here is still a wait while its answer has not reached the prompt, as far as
  // is known (untaken; board 383b8656).
  chatCardWaits = () => [...cardWaits(chatStore.closablePermissions(), { threadsOf: id => answeredElsewhere?.refsOf(id) ?? null, pastOf: r => threadPast(threadsNow, r) === true, leadName: LEAD_NAME, typeOf: (sid, key) => threadsNow.get(sid)?.types.get(key) ?? null, rosterName: runName, sessionAt: chatStore.permissionSessionAt }), ...answeredHere.untaken()];
  pageHasCard = hasCard;
  // A card he could allow now, by the chat's own list, so one counts from the moment it opens.
  restartHooks.openCard = () => chatStore.openPermissions().some(p => approvals.view(p).canAllow);
  alertCovered = waitsCovered({ waitThread: key => needsYou.permissionThread(key, Date.now()), openCards: () => chatStore.openPermissions(), canAllow: p => approvals.view(p).canAllow, threadsOf: id => answeredElsewhere?.threadsOf(id) ?? null, reachedSince: at => push.approvalReached(at), short: p => push.isShort(p) });
  // What quiet hours do to a reminder (the Switches' `night` row, asked at each reminder;
  // config's `approvalReminders.night` is its default; the 12-18 night):
  // 'hold' (the default) waits for 07:00, 'awake' goes while a push-taking device was seen
  // in the last 30 minutes, 'always' goes.
  const reminderSettings = readReminderConfig(config);
  for (const problem of reminderSettings.problems) console.error(`config: ${problem}`);
  console.log(`approval-wait: reminders in quiet hours: ${NIGHT_WORDS[switches.get('night')]} (its switch: ${switches.get('night')}; config's default: ${switchDefaults.night})`);
  const approvalReminders = createApprovalReminders({ short: id => push.shortCard(id), push: (body, about) => push.approvalReminder(body, about), quiet: at => isQuiet(at), hasCard, night: () => switches.get('night'), seenAt: ownerSeen({ devices: () => chatDevices.list(), lastStream: id => chat?.lastStream(id) ?? null }), discord: () => !discordFeedsOff() });
  // Whether a push for a wait's own card reached a counted device, for the file's `pushed`.
  const pushed = pushedFor({ cardLanded: id => push.cardLanded(id), reminded: id => approvalReminders.told(id) });
  const approvalWaitsFile = createSentStore(join(HERE, 'data', 'approval-waits.json'));
  const staleWaitTemps = await approvalWaitsFile.sweep();
  if (staleWaitTemps > 0) console.log(`approval-wait: removed ${staleWaitTemps} temp file${staleWaitTemps === 1 ? '' : 's'} an interrupted write left`);
  let waitFileSaid = false;
  // Which run a stuck card is, for the event to the lead (lib/approval-wait.mjs, stuckCards;
  // board 0f77afb8): the card's threads, less the ones past it or stopped, and the row id.
  const stuckParts = {
    refsOf: id => answeredElsewhere?.refsOf(id) ?? answeredHere?.refsOf(id) ?? null,
    pastOf: r => threadPast(threadsNow, r, endedNow.get(r.sessionId)) === true,
    rowOf: r => runIdsNow.get(r.sessionId)?.get(r.agent) ?? null,
    // What the card is by its exact command, for the event's own check (NEXT §187), without
    // the names of §205: the event knows the three kinds.
    kindOf: id => { const p = chatStore.openPermissions().find(q => q.requestId === id); return p ? cardLines.plainKindOf(p) : null; }
  };
  setInterval(async () => {
    const now = Date.now();
    // The cards that old are looked for again in the last pass's threads first, so the event
    // names no run while a second one may be it (board 66075dc2).
    answeredElsewhere?.searchAgain(now);
    const waits = approvalWaitsNow(now);
    // A subagent's card open 10 minutes is one event to the lead (lib/events.mjs, `cards`;
    // board 8057522c). Not awaited: a push that hangs below never holds it back, nor it the
    // push. Guarded by a source test (test/stuck-card-event.test.mjs).
    events.cards(stuckCards(waits, now, stuckParts)).catch(err => console.error(`events: the waiting cards' step failed (${err?.code ?? err?.name ?? 'error'})`));
    try { await approvalReminders.step(waits, now); } catch (err) { console.error(`approval-wait: the reminder step failed (${err?.code ?? err?.name ?? 'error'})`); }
    try { await approvalWaitsFile.write(fileView(waits, now, { hasCard, pushed })); waitFileSaid = false; } catch (err) {
      if (!waitFileSaid) console.error(`approval-wait: the answer watch's file could not be written (${err?.code ?? err?.name ?? 'error'})`);
      waitFileSaid = true;
    }
    // The re-sends' pass, after the reminders' (lib/repush.mjs; null with the flag off).
    if (repush) try { await repush.step(now); } catch (err) { console.error(`repush: the step failed (${err?.code ?? err?.name ?? 'error'})`); }
  }, 60e3).unref();
  const shortcutSettings = readShortcutsConfig(config);
  for (const problem of shortcutSettings.problems) console.error(`config: ${problem}`);
  // A HEIC photo, shared through a Shortcut or uploaded by a page whose browser can't read
  // one, is refused in words that say what to do unless config's `chat.shortcutHeic` is
  // "convert" and sips is there: then it is made a JPEG with macOS's own sips
  // (lib/heic-convert.mjs). One converter for both, so at most 2 run at once.
  const convertHeic = shortcutSettings.heic === 'convert' && existsSync(SIPS) ? createHeicConverter({ maxBytes: ATTACHMENT_MAX_BYTES }) : null;
  // Stop buttons (war room slice 2, lib/agent-stop.mjs): the rows come from the
  // sessions panel's latest pass, so a stop names only a run live this minute.
  const agentStop = createAgentStop({ stepUp, asks: machineAsks, socket: socketRouter, store: chatStore, onEvent: chatEvents, liveRuns: () => cache.get('sessions', Date.now())?.data?.liveAgents?.runs ?? [] });
  // Taps on a heal card (lib/heal-routes.mjs): an approver device, the page's Origin.
  const healTaps = createHealTaps({ loops: { missed, restart: restartLoop }, onEvent: chatEvents, log: line => console.log(oneLine(line)) });
  // Read aloud in the Mac's own voice (lib/chat-speech.mjs): off unless config has a
  // `chat.speech` block. The words are spoken here by macOS's `say` and the page plays
  // the audio; the file `speech-off` beside the sockets turns it off without a restart.
  // The module shares two files with the page (web/src/lib/orbit/speech.js and its
  // markdown.js), so it is loaded here, and only when config turns it on: a broken page
  // file then costs read aloud, never the server's start. Any problem leaves it off,
  // and the page reads in the device's own voice as before.
  const speechSettings = readSpeechConfig(config);
  for (const problem of speechSettings.problems) console.error(`config: ${problem}`);
  if (speechSettings.on && !existsSync(SAY)) console.error(`speech: ${SAY} is not there; read aloud on the Mac stays off`);
  else if (speechSettings.on) {
    const speechOffPath = join(stateDir, 'speech-off');
    try {
      const { createSpeech } = await import('./lib/chat-speech.mjs');
      const speechOff = killSwitch(speechOffPath, { name: 'speech-off' });
      const made = createSpeech({ store: chatStore, morning: morning.text, week: id => week.text(id), dir: speechCachePath, voice: speechSettings.voice, fallback: speechSettings.fallback, killed: speechOff });
      await made.start();
      speech = made;
      console.log(`speech: on, asked for ${speechSettings.voice}${speechOff() ?' (the kill file is there: the page reads in the device\'s own voice)' : ''}`);
    } catch (err) { console.error(`speech: could not be loaded or started (${err?.code ?? err?.name ?? 'error'}); read aloud on the Mac stays off`); }
  }
  // Restart Jarvis with Face ID (lib/jarvis-recover.mjs; board 98a30b15): off unless
  // config's `recover.enabled` is true; the file `recover-off` beside the sockets turns
  // it off with no restart. It runs one fixed program, the run sheet's jarvis-recover.
  const recoverSettings = readRecoverConfig(config);
  for (const problem of recoverSettings.problems) console.error(`config: ${problem}`);
  const recoverOffPath = join(stateDir, RECOVER_KILL_FILE);
  // `health`: what the health strip says of the lead now, for the sheet's words and the
  // ask's event; a run never waits on it (Ultron's Q1). The stop flag is read by the module.
  // `liveAgents`: the sessions panel the live agents pane, the Stop buttons and the idle
  // wake-up read; a restart stops the lead's runs in it, so the page and the POSTs say so
  // first (board d8f27c49).
  const recoverOff = killSwitch(recoverOffPath, { name: RECOVER_KILL_FILE });
  const recover = createRecover({ home: homedir(), dir: chatDir, stepUp, enabled: recoverSettings.on, killed: recoverOff, onEvent: chatEvents, health: () => leadHealth(cache.get('health'), leadName), liveAgents: () => cache.get('sessions', Date.now()), roster, approvalWaits: () => { const at = Date.now(); return [...pageApprovalWaits(at), ...pageApprovalsAnswered(at).map(a => ({ ...a, answered: true }))]; }, hold: () => releaseRun?.restartHold() ?? null });
  const recoverRuns = await recover.load();
  console.log(`recover: Restart Jarvis from the page is ${recoverSettings.on ? 'on' : recoverSettings.state === 'unset' ? 'off (no recover block in config)' : 'off'}${recoverOff() ? ` (the kill file ${RECOVER_KILL_FILE} is there: every restart is refused)` : ''}; ${recoverRuns} run${recoverRuns === 1 ? '' : 's'} in its ledger`);
  // The lead's own backup on ntfy, set up from the page (lib/backup-topic.mjs): his topic in
  // the login Keychain, never this server's own. Nothing is read from the Keychain here.
  const backupFile = createSentStore(join(HERE, 'data', 'backup-alerts.json'), { maxBytes: 4096 });
  await backupFile.sweep();
  const backupTopic = createBackupTopic({ file: backupFile, publish });
  await backupTopic.load();
  // A change of the iPhone that counts is one line in the Feed, by the way every #pepper line
  // takes: no ntfy, whose place the count decides.
  const backup = createBackupRoutes({ topic: backupTopic, stepUp, devices: chatDevices, configured: counted.ids, tell: line => sendFeedAlert({ title: 'JarvisOS', message: oneLine(line) }), log: line => console.log(oneLine(line)) });
  // "Check this iPhone" (lib/device-checks.mjs): a test notification to the device that asks, and
  // its result as one event for the lead.
  const deviceChecks = createDeviceChecks({ push: () => push, events: () => events, log: line => console.log(oneLine(line)) });
  // Switches (lib/switches-routes.mjs): a change takes Face ID on an approver device, and is one
  // Feed line. The Discord row's change is also the switch watch's event for the lead, asked for at
  // once; the other rows' event waits for a maker in lib/events.mjs (NEXT §189), so `event` makes
  // none here. Before the feeds leave Discord the page shows what is not ready: a proven test of
  // the backup alerts, and an iPhone that counts.
  const switchRoutes = createSwitchRoutes({
    switches, stepUp, devices: chatDevices, start: startSwitch,
    ready: async () => ({ backup: (await backupTopic.status()).provenAt !== null, counted: chatDevices.list().some(d => !d.revokedAt && countedDevices().includes(d.id)) }),
    tell: line => sendFeedAlert({ title: 'JarvisOS', message: oneLine(line) }),
    onDiscord: () => lookAtDiscordSwitch(),
    // No event for the lead yet. The keep-building row is looked at at once, so that switching
    // it off ends a yes then and not at the next pass (Ultron's 12-24 L4). With the release row on,
    // the script is asked for its card at once, not when a page next asks.
    event: async fields => { if (fields?.id === KEEP_ROW) keepBuilding.look(); if (fields?.id === 'release' && fields.value === 'on') releaseRun?.lookNow(); return { status: 'off' }; },
    log: line => console.log(oneLine(line))
  });
  // Fire drill (lib/drill.mjs; NEXT §191): on the owner's tap with Face ID this server goes
  // dark for eight minutes and comes back by itself. What it looks at before it does: an
  // approval card or a prompt open (the chat's cards and the waits both), what the page still
  // sends, the lead's channel and whether it took the notice, a restart of loop 3 under way,
  // and whether launchd started this process as its own job, since only launchd brings it
  // back. `busy`: a file write of this process in flight, as far as Node says, or a notification
  // that has not reached the push service yet; either gets two seconds. The ledger is
  // data/drill.json; the marker is beside the sockets. Guarded by a source test
  // (test/drill-gate.test.mjs): the drill gets what the first import found, and the routes
  // the chat's own Face ID and devices. Its optional test notification is the device check's
  // (chat-push.mjs, checkPush), with a mark that is no check's, so a tap on it opens Chat.
  const drillFile = createSentStore(join(HERE, 'data', 'drill.json'), { maxBytes: DRILL_FILE_MAX_BYTES });
  await drillFile.sweep();
  const drillOwnLabel = [...healSettings.targets.values()].find(t => t.kind === 'self')?.label ?? null;
  const drillChecks = {
    cards: () => Math.max(chatStore.openPermissions().length, approvalWaitsNow(Date.now()).length),
    sending: () => openWrites.count(),
    channel: () => socketRouter.status().channelConnected === true,
    delivered: seq => chatStore.deliveredSeq >= seq,
    runs: () => { const live = cache.get('sessions', Date.now())?.data?.liveAgents?.runs; return Array.isArray(live) ? live.length : null; },
    ready: async () => ({ backup: (await backupTopic.status()).provenAt !== null, counted: chatDevices.list().some(d => !d.revokedAt && countedDevices().includes(d.id)), discord: discordFeedsOff() === true }),
    release: () => releaseRun.mayRun(),
    restart: () => restartLoop.view().open.some(o => o.restarting === true || o.step === 'verifying'),
    // A landed change that waits for its restart: the drill's return would start it (Ultron's M1).
    update: () => restartLoop.landed(),
    lookUpdate: () => restartLoop.lookLanded(),
    launchd: () => process.ppid === 1 && drillOwnLabel !== null && process.env.XPC_SERVICE_NAME === drillOwnLabel,
    busy: () => push.sendingNow() || process.getActiveResourcesInfo().some(name => name === 'FSReqCallback' || name === 'FSReqPromise')
  };
  const drill = createDrill({ store: drillFile, markerPath: drillMarkerPath(), gate: drillGate, startedAt: STARTED_AT, checks: drillChecks, tell: fields => events.drill(fields), feed: line => sendFeedAlert({ title: 'JarvisOS', message: oneLine(line) }), push: id => push.checkPush(id, 'drill') });
  const drillsKept = await drill.load();
  // Updates let in for a night (NEXT §196). A restart that nobody taps for waits for every card and
  // prompt, as the drill does, for a drill, for a Restart Jarvis, for the lead to be there to hear
  // it (what GET /api/health says of his channel), and for a pairing or a Face ID check, which a
  // restart forgets; the yes counts only while the device that gave it is a paired approver.
  // Guarded by a source test (test/updates-routes.test.mjs).
  restartHooks.leadHears = () => socketRouter.channelLine().connected;
  restartHooks.timedHold = () => timedHoldOf({
    cards: () => drillChecks.cards(),
    drill: () => drill.busy(),
    recovering: () => recover.view().running !== null,
    hears: () => socketRouter.channelLine().connected,
    faceId: () => machineAsks.view() !== null || stepUp.waiting() || chatDevices.pairing()
  });
  restartHooks.approver = id => chatDevices.list().some(d => d.id === id && !d.revokedAt && d.approver === true);
  restartHooks.passkey = id => stepUp.has(id);
  const updatesRoutes = createUpdatesRoutes({ yes: updatesYes, offer: () => restartLoop.letInUntil(), stepUp, devices: chatDevices, day: updatesDay, feed: line => sendFeedAlert({ title: 'JarvisOS', message: oneLine(line) }), log: line => console.log(oneLine(line)) });
  console.log(`drill: fire drills are ${drillChecks.launchd() ? 'on' : 'off here (launchd did not start this process as its own job, so nothing would bring it back)'}; ${drillsKept.drills} in the ledger${drillsKept.back > 0 ? ', one just ended' : ''}`);
  setInterval(() => { drill.pass().catch(err => console.error(`drill: a look failed (${err?.code ?? err?.name ?? 'error'})`)); }, DRILL_PASS_MS).unref();
  const drillRoutes = createDrillRoutes({ drill, stepUp, devices: chatDevices, log: line => console.log(oneLine(line)) });
  // "Discord: what is left" (lib/retire.mjs, made below): the same answers as the parts' own pages
  // give. A drill ledger that is there and holds no list is one that can't be read.
  Object.assign(retireReads, {
    backup: () => backupTopic.status(),
    iphones: () => chatDevices.list().filter(d => !d.revokedAt && countedDevices().includes(d.id)).map(d => ({ name: d.name, push: d.push && push.on() })),
    drills: async () => { const list = drill.results(); return list.length > 0 || await ledgerPlain(drillFile, join(HERE, 'data', 'drill.json')) ? list : null; },
    channel: () => socketRouter.channelLine()
  });
  // Releases from the page (lib/release-run.mjs; NEXT §198): one tap with Face ID starts the
  // pinned release script for exactly the card shown. What must be quiet first is this server's
  // own list here and the script's in the card; while one runs, `running` holds Restart Jarvis
  // (recover's `hold`), a fire drill (drillChecks.release) and this server's own restart
  // (restartHooks.releasing). The ledger is data/release.json, a run's output under
  // data/release. Guarded by a source test (test/release-routes.test.mjs).
  for (const problem of readReleaseConfig(config).problems) console.error(`config: ${problem}`);
  const releaseFile = createSentStore(join(HERE, 'data', 'release.json'), { maxBytes: RELEASE_LEDGER_MAX_BYTES });
  await releaseFile.sweep();
  releaseRun = createRelease({
    home: homedir(), places: releasePlaces(homedir()), outDir: join(HERE, 'data', 'release'), store: releaseFile,
    enabled: () => switches.get('release') === 'on', killed: killSwitch(join(stateDir, RELEASE_KILL_FILE), { name: RELEASE_KILL_FILE }),
    checks: {
      runs: () => { const at = Date.now(); return runsGoing(cache.get('sessions', at), [...pageApprovalWaits(at), ...pageApprovalsAnswered(at)]); },
      cards: () => drillChecks.cards(), drill: () => drill.busy(), restart: () => restartLoop.going(), recover: () => recover.going()
    },
    restartedAt: () => recover.lastGoodAt(), tell: fields => events.releaseNews(fields), log: line => console.log(oneLine(line)),
    alert: async message => sendAlert({ topic: await getTopic(), title: 'JarvisOS', message, ntfyTitle: NTFY.release, priority: 'high' })
  });
  restartHooks.releasing = () => releaseRun.mayRun();
  const releasesKept = await releaseRun.load();
  console.log(`release: releases from the page are ${releaseRun.on() ? 'on' : releaseRun.there() ? 'off' : 'off (the pinned release folder has no bin/release)'}; ${releasesKept} in the ledger${releaseRun.running() ? '; one is running' : ''}`);
  setInterval(() => { releaseRun.pass().catch(err => console.error(`release: a look failed (${err?.code ?? err?.name ?? 'error'})`)); }, RELEASE_PASS_MS).unref();
  const releaseRoutes = createReleaseRoutes({ release: releaseRun, stepUp, devices: chatDevices, onEvent: chatEvents, log: line => console.log(oneLine(line)) });
  // Voice notes (lib/chat-voice.mjs; board 0b4ca0a2): off unless config has
  // `chat.voice`. A note the page records is transcribed here by Apple's on-device
  // engine, through the helper bin/build-voice-helper builds, under sandbox-exec; the
  // file `voice-off` beside the sockets turns it off with no restart, and so does a
  // helper that isn't built (the page then shows no microphone).
  const voiceSettings = readVoiceConfig(config);
  for (const problem of voiceSettings.problems) console.error(`config: ${problem}`);
  const voiceOffPath = join(stateDir, 'voice-off');
  const voiceOff = killSwitch(voiceOffPath, { name: 'voice-off' });
  const voice = voiceSettings.on ? createVoice({ words: voiceSettings.words, killed: voiceOff, log: line => console.log(oneLine(line)) }) : null;
  if (voice) console.log(`voice: notes are ${voice.available() ? 'on' : `on in config but can't run now (${voiceOff() ? 'the kill file voice-off is there' : `the helper is not built at ${HELPER}`})`}, ${voiceSettings.words.length} expected word${voiceSettings.words.length === 1 ? '' : 's'}`);
  // The model as this service's own runs see it (Jeff's first note, 2026-12-21: his
  // Terminal said installed, the run here said no model). Not awaited; it changes nothing.
  if (voice?.available()) voice.check().then(c => console.log(checkLine(c)), () => {});
  // An answer on a Needs you card (lib/answers.mjs; board 06cc2ce3): a chat message that
  // names a board item, taken only while the question still reads as its card showed it.
  // The board is read as it is at that moment; a queued answer waits for the lead's channel.
  cardAnswers = createAnswers({ store: chatStore, board: () => todos.readState(), archived: async () => (await todos.archived()).items, online: () => socketRouter.status().channelConnected === true });
  // What the lead found about a failed job or a service that is down (lib/findings.mjs; board
  // 72f95f18), and Go ahead on it: the alerts as this server would raise them at that moment.
  cardFindings = createFindings({
    store: chatStore, events: { known: key => events.known(key), killed: () => events.killed() },
    alerts: () => { const at = Date.now(); return buildAlerts(cache.snapshot(at), config, at); },
    names: () => ({ jobNames: roster.jobs, serviceNames, excludeKeys: eventsSettings.excludeKeys }),
    reads: (source, job, run) => subjectReads(cache.snapshot(Date.now()), source, job, run),
    online: () => socketRouter.status().channelConnected === true
  });
  // Ask Jarvis on a board item, a Feed post or a file (lib/refs.mjs, NEXT §173): looked up in
  // the board, the Feed and Files, the two of which are made further down.
  askRefs = createRefs({ board: () => todos.readState(), archived: async () => (await todos.archived()).items, feed: () => feedReader, papers: () => papers, tried });
  // An item In plain words (lib/plain-words.mjs, NEXT §176): asked and answered in the chat.
  plainWords = createPlainWords({ store: chatStore, copy: (id, shown) => askRefs.copy(id, shown), online: () => socketRouter.status().channelConnected === true });
  // The buttons under the lead's newest message when it lists choices (lib/chat-choices.mjs): a tap
  // waits its ten seconds here, and goes only while the row in Switches is on and the device is paired.
  const chatChoices = createChoices({ store: chatStore, on: () => switches.get('choices') !== 'off', paired: id => chatDevices.isActive(id), log: line => console.log(oneLine(line)) });
  if (storySettings.queue) {
    const storyFile = createReminderFile(join(HERE, 'data', 'story.json'), { maxBytes: STORY_FILE_MAX_BYTES });
    await storyFile.sweep();
    const made = createStoryQuestion({ file: storyFile, read: () => readQueue(storySettings.queue), chat: chatStore, push: (body, opts) => questionPush(body, opts), targets: () => remindTargets(), online: () => socketRouter.status().channelConnected === true });
    await made.load();
    storyQuestion = made;
    console.log('story question: on');
  }
  // Who may turn "Keep building until the reset" on (lib/keep-building-routes.mjs): the one caller of its `grant`.
  const keepRoutes = createKeepRoutes({ keep: keepBuilding, stepUp, devices: chatDevices, log: line => console.log(oneLine(line)) });
  chat = createChatRoutes({ store: chatStore, devices: chatDevices, socket: socketRouter, config, onEvent: chatEvents, push, approvals, cardLines, taps: tapsRefused, turn: leadTurn, answers: cardAnswers, findings: cardFindings, refs: askRefs, plain: plainWords, choices: chatChoices, story: storyQuestion && whileOn(storyQuestion, () => storyNow() !== null), release: releaseRoutes, backup, agentStop, deviceChecks, switches: switchRoutes, drill: drillRoutes, updates: updatesRoutes, machineAsks, keep: keepRoutes, shortcutKeys: shortcutSettings.on, speech, voice, healTaps, recover, convertHeic });
  // Updates by day wait for two things more (lib/heal-restart.mjs, dayHoldOf): a photo, a file or a
  // voice note that is still attached to a message he has not sent, and an answer inside its Undo.
  restartHooks.dayHold = () => dayHoldOf({ files: () => chat.uploadsWaiting() !== 0, undo: () => chatChoices.view().tap !== null || readyList?.undoRuns() === true });
  const listenUnix = async (path, handler, name) => {
    const s = createServer(async (req, res) => {
      try { await handler(req, res); } catch (err) { console.error(`chat ${name} failed`, err); if (!res.headersSent) res.writeHead(500); res.end(); }
    });
    await new Promise((resolve, reject) => s.listen(path, resolve).on('error', reject));
    await chmod(path, 0o600);
    console.log(`chat: ${name} socket at ${path}`);
    return s;
  };
  // Shortcut keys (docs/design/2026-11-12-jarvis-os-shortcuts.md): off unless config's
  // `chat.shortcuts` is true. A key sends one message as the owner, appended by the same
  // store call as the page's, or one presence event; it reads and approves nothing. The
  // kill file beside the sockets refuses every send at once, with no restart. Guarded
  // by a source test (test/shortcuts.test.mjs): the routes get the chat's own store,
  // devices, events and login.
  const adminRouter = createAdminRouter({ devices: chatDevices, onEvent: chatEvents, stepUp, asks: machineAsks });
  let adminHandler = adminRouter;
  if (shortcutSettings.on) {
    const shortcutsOffPath = join(stateDir, 'shortcuts-off');
    const shortcutsOff = killSwitch(shortcutsOffPath, { name: 'shortcuts-off' });
    const shortcutKeys = createShortcutKeys({ path: join(chatDir, 'shortcut-keys.json'), onEvent: chatEvents });
    // A keys file that can't be read, or can't be set aside when it is not a list of
    // keys, is never written over: Shortcut keys stay off for this run, and say why.
    let keyCount = null;
    try { keyCount = await shortcutKeys.load(); } catch (err) { console.error(`shortcuts: the keys file could not be read (${err?.code ?? err?.name ?? 'error'}); Shortcut keys stay off`); }
    if (keyCount !== null) {
      // Before any route takes a key: the keys a device made go with it even when it was
      // revoked while keys were off, or its row was taken out since (lib/shortcut-keys.mjs,
      // sweepAtStart; Ultron's 12-11 L4). Both files are read by now (the guard judged above).
      await sweepAtStart({ keys: shortcutKeys, devices: chatDevices });
      shortcutKeysForProactive = shortcutKeys;
      shortcuts = createShortcutRoutes({ keys: shortcutKeys, devices: chatDevices, store: chatStore, events: eventsFor.shortcuts, socket: socketRouter, login: chatSettings.login, onEvent: chatEvents, killed: shortcutsOff, convertHeic });
      const shortcutAdmin = createShortcutAdminRouter({ keys: shortcutKeys, killed: shortcutsOff, asks: machineAsks, onEvent: chatEvents });
      adminHandler = (req, res) => (shortcutAdmin.owns(new URL(req.url, 'http://unix').pathname) ? shortcutAdmin.handler(req, res) : adminRouter(req, res));
      // A device revoke whose own write failed (lib/chat-devices.mjs, revoke) still takes
      // its keys for the run; the next start's sweep would not, since the device is on
      // file as active, so their alerts say so (`deviceUnwritten`).
      onDeviceRevoked = (device, { deviceUnwritten = false } = {}) => {
        shortcutKeys.revokeMadeBy(device?.id, `the revoke of the device ${device?.name ?? '?'}`, { swept: !deviceUnwritten })
          .catch(err => console.error(`shortcuts: the keys a revoked device made could not be written as revoked (${err?.code ?? err?.name ?? 'error'}); they are revoked for this run only (each one alerted)${deviceUnwritten ? '' : ', and the next start\'s sweep revokes them again'}`));
      };
      console.log(`shortcuts: on, ${keyCount} key${keyCount === 1 ? '' : 's'} on file${shortcutsOff() ? ' (the kill file is there: every send is refused)' : ''}`);
      console.log(`shortcuts: a shared HEIC photo is ${convertHeic ? 'converted to JPEG here' : shortcutSettings.heic === 'convert' ? `refused (${SIPS} is not there)` : 'refused (chat.shortcutHeic is not "convert")'}`);
    }
  }
  await listenUnix(channelSocketPath, socketRouter.handler, 'channel');
  await listenUnix(adminSocketPath, adminHandler, 'admin');
  // The event socket is apart from the other two; a problem with its path keeps it
  // off and leaves the chat (and the notifier's events) running.
  const eventPrep = await prepareSocketPath(eventSocketPath);
  for (const problem of eventPrep.problems) console.error(`events: ${problem}; the event socket stays off`);
  if (eventPrep.ok) {
    await listenUnix(eventSocketPath, createEventSocketRouter({ events: eventsFor.eventSocket, sources: eventsSettings.sources }), 'event')
      .catch(err => console.error(`events: the event socket did not start (${err?.code ?? err?.message ?? err})`));
  }
}
// The pack for the Pi (lib/pi-pack.mjs; docs/readme/a-pack-for-the-pi.md): finished messages it can send to the
// owner's iPhone while this Mac is off. Only with config's `piPack.enabled` true is there a socket for it, one of its
// own; the TCP port has no route to it. Guarded by a source test (test/pi-pack.test.mjs).
const piPackSettings = readPiPackConfig(config);
for (const problem of piPackSettings.problems) console.error(`config: ${problem}`);
await startPiPack({ on: piPackSettings.on, from: piPackFrom, path: join(stateDir, PI_PACK_SOCKET), feed: message => sendFeedAlertOnce({ title: 'JarvisOS', message, logKey: 'pi-pack' }) });
// Read aloud did not start (no `chat.speech`, the chat off, or a problem above): the
// audio an earlier run cached goes, so turning it off leaves none of the lead's replies
// behind as speech (lib/chat-speech-config.mjs; only the cache's own files).
if (speech === null) {
  const cleared = await clearSpeechCache(speechCachePath).catch(() => null);
  if (cleared && (cleared.removed > 0 || cleared.left > 0)) console.log(`speech: off, so ${cleared.removed} cached audio file${cleared.removed === 1 ? '' : 's'} went${cleared.left > 0 ? `; ${cleared.left} other thing${cleared.left === 1 ? '' : 's'} in the cache folder stayed` : ''}`);
}
// The Feed (lib/feed.mjs, lib/feed-routes.mjs): what each agent posted to its Discord
// feed, read from the copies the lead's discord-post keeps, for the roster's agents
// only, the lead's brief and digest pinned. Read-only, on request, at most every 5 s;
// a paired device may read it (the chat's rule), so with the chat off nobody can.
const feedSettings = readFeedConfig(config);
for (const problem of feedSettings.problems) console.error(`config: ${problem}`);
// The same reader serves the Discord switch's feed check (below), so the two share its
// file cache and its 5 s spacing.
const feedReader = createFeedReader({ dir: feedSettings.dir, agents: roster.agents.map(a => a.key), lead: roster.agents[0]?.key ?? null });
postReader = feedReader;
const feedRoutes = createFeedRoutes({
  feed: feedReader,
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
// The post drafts that wait on the owner (lib/review-queue.mjs; board 73fbf9a2), read from
// another project's folder for Needs you: off without config's `reviewQueue` block, to a
// paired device only (the chat's rule), and never in /api/dashboard. Guarded by a source
// test (test/review-queue-routes.test.mjs).
const reviewQueueSettings = readReviewQueueConfig(config, roster.agents);
for (const problem of reviewQueueSettings.problems) console.error(`config: ${problem}`);
console.log(`review queue: ${reviewQueueSettings.dir ? 'on: waiting drafts show in Needs you, on paired devices only' : 'off'}`);
const reviewQueue = createReviewQueue({ dir: reviewQueueSettings.dir, reviewUrl: reviewQueueSettings.reviewUrl, owner: reviewQueueSettings.owner });
const reviewQueueRoutes = createReviewQueueRoutes({
  queue: reviewQueue,
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
// "Outside the setup" (lib/outside.mjs; docs/readme/outside-the-setup.md): what the projects outside
// JarvisOS say of themselves, one small file each in a folder of this server's, 0700 and beside the
// sockets. Made here at each start, and refused when it is a link, another user's or open to
// others. To a paired device only, never in /api/dashboard, and nothing else here reads it.
// Guarded by a source test (test/outside-routes.test.mjs).
const outsideDir = join(stateDir, OUTSIDE_DIR);
const outsideProblem = await prepareOutside(outsideDir);
console.log(`outside: ${outsideProblem === null ? 'on: projects may say how they are doing, on paired devices only' : `off: the folder ${outsideProblem}`}`);
const outside = createOutside({
  dir: outsideDir, tagOwners: roster.tagOwners, jobs: roster.jobs,
  labels: () => { const seen = cache.get('crons').data; return Array.isArray(seen) ? seen.map(c => c.label) : null; }
});
const outsideRoutes = createOutsideRoutes({ outside, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// Nothing waits a day unseen (lib/waited.mjs; NEXT §201): one notification a day, at most, when a
// post draft or a question has waited a full day; its row in Switches turns it off. It reads the
// review queue, the ask log, the answers and what he put off, and writes only its own file. Ids
// to a paired device only, never in /api/dashboard. Guarded by a source test (test/waited.test.mjs).
const waitedFile = createReminderFile(join(HERE, 'data', 'waited.json'), { maxBytes: WAITED_FILE_MAX_BYTES });
await waitedFile.sweep();
const waitedAnswered = async () => (cardAnswers === null ? [] : (await cardAnswers.list()).answers.map(a => a.item));
const waited = createWaited({ store: waitedFile, asks: () => askLog.open(), drafts: () => reviewQueue.read(), answered: waitedAnswered, holds: t => putOff.holds(t), on: () => switches.get('waited') !== 'off', push: body => waitedPush(body), targets: () => remindTargets() });
await waited.load();
const waitedRoutes = createWaitedRoutes({ waited, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// With the chat off no device can be told, so nothing looks.
if (chatSettings.on) {
  const waitedPass = () => { waited.pass().catch(err => console.error(`waited: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
  waitedPass();
  setInterval(waitedPass, WAITED_PASS_MS).unref();
}
// What gets opened (lib/used.mjs; NEXT §201): a fixed name and a number for each day, sent by a
// paired device's page and kept in a file of its own. Guarded by a source test (test/used.test.mjs).
const usedFile = createReminderFile(join(HERE, 'data', 'used.json'), { maxBytes: USED_FILE_MAX_BYTES });
await usedFile.sweep();
const used = createUsed({ store: usedFile });
await used.load();
const usedRoutes = createUsedRoutes({ used, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The plans, reports and notes the agents keep as files (lib/papers.mjs; board 7584596d), for
// the Feed tab's Files: only the folders config's `papers` block names, to a paired device
// only, and never in /api/dashboard. Guarded by a source test (test/papers.test.mjs).
const papersSettings = readPapersConfig(config);
for (const problem of papersSettings.problems) console.error(`config: ${problem}`);
console.log(`papers: ${papersSettings.folders.length ? `on: ${papersSettings.folders.map(f => f.name).join(', ')}, on paired devices only` : 'off'}`);
const papers = createPapers({ folders: papersSettings.folders });
const papersRoutes = createPapersRoutes({
  papers,
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
// What a chat message was about, for the line over it (lib/refs-routes.mjs, NEXT §173): to a
// paired device only, and never in /api/dashboard. Guarded by a source test (test/refs.test.mjs).
const refsRoutes = createRefsRoutes({ refs: () => askRefs, plain: () => plainWords, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// Find (lib/find.mjs; board 565d5fb5): one search over the board, the files above and the
// chat, to a paired device only, and never in /api/dashboard. It reads what those three
// already serve and keeps nothing. Guarded by a source test (test/find.test.mjs).
const findRoutes = createFindRoutes({
  find: createFind({
    board: () => todos.read(),
    archive: async () => (await todos.archived()).items,
    papers,
    chat: () => chatStoreForFind
  }),
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
// Which open asks the owner answered from their card (lib/answers-routes.mjs; board
// 06cc2ce3): to a paired device only, and never in /api/dashboard. The send is the chat's
// own. What he put off is read with them, and is set by its own route (lib/put-off-routes.mjs),
// under the same rule. Guarded by a source test (test/answers.test.mjs, test/put-off.test.mjs).
const answersRoutes = createAnswersRoutes({
  answers: () => cardAnswers,
  putOff,
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
const putOffRoutes = createPutOffRoutes({ putOff, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The owner's reminders on the board's items (lib/reminders-routes.mjs): the same rule, and never
// in /api/dashboard.
const remindersRoutes = createRemindersRoutes({ reminders, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The bells of "Tell me when it's done" (lib/tell-when-routes.mjs): the same rule, and never in /api/dashboard.
const tellWhenRoutes = createTellWhenRoutes({ tellWhen, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// Which of the page's things he has used to their end, on which kind of device (lib/proven.mjs): it sees
// the answers go out (`watch`, in `routes`), and a page says the rest. Guarded by a source test (test/proven.test.mjs).
const provenFile = createReminderFile(join(HERE, 'data', 'proven.json'), { maxBytes: PROVEN_FILE_MAX_BYTES });
await provenFile.sweep();
const proven = createProven({ store: provenFile, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
await proven.load();
const provenRoutes = createProvenRoutes({ proven, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// What he said of the new things to try (lib/tried-routes.mjs): the same rule, and never in /api/dashboard.
const triedRoutes = createTriedRoutes({ tried, used: proven.view, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// Which device is in use, told by its own page (lib/front-routes.mjs): the same rule, and never in /api/dashboard.
const frontRoutes = createFrontRoutes({ front: () => front, hand: () => comingHand, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null, here });
// The line that a tap is coming, and Not for an hour (lib/coming-routes.mjs): the same rule, and never in /api/dashboard.
const comingRoutes = createComingRoutes({ coming, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// What the lead owes the owner (lib/owes-routes.mjs): the same rule, read only, and never in /api/dashboard.
const owesRoutes = createOwesRoutes({ owes, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The list of builds that are ready, and the taps under Up next (lib/ready-routes.mjs): the same rule.
const readyRoutes = createReadyRoutes({ ready: readyList, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The question of the day (lib/story-routes.mjs): the same rule, and never in /api/dashboard.
const storyRoutes = createStoryRoutes({ story: () => storyNow(), devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// What the lead found about each failure (lib/findings-routes.mjs; board 72f95f18): the same
// rule, and never in /api/dashboard. Guarded by a source test (test/findings.test.mjs).
const findingsRoutes = createFindingsRoutes({
  findings: () => cardFindings,
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
// The words of This morning's Listen button (lib/morning-routes.mjs): the same rule, and never
// in /api/dashboard. Guarded by a source test (test/morning-words.test.mjs).
const morningRoutes = createMorningRoutes({
  morning,
  speech: () => speech?.info() ?? null,
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
// What happened since the owner was last here, as counts (lib/since.mjs, lib/since-routes.mjs;
// board f2de89a1): the same rule, and never in /api/dashboard. Guarded by a source test
// (test/since.test.mjs).
const since = createSince({
  reads: {
    panels: at => cache.snapshot(at),
    runs: () => finishedNow,
    live: starts.since,
    asks: askLog.since,
    alerts: async at => applyAcks([...localAlerts.view(at), ...buildAlerts(cache.snapshot(at), config, at)], await ackStore.read(at), at),
    told: sentStore.read,
    history: from => ({ ok: history.status().ok, readings: history.recent(from) })
  },
  startedAt: STARTED_AT
});
const sinceRoutes = createSinceRoutes({ since, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// What went without him today, and the standing words this server holds (lib/without.mjs): the same
// rule, read-only, and never in /api/dashboard. Guarded by a source test (test/without.test.mjs).
const landed = createLanded({ git: toPushSettings.gitRead ? createCheckoutReader({ gitRead: toPushSettings.gitRead, repo: join(HERE, '..') }) : null });
const without = createWithout({ ledger: healLedger, day: updatesDay, night: updatesYes, keep: keepBuilding, cards: () => chatStoreForFind, landed, back: starts.wentBack });
const withoutRoutes = createWithoutRoutes({ without, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The week in a minute, from Sunday at 6 PM to Monday's end (lib/week.mjs): the same rule, read-only, made
// when a page asks and never in /api/dashboard. Guarded by a source test (test/week.test.mjs).
const weekGit = toPushSettings.gitRead ? createCheckoutReader({ gitRead: toPushSettings.gitRead, repo: join(HERE, '..') }) : null;
const week = createWeek({
  starts,
  news: weekGit ? (from, to) => weekGit.news(from, to) : null,
  messages: () => chatStoreForFind?.newest(chatStoreForFind.size) ?? null,
  history: from => ({ ok: history.status().ok, readings: history.recent(from) }),
  tried: async () => (await tried.list()).rows
});
const weekRoutes = createWeekRoutes({ week, speech: () => speech?.info() ?? null, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The owner's dates for his Calendar app (lib/dates-routes.mjs): read as the board itself is, with no device's
// cookie, since that app has none. Guarded by a source test (test/dates-feed.test.mjs).
const datesRoutes = createDatesRoutes({ readBoard: () => readFile(TODOS_PATH, 'utf8') });
// Which approval notifications a device may clear (lib/card-notices.mjs). Guarded by a source test (test/card-notices.test.mjs).
const cardNoticeRoutes = createCardNoticeRoutes({ notices: createCardNotices({ store: () => chatStoreForFind, waits: approvalWaitsNow, line: () => channelLine?.() ?? null }), devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// What the owner's pages could not draw, as they report it (lib/page-broke.mjs): the same rule, read with
// Heads up and never in /api/dashboard. Guarded by a source test (test/page-broke.test.mjs).
const pageBrokeFile = createReminderFile(join(HERE, 'data', 'page-broke.json'), { maxBytes: PAGE_BROKE_FILE_MAX_BYTES });
await pageBrokeFile.sweep();
const pageBroke = createPageBroke({ store: pageBrokeFile, tell: async entry => (events ? events.pageBroke(entry) : { status: 'off' }) });
await pageBroke.load();
const pageBrokeRoutes = createPageBrokeRoutes({ broke: pageBroke, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
if (chatSettings.on) setInterval(() => { pageBroke.pass().catch(err => console.error(`page broke: a look failed (${err?.code ?? err?.name ?? 'error'})`)); }, PAGE_BROKE_PASS_MS).unref();
// Where the approval cards came from, one event a week to the lead (lib/card-week.mjs). Guarded by a source test (test/card-week.test.mjs).
const cardWeek = createCardWeek({ count: cardCount, tell: async fields => (events ? events.cardWeek(fields) : { status: 'off' }) });
if (chatSettings.on) setInterval(() => { cardWeek.pass().catch(err => console.error(`card week: a look failed (${err?.code ?? err?.name ?? 'error'})`)); }, CARD_WEEK_PASS_MS).unref();
// The page's board writes while the write token is on (boardAuth, above): the same rule.
boardPageWriter = deviceReadGuard({ devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// The chat's push is set up now, or is off (null): a token removal's devices half may go
// (lib/board-token-push.mjs), and a half that failed is tried again on this minute's pass.
boardOffPush.ready(boardOffDevices).catch(() => {});
setInterval(() => { boardOffPush.pass().catch(() => {}); }, 60 * 1000).unref();
// What is due, now (a reminder whose time passed while the server was down) and every 10 s. With
// the chat off no device can have set one or be told.
if (chatSettings.on) {
  const remindersPass = () => { reminders.pass().catch(err => console.error(`reminders: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
  remindersPass();
  setInterval(remindersPass, REMINDERS_PASS_MS).unref();
  // The same for what ended while the server was down, once its first look has read it.
  const bellsPass = () => { tellWhen.pass().catch(err => console.error(`tell-when: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
  bellsPass();
  setInterval(bellsPass, BELLS_PASS_MS).unref();
}
// His taps on the new things to try reach the lead as one event, a while after the last.
if (chatSettings.on) setInterval(() => { tried.pass().catch(err => console.error(`try it once: a look failed (${err?.code ?? err?.name ?? 'error'})`)); }, TRIED_PASS_MS).unref();
// Its one notification a day, at the time the owner picked.
if (storyQuestion) {
  const storyPass = () => { if (storyNow() === null) return; storyQuestion.pass().catch(err => console.error(`story question: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
  storyPass();
  setInterval(storyPass, STORY_PASS_MS).unref();
}
// The Discord switch's watch (lib/discord-switch-watch.mjs; board e5157761, Ultron's 12-15
// M7): started now that the chat's push is set up (or off), so a change told at start can
// reach the devices. Each change is told through sendAlertOrThrow (ntfy, the Discord feed,
// and the devices while the switch is on); the record is data/discord-switch.json.
// Since board bd50bcd2 each change is also one event to the lead (lib/events.mjs,
// `discord`, the only call of the events module the watch gets; none with the chat off),
// each pass checks the Feed's lines against the read (feedDisagrees), and the watch's
// view is the dashboard's `discordSwitch`.
// Guarded by a source test (test/discord-switch-watch.test.mjs).
const switchWatch = createSwitchWatch({
  read: discordFeedsOff.read,
  store: createSentStore(join(HERE, 'data', SWITCH_STATE_FILE)),
  alert: async kind => { await sendAlertOrThrow({ topic: await getTopic(), title: 'JarvisOS', message: SWITCH_WORDS[kind], ntfyTitle: kind === 'off' ? NTFY.discordOn : NTFY.discordOff, priority: 'high', logKey: 'discord-switch' }); return true; },
  event: (kind, fields) => (events ? events.discord(kind, fields) : { status: 'the events are off with the chat' }),
  feed: feedReader
});
discordSwitchView = () => switchWatch.view();
lookAtDiscordSwitch = () => { switchWatch.pass().catch(() => {}); };
switchWatch.start()
  .catch(err => console.error(`discord switch: the watch's start failed (${err?.code ?? err?.name ?? 'error'})`))
  .finally(() => { setInterval(() => { switchWatch.pass().catch(() => {}); }, SWITCH_WATCH_MS).unref(); });
// The proactive check (lib/proactive.mjs; docs/design/2026-11-18-proactive-check.md):
// every 5 minutes, no model and no network, over the board file, the crons and usage
// panels, the heal ledger and the Shortcut keys. A new hit wakes the lead with one event
// (lib/events.mjs, `proactive`); hits found from 23:00 to 07:00 wait for 07:00. Off
// unless config's `proactive.enabled` is true, and with the chat off no pass runs (no
// events path, no paired device: proactiveStart); the kill file `proactive-off` beside
// the sockets stops every pass with no restart. The board is read from its file, never
// through the board store, whose read can write (it seeds a missing board). Guarded by
// a source test (test/proactive-routes.test.mjs).
const proactiveSettings = readProactiveConfig(config);
for (const problem of proactiveSettings.problems) console.error(`config: ${problem}`);
// The kill files `proactive-off` and, for the idle wake-up alone, `idle-off`
// (docs/design/2026-11-19-dynamic-projection-idle-wake.md) are read through the switches
// made above, beside events-off.
// The bundle check reads its ledger before the first pass; a file it can't read trips
// its breaker, never the start.
await bundles.load().catch(err => console.error(`bundle: the ledger's load failed (${err?.code ?? err?.name ?? 'error'})`));
// "Used it all?" (lib/filled.mjs; NEXT §208): each pass's idle minutes, and the session ends from
// the usage history. With no pass running, or config's `filled.ledger` false, nothing is counted
// and the ends stand alone. Guarded by a source test (test/filled.test.mjs).
const filledSettings = readFilledConfig(config);
for (const problem of filledSettings.problems) console.error(`config: ${problem}`);
const filledCounts = filledSettings.ledger && proactiveSettings.on;
const filledFile = createReminderFile(join(HERE, 'data', 'filled.json'), { maxBytes: FILLED_FILE_MAX_BYTES });
if (filledCounts) await filledFile.sweep();
const filled = createFilled({ store: filledCounts ? filledFile : null, history: from => ({ ok: history.status().ok, readings: history.recent(from) }) });
await filled.load();
const filledRoutes = createFilledRoutes({ filled, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
// "Discord: what is left" (lib/retire.mjs; NEXT §210): each row read when the page asks, and nothing
// written but when Discord was first seen off and each agent first seen in the Feed. The board is read from its file, never through the
// store, whose read can write. Config's `retire.off` true takes it out. Guarded by a source test
// (test/retire.test.mjs).
const retireSettings = readRetireConfig(config);
for (const problem of retireSettings.problems) console.error(`config: ${problem}`);
let retire = null;
if (retireSettings.on) {
  const retirePath = join(HERE, 'data', 'retire.json');
  const retireFile = createSentStore(retirePath, { maxBytes: RETIRE_FILE_MAX_BYTES });
  await retireFile.sweep();
  Object.assign(retireReads, {
    feeds: () => readDiscordSwitch(DISCORD_SWITCH_PATH),
    feedsSince: () => { const v = discordSwitchView(); return v?.on === true ? v.since : null; },
    proof: () => reached.proof(retireReads.feedsSince()),
    feed: () => feedReader.read(),
    board: async () => JSON.parse(await readFile(TODOS_PATH, 'utf8')),
    archived: async () => (await todos.archived()).items,
    plugin: () => readPluginSwitch(pluginSwitchPath),
    launch: () => readLaunch(join(stateDir, LAUNCH_NAME))
  });
  retire = createRetire({ steps: retireSettings.steps, agents: roster.agents.map(a => ({ key: a.key, name: a.name })), reads: retireReads, store: retireFile, gone: () => fileGone(retirePath), log: line => console.log(oneLine(line)),
    count: reachedFile === null ? null : reached, saidMs: reachedFile === null ? RETIRE_DAY_MS : SAID_FOR_MS,
    tell: async fields => (events && !events.killed() && retireReads.channel?.()?.connected === true ? events.discord('counted', fields) : { status: 'away' }) });
  await retire.load();
  const retirePass = () => { retire.pass().catch(err => console.error(`retire: a look failed (${err?.code ?? err?.name ?? 'error'})`)); };
  retirePass();
  setInterval(retirePass, RETIRE_PASS_MS).unref();
}
const retireRoutes = createRetireRoutes({ retire, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });
const proactiveStore = createSentStore(join(HERE, 'data', 'proactive.json'));
const proactive = createProactive({
  settings: proactiveSettings,
  readBoard: () => readFile(TODOS_PATH, 'utf8'),
  putOff: putOff.holds,
  snapshot: () => cache.snapshot(Date.now()),
  healLines: () => healLedger.lines(),
  healTargetName: targetNamer(healSettings.targets, roster.jobs),
  shortcutKeys: () => shortcutKeysForProactive?.list() ?? null,
  store: proactiveStore,
  events: () => events,
  jobNames: roster.jobs,
  excludeKeys: eventsSettings.excludeKeys,
  killed: proactiveOff,
  idleKilled: idleOff,
  bundle: bundles,
  ownerChat: after => ownerChatForProactive?.(after) ?? null,
  repoHeads: () => toPush.heads(),
  onPass: readings => filled.pass(readings),
  // The builds of the ready list that could start, for the wake-up to name (NEXT §207).
  ready: () => readyList?.forEvent() ?? [],
  // The lead's approval cards: one on his own thread holds the wake-up, a subagent's is
  // said in it (board e7427be1).
  approvalWaits: () => approvalWaitsNow(Date.now()),
  // Only a run of the lead's own session answers an idle wake-up (board 6221fa3c).
  leadName: LEAD_NAME
});
// Whether another build can start, and when the lead last changed the order of the next ones
// (lib/build-room.mjs, lib/next-order.mjs; board 93133dbf), for the Now tab. View only: a
// failure here costs the page this part, never Heads up.
const nextOrder = createNextOrder({ readBoard: () => readFile(TODOS_PATH, 'utf8'), store: createSentStore(join(HERE, 'data', 'next-order.json')) });
const buildRoomNow = check => {
  try {
    const now = Date.now();
    const { sessions, usage } = cache.snapshot(now);
    return buildRoom({ sessions, usage, approvals: approvalWaitsNow(now), idle: check.status === 'on' || check.status === 'killed' ? check.idle : null, stopped: proactiveOff() || idleOff(), orderAt: nextOrder.at(), reminders: switches.get('night'), now });
  } catch (err) {
    console.error(`build room: not read (${err?.code ?? err?.name ?? 'error'})`);
    return null;
  }
};
const proactiveRoutes = createProactiveRoutes({
  view: () => { const check = proactive.view(); return { ...check, builds: buildRoomNow(check) }; },
  broke: pageBroke.view,
  taps: tapsRefused.view,
  devices: chatDevicesForFeed,
  login: chatSettings.on ? chatSettings.login : null
});
const proactiveStarted = proactiveStart({ settings: proactiveSettings, events: Boolean(events), devices: Boolean(chatDevicesForFeed), killFile: proactiveOff(), reviewers: roster.reviewers });
if (proactiveStarted.run) {
  const stale = await proactiveStore.sweep();
  if (stale > 0) console.log(`proactive: removed ${stale} temp file${stale === 1 ? '' : 's'} an interrupted write left`);
  // An extra pass when a reset of the idle back-off ends its wait (board e10a01ed): at
  // the end of the settle after the owner writes, or when a pass says so.
  const soon = createSoonPass({ run: () => runPass() });
  const runPass = () => { proactive.pass().then(r => soon.at(r?.idleNextAt)).catch(err => console.error(`proactive: the pass failed (${err?.message ?? err})`)); };
  // At 07:00 sharp too, so the night's held hits go then and not up to 5 minutes later.
  const atQuietEnd = () => { setTimeout(() => { runPass(); atQuietEnd(); }, nextQuietEnd(Date.now()) - Date.now()).unref(); };
  // The first pass waits for every collector's first run, so the panels it reads are filled.
  registry.whenFirstPass().then(() => {
    runPass();
    setInterval(runPass, PROACTIVE_EVERY_MS).unref();
    atQuietEnd();
    nextOrder.pass();
    setInterval(() => nextOrder.pass(), PROACTIVE_EVERY_MS).unref();
    ownerWroteForProactive = at => soon.at(at + IDLE.settleMs + 1000);
  });
}
console.log(proactiveStarted.line);
console.log(bundleStartLine({ mode: bundles.mode, stops: autonomyStops(), tripped: bundles.tripped(), proactive: proactiveStarted.run, events: Boolean(events) }));
const serveStatic = createStaticHandler(WEB_DIR);
const serveAvatar = createAvatarHandler({ dir: roster.avatarDir, keys: roster.agents.map(a => a.key) });

// A rejection nobody catches used to take the whole process down; launchd then
// restarted it with an empty cache, so every panel dropped to unavailable and
// usage stayed blank for up to five minutes. Log and keep serving.
process.on('unhandledRejection', err => {
  console.error('unhandled rejection (ignored, process kept alive)', err);
});

// The Host check comes first, before any route, API or page alike. Then the write
// token's: a request that carries one is refused here, whatever it asked for (tokenOnTcp).
const routes = withHostGuard(async (req, res) => {
  if (await tokenOnTcp(req, res)) return;
  proven.watch(req, res);
  if (shortcuts && shortcuts.owns(new URL(req.url, 'http://localhost').pathname)) return shortcuts.handler(req, res);
  if (chat && chat.owns(new URL(req.url, 'http://localhost').pathname)) return chat.handler(req, res);
  if (feedRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return feedRoutes.handler(req, res);
  if (reviewQueueRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return reviewQueueRoutes.handler(req, res);
  if (outsideRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return outsideRoutes.handler(req, res);
  if (waitedRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return waitedRoutes.handler(req, res);
  if (usedRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return usedRoutes.handler(req, res);
  if (filledRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return filledRoutes.handler(req, res);
  if (retireRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return retireRoutes.handler(req, res);
  if (papersRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return papersRoutes.handler(req, res);
  if (refsRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return refsRoutes.handler(req, res);
  if (findRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return findRoutes.handler(req, res);
  if (answersRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return answersRoutes.handler(req, res);
  if (putOffRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return putOffRoutes.handler(req, res);
  if (remindersRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return remindersRoutes.handler(req, res);
  if (tellWhenRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return tellWhenRoutes.handler(req, res);
  if (provenRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return provenRoutes.handler(req, res);
  if (triedRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return triedRoutes.handler(req, res);
  if (frontRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return frontRoutes.handler(req, res);
  if (comingRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return comingRoutes.handler(req, res);
  if (owesRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return owesRoutes.handler(req, res);
  if (readyRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return readyRoutes.handler(req, res);
  if (storyRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return storyRoutes.handler(req, res);
  if (findingsRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return findingsRoutes.handler(req, res);
  if (morningRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return morningRoutes.handler(req, res);
  if (sinceRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return sinceRoutes.handler(req, res);
  if (withoutRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return withoutRoutes.handler(req, res);
  if (weekRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return weekRoutes.handler(req, res);
  if (datesRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return datesRoutes.handler(req, res);
  if (cardNoticeRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return cardNoticeRoutes.handler(req, res);
  if (pageBrokeRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return pageBrokeRoutes.handler(req, res);
  if (proactiveRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return proactiveRoutes.handler(req, res);
  if (req.url.startsWith('/api/')) return api(req, res);
  if (req.url.startsWith('/avatars/')) return serveAvatar(req, res);
  return serveStatic(req, res);
}, allowedHostSet(PORT, hosts.names), {
  mode: hosts.mode,
  loopback: loopbackHostSet(PORT),
  // A loopback Host through a proxy, or a request through Funnel (board d057ed73, Ultron's
  // 12-05 L1 and L2): one alert a day for each header, three loopback headers a day in all,
  // #pepper the words and ntfy its fixed title (lib/tunnel-alert.mjs). Each kind and header
  // has its own "not sent" log line (`logKey`). Guarded by a source test
  // (test/host-guard.test.mjs).
  onProxied: createTunnelAlert({
    send: async (words, key) => sendAlertOrThrow({ topic: await getTopic(), title: 'JarvisOS', message: words, ntfyTitle: NTFY.tunnel, logKey: `tunnel:${key}` })
  })
});

const server = createServer(async (req, res) => {
  // A policy that runs nothing on every answer; the pages send their own (lib/static.mjs).
  setBaseHeaders(res);
  try {
    await routes(req, res);
  } catch (err) {
    console.error('request failed', req.method, req.url, err);
    if (res.headersSent) return res.end();
    res.writeHead(500, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ error: 'internal error' }));
  }
});

// The limit on receiving a whole request, set here and not left to Node's default:
// longer than a Shortcut form's own two minutes, so its answer always comes first.
server.requestTimeout = SERVER_REQUEST_TIMEOUT_MS;
openWrites.watch(server);

const selfCheck = () => new Promise((resolve, reject) => {
  const req = get({ host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 5000, agent: false }, res => {
    res.resume();
    resolve(res.statusCode === 200);
  });
  req.on('timeout', () => req.destroy(new Error('timed out')));
  req.on('error', reject);
});

// Exit, don't limp: launchd's KeepAlive restarts an exited process within
// seconds, which is the whole recovery. Exiting is also the only way the
// failure reaches the log at all — the deaf state on 2026-10-02 wrote nothing.
const watchdog = createWatchdog({
  probe: selfCheck,
  onDead: reason => {
    console.error(`watchdog: ${reason}; exiting so launchd restarts the service`);
    process.exit(1);
  }
});

server.on('close', () => {
  console.error('watchdog: HTTP listener closed; exiting so launchd restarts the service');
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  registry.startAll();
  setInterval(() => watchdog.tick(), 60 * 1000).unref();
  console.log(`control room on http://127.0.0.1:${PORT}`);
});
