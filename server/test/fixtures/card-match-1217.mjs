// The 2026-12-17 order of card uhwpj (board e7427be1; the fix is board 71bdc8ad), as
// offsets in ms from the moment the channel relayed the card (18:30:12.528Z). Times only:
// no command, id or text from the transcripts. Read off the lead's transcript and his
// review subagent's, and the service log, on 12-17. `leadCallWritten` is when his call's
// line reached the file, found from the timeless data-flow-records lines around it (it
// sits after the record of a response that began 27,980 ms after the relay, and before
// that of one at +30,822); the line itself is timestamped `leadCall`.
// Kept outside test/*.mjs so it is never run as a test file.
export const ORDER_1217 = Object.freeze({
  subEarlyCall: -19016,     // the subagent's Bash, answered before the relay
  subEarlyResult: -18301,
  leadPrevCall: -4720,      // the lead's previous Bash (a check), answered
  leadPrevResult: -3757,
  leadCall: -176,           // the card's own call, by its line's time
  subCall: 882,             // the subagent's Bash of another command
  subResult: 1602,          //   answered inside the card's window: what closed the card
  subRead: 3042,            // its next call, a Read
  leadCallWritten: 28000,   // the card's call line reaches the lead's transcript
  subLater: 28924,          // a later subagent Bash, answered 705 ms on
  leadResult: 1761631       // allowed in the Claude app: the call's result
});
