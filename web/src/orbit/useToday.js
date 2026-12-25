import { createContext, useContext, useMemo } from 'react';
import { threeView } from '../lib/orbit/today-three.js';
import { tried } from './faults.js';

// The things for today (lib/orbit/today-three.js), made once in OrbitApp and drawn in two places:
// the brief in Chat and This morning. A context, so neither tab hands it down.
const TodayContext = createContext(null);
export const TodayProvider = TodayContext.Provider;
export const useToday = () => useContext(TodayContext);

const MINUTE = 60 * 1000;

// { view, now, onAnswer }: `view` is null on a tab that shows none, and on a device that can't answer.
// It is worked out again for a new board, a new answer and each minute, not each second.
export function useThree({ on, board, answers, reminders, roster, since, now, onAnswer }) {
  const minute = Math.floor(now / MINUTE) * MINUTE;
  const { todos, loaded, error, readAt } = board;
  const view = useMemo(
    () => (on ? tried('today', () => threeView({ board: { todos, loaded, error, readAt }, answers, reminders, roster, since, now: minute }), null) : null),
    [on, todos, loaded, error, readAt, answers, reminders, roster, since, minute]
  );
  return { view, now: minute, onAnswer };
}
