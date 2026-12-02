import { useCallback, useEffect, useMemo, useRef } from 'react';

const FLUSH_EVERY_MS = 20_000;

function send(lessonId, payload, keepalive = false) {
  try {
    fetch(`/api/lessons/${lessonId}/activity`, {
      method: 'POST',
      credentials: 'include',
      keepalive, // lets the last report finish even when the page/tab is closing
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {
    // tracking must never break the viewer
  }
}

/**
 * Reports a student's activity on one lesson to the server:
 *  - one "opened" event when the lesson is shown
 *  - accumulated seconds actually watched/read, flushed every 20s, on tab hide and on close
 *  - furthest position reached (video second / PDF page) and total length (video duration / page count)
 */
export function useLessonTracker(lessonId) {
  const pending = useRef({ seconds: 0, position: 0, duration: 0, dirty: false });

  const flush = useCallback(
    (keepalive = false) => {
      const p = pending.current;
      if (!lessonId || !p.dirty) return;
      send(lessonId, { seconds: Math.round(p.seconds), position: Math.floor(p.position), duration: Math.floor(p.duration) }, keepalive);
      p.seconds = 0;
      p.dirty = false;
    },
    [lessonId]
  );

  useEffect(() => {
    if (!lessonId) return undefined;
    pending.current = { seconds: 0, position: 0, duration: 0, dirty: false };
    send(lessonId, { opened: true });

    const timer = setInterval(() => flush(), FLUSH_EVERY_MS);
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush(true);
    };
    const onUnload = () => flush(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onUnload);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onUnload);
      flush(true);
    };
  }, [lessonId, flush]);

  const addSeconds = useCallback((s) => {
    pending.current.seconds += s;
    pending.current.dirty = true;
  }, []);

  const setProgress = useCallback((position, duration) => {
    const p = pending.current;
    if (position > p.position) {
      p.position = position;
      p.dirty = true;
    }
    if (duration > p.duration) {
      p.duration = duration;
      p.dirty = true;
    }
  }, []);

  // Stable identity so players can safely use it in effect dependencies
  return useMemo(() => ({ addSeconds, setProgress }), [addSeconds, setProgress]);
}
