import { pairStatus } from './chatApi.js';
import { pasteKeep } from './pasteKeep.js';
import { story } from './storyDesk.js';
import { createTakenOff } from '../lib/orbit/taken-off.js';

// The page's own: useChat.js looks when it finds itself unpaired, useUnseen.js tells it what it heard.
export const takenOff = createTakenOff({ ask: pairStatus, forget: () => { story.forget(); pasteKeep.forget(); } });
