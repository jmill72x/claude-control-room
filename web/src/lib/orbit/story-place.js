// Where the question of the day stands ("single pane" build 60).
//
// THE ONE SWITCH: true, and it is one row at the end of the Chat (story-row.js). False, and a build of
// the page, and it is the card in Needs you again (StoryQuestion.jsx). The server's STORY_TIMED
// (server/lib/story-question.mjs) is the opposite of this, and a server test holds the two apart: the
// card has a time and a notification, the row has neither.
export const STORY_IN_CHAT = true;
