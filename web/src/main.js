// Entry point: loads the data, then shows the app.
import { store } from './platform/store.js';
import { start } from './ui/app.js';
import './ui/cards.js';
import './ui/reading.js';
import './ui/writing.js';
import './ui/prefs.js';

const root = document.getElementById('app');

(async () => {
  const slow = setTimeout(() => {
    const note = document.getElementById('loading-note');
    if (note) note.textContent = 'Хранилище Claude отвечает медленно… ещё немного.';
  }, 4000);
  try {
    await store.init();
  } finally {
    clearTimeout(slow);
  }
  start(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush(); });
  window.addEventListener('beforeunload', (e) => {
    if (store.pending) {
      store.flush();
      e.preventDefault();
    }
  });
})();
