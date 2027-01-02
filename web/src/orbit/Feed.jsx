// The Feed tab (Jarvis OS Phase 2): what each agent and job posted to its feed, newest
// first, a filter by agent, and the lead's newest morning brief and weekly digest
// pinned on top. Every text is remote-derived (web summaries, CBS notes): it goes
// through the chat's Markdown component, which builds only its own elements and
// shows each link's real destination, and a table through the Files' own (Papers.jsx). Nothing here sets HTML.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from './Avatar.jsx';
import Markdown from './Markdown.jsx';
import { Named } from './IdName.jsx';
import { Net, PostWritten } from './Net.jsx';
import { ago } from '../lib/orbit/page.js';
import { FeedSwitch, Names, Papers, Table } from './Papers.jsx';
import { cellNodes, postParts } from '../lib/orbit/papers.js';
import { numbersIn } from '../lib/orbit/id-names.js';
import { AskButton } from './AskAbout.jsx';
import { askPost, POST_GONE } from '../lib/orbit/ask-about.js';
import { stayAt } from '../lib/orbit/stay-at.js';
import { feedView, agentFor, bodyOf, isLong, dayLabel, whenLabel, emptyWords, droppedWords, discordMark, cutWords } from '../lib/orbit/feed.js';

// A post's text: the chat's Markdown, and its tables drawn as a file's are.
const PostText = memo(function PostText({ text }) {
  const parts = useMemo(() => postParts(text), [text]);
  const said = useMemo(() => ({ all: [...new Set(numbersIn(text).map(n => n.short))], flat: false, read: cellNodes }), [text]);
  const drawn = parts.map((p, i) => {
    if (p.type === 'table') return <Table key={i} part={p} />;
    if (p.type === 'code') return <pre key={i} className="o-md-pre"><code>{p.text}</code></pre>; // one too big to draw
    return <Markdown key={i} text={p.text} className="o-md o-feed-text" all={parts.length > 1 ? said.all : null} names />;
  });
  return drawn.length === 1 && parts[0].type === 'md' ? drawn : <Names.Provider value={said}><div className="o-feed-parts">{drawn}</div></Names.Provider>;
});

const Post = props => <Net kind="post" reset={props.post.text} fallback={<PostWritten post={props.post} />}><PostCard {...props} /></Net>;
function PostCard({ post, roster, now, open, onToggle, pinned = false }) {
  const agent = agentFor(post.agent, roster);
  const ask = askPost(post, agent.name);
  const body = bodyOf(post);
  const long = isLong(body);
  const folded = long && !open;
  const bodyId = `o-feed-body-${post.id}`;
  const mark = discordMark(post);
  return (
    <article id={`o-post-${post.id}`} className={`o-feed-card${pinned ? ' o-feed-pin' : ''}`} aria-label={`${pinned ? `${post.label}, ` : ''}${agent.name}, ${whenLabel(post.at, now)}`}>
      <header className="o-feed-head">
        <Avatar agent={agent} size={28} />
        <span className="o-feed-who">{agent.name}</span>
        {pinned && <span className="o-feed-kind">{post.label}</span>}
        {mark && <span className={`o-feed-discord o-feed-discord-${mark.tone}`}>{mark.words}</span>}
        <time className="o-feed-when" dateTime={new Date(post.at).toISOString()}>{whenLabel(post.at, now)}</time>
        {ask && <AskButton about={ask} className="o-ask-post" short name="Ask Jarvis about this post" />}
      </header>
      {post.title && <h3 className="o-feed-title"><Named text={post.title} /></h3>}
      {body && (
        <div id={bodyId} className={`o-feed-body${folded ? ' o-feed-folded' : ''}`}>
          <PostText text={body} />
        </div>
      )}
      {(long || post.truncated) && (
        <div className="o-feed-foot">
          {long && <button type="button" className="o-cbtn o-cbtn-small" aria-expanded={!folded} aria-controls={bodyId} onClick={onToggle}>{folded ? 'Show all' : 'Show less'}</button>}
          {post.truncated && <span className="o-chat-sub">{cutWords(post)}</span>}
        </div>
      )}
    </article>
  );
}

// Posts, or the Files (Papers.jsx) at #feed/files: `files` and `paper` (an open file's id)
// are the address's.
export function FeedTab({ files, paper, papers, folder, setFolder, onResults, ...posts }) {
  return files ? <Papers papers={papers} id={paper} now={posts.now} folder={folder} setFolder={setFolder} onResults={onResults} /> : <Posts papers={papers} {...posts} />;
}

// Opened at one post (`at`, its id, from a chat message's line or a tapped alert): with every agent shown,
// the post unfolded, its top under the pinned tabs and focused. Then `onAt` gives the address back. An alert
// can be quicker than the Feed here, so a post that isn't among the ones shown is asked for at once, and every
// POST_RETRY_MS until an answer comes. It is said to be gone only by a read that was begun after the tap.
const POST_RETRY_MS = 2500;
function usePostAt({ at, onAt, feed, open, filter, setFilter, setOpen }) {
  const asked = useRef({ at: null, when: 0 });
  if (asked.current.at !== at) asked.current = { at, when: Date.now() };
  const all = feed.feed ? [...(feed.feed.posts ?? []), feed.feed.pinned?.brief, feed.feed.pinned?.digest] : [];
  const here = at !== null && all.some(p => p?.id === at);
  const gone = at !== null && !here && feed.askedAt !== null && feed.askedAt >= asked.current.when;
  const wanted = at !== null && !here && !gone && feed.phase !== 'unpaired' && feed.phase !== 'forbidden';
  const { reload } = feed;
  useEffect(() => {
    if (!wanted) return undefined;
    reload();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, POST_RETRY_MS);
    return () => clearInterval(timer);
  }, [wanted, at, reload]);
  useEffect(() => { if (here) { setFilter(null); setOpen(was => new Set(was).add(at)); } }, [here, at, setFilter, setOpen]);
  const stay = useRef(null);
  useEffect(() => () => stay.current?.(), []);
  const ready = here && filter === null && open.has(at);
  useLayoutEffect(() => {
    const el = ready ? document.getElementById(`o-post-${at}`) : null;
    if (!el) return;
    stay.current?.();
    stay.current = stayAt(el);
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
    onAt?.();
  }, [ready, at, onAt, feed.phase]);
  return gone;
}

function Posts({ feed, papers, now, roster, filter, setFilter, at = null, onAt = null }) {
  const [open, setOpen] = useState(() => new Set());
  const gone = usePostAt({ at, onAt, feed, open, filter, setFilter, setOpen });
  const toggle = id => setOpen(was => { const next = new Set(was); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  if (feed.phase === 'loading' && !feed.feed) return <div className="o-wrap o-chat o-chat-note" role="status">Loading the feeds…</div>;
  if (feed.phase === 'unpaired') {
    return (
      <div className="o-wrap o-chat o-chat-note">
        <p>The feeds open on a paired device. Pair this one in the Chat tab, then come back.</p>
        <a className="o-cbtn" href="#chat">Go to Chat</a>
      </div>
    );
  }
  if (feed.phase === 'forbidden') return <div className="o-wrap o-chat o-chat-note">The feeds are readable only as the owner, through the tailnet.</div>;
  if (feed.phase === 'error' && !feed.feed) {
    return (
      <div className="o-wrap o-chat o-chat-note">
        <p>Couldn't load the feeds: {feed.problem ?? 'unknown problem'}.</p>
        <button type="button" className="o-cbtn" onClick={feed.reload}>Try again</button>
      </div>
    );
  }

  const view = feedView(feed.feed, { filter, roster });
  let lastDay = null;
  return (
    <div className="o-chat o-feed">
      <div className="o-feed-wrap">
        <div className="o-feed-bar">
          <h2 className="o-chat-h2">Feed</h2>
          <span className="o-chat-sub" role="status">
            {feed.phase === 'error' ? `Not updated: ${feed.problem ?? 'unknown problem'}` : feed.loadedAt ? `Updated ${ago(now - feed.loadedAt)}` : ''}
          </span>
          <FeedSwitch files={false} papers={papers} />
        </div>
        <div className="o-feed-filters" role="group" aria-label="Show posts from">
          {view.filters.map(f => (
            <button key={f.key ?? '*'} type="button" className="o-feed-filter" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.name} <span className="o-feed-count">{f.count}</span>
            </button>
          ))}
        </div>
        {gone && <p className="o-feed-empty" role="status">{POST_GONE}</p>}
        {view.pins.length > 0 && (
          <section className="o-feed-pins" aria-label="Pinned">
            {view.pins.map(x => <Post key={`pin-${x.id}`} post={x} roster={roster} now={now} pinned open={open.has(x.id)} onToggle={() => toggle(x.id)} />)}
          </section>
        )}
        {view.posts.length === 0 && view.pins.length === 0 && <p className="o-feed-empty">{emptyWords(feed.feed?.status)}</p>}
        {view.posts.length > 0 && (
          <ol className="o-feed-list" aria-label="Posts, newest first">
            {view.posts.map(x => {
              const day = dayLabel(x.at, now);
              const showDay = day !== lastDay;
              lastDay = day;
              return (
                <li key={x.id}>
                  {showDay && <div className="o-chat-day"><span>{day}</span></div>}
                  <Post post={x} roster={roster} now={now} open={open.has(x.id)} onToggle={() => toggle(x.id)} />
                </li>
              );
            })}
          </ol>
        )}
        {filter === null && droppedWords(feed.feed?.dropped) && <p className="o-feed-empty">{droppedWords(feed.feed.dropped)}</p>}
      </div>
    </div>
  );
}
