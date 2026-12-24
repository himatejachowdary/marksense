import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from './ui.jsx';
import { api, apart, liveLine } from './api.js';
import { useUser } from './session.jsx';
import { TOLD } from './popup.jsx';

/**
 * Keeps one open line to the server while somebody is signed in. The server says "something changed" and every
 * useLoad() on the page asks again, so results, tests and announcements appear without a refresh. The line goes
 * to Firebase Realtime Database when that is set up, and to our own server otherwise. If the line cannot be
 * opened (some hosts do not allow it), the page simply looks again every 20 seconds.
 */
export function LiveUpdates({ quiet }) {
  const toast = useToast();
  const go = useNavigate(),
    student = useUser().role === 'student';
  const now = useRef({});
  now.current = { quiet, toast, go };
  useEffect(() => {
    let line,
      again,
      sleep,
      missed = false,
      far = false;
    const tell = (m) => window.dispatchEvent(new CustomEvent('live', { detail: m }));
    const hear = (m) => {
      // This session may be over. The server decides: if it still knows this device, the line only has a new address.
      if (m.kind === 'ended') {
        api('/auth/me').then(open, (e) => {
          if (e.status === 401) window.dispatchEvent(new CustomEvent('session-ended', { detail: e.need }));
        });
        return;
      }
      const { quiet: hush, toast: say, go: to } = now.current;
      tell(m);
      if (m.title && m.kind !== 'paper' && !hush && !(student && TOLD.test(m.text)))
        say({
          text: (
            <>
              <b>{m.title}</b> {m.text}
            </>
          ),
          label: m.url && 'Open',
          act: () => to(m.url),
        });
    };
    const later = () => {
      clearTimeout(again);
      again = setTimeout(() => {
        if (!document.hidden) {
          tell({ kind: 'refresh' });
          open();
        }
      }, 20_000);
    };
    // Firebase first repeats the last note, which this page may know already. Its time, from the clock of the
    // server, tells old from new.
    const viaFirebase = (url, last) => {
      const got = (e) => {
        const { path, data } = JSON.parse(e.data) ?? {};
        if (path === '/' && data?.at > last) {
          last = data.at;
          hear(data);
        }
      };
      line = new EventSource(url);
      line.addEventListener('put', got);
      line.addEventListener('cancel', () => {
        line.close();
        later();
      });
      line.onerror = () => {
        if (line.readyState === 2) later();
      };
    };
    const open = async () => {
      line?.close();
      line = {
        readyState: 0,
        close: () => {
          gone = true;
        },
      };
      let gone = false;
      const { url, now: at } = await api('/live/line').catch(() => ({}));
      if (gone) return;
      far = Boolean(url);
      if (url) return viaFirebase(url, at);
      let own = '/api/live';
      if (apart)
        try {
          own = await liveLine();
        } catch {
          line = { readyState: 2, close: () => {} };
          return later();
        }
      if (gone) return;
      line = new EventSource(own);
      line.addEventListener('ready', () => {
        if (missed) tell({ kind: 'refresh' });
        missed = false;
      });
      line.onmessage = (e) => hear(JSON.parse(e.data));
      // The ticket in the address works for a minute only, so there each new try needs a new line.
      line.onerror = () => {
        missed = true;
        if (apart) line.close();
        if (line.readyState === 2) later();
      };
    };
    // A tab in the background keeps itself up to date for a while, then gives its line back: browsers allow
    // only a few to our own server. Coming back to it, the page looks again at once and does not wait for the
    // new line.
    const seen = () => {
      clearTimeout(sleep);
      if (document.hidden)
        sleep = setTimeout(
          () => {
            missed = true;
            line.close();
            line = { readyState: 2, close: () => {} };
          },
          far ? 20 * 60_000 : 60_000,
        );
      else if (line.readyState === 2) {
        tell({ kind: 'refresh' });
        open();
      }
    };
    open();
    document.addEventListener('visibilitychange', seen);
    return () => {
      line.close();
      clearTimeout(again);
      clearTimeout(sleep);
      document.removeEventListener('visibilitychange', seen);
    };
  }, []);
  return null;
}
