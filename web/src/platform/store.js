// Per-person data. In a Claude viewer: the artifact's `db`, under the viewer's private
// data/users/<id>/ collection. Elsewhere (signed out, local testing): this browser's localStorage.
//
// Big collections are spread over a few documents ("buckets") so that no document grows past the
// 256 KiB limit and the whole store stays at a few dozen documents per person.
import { stableHash } from '../core/text.js';

const BUCKETS = { cards: 8, readings: 4, writings: 8, traps: 2 };
const DOCS = ['prefs', 'mistakes', 'draft'];
const LOCAL_PREFIX = 'polish-lang:';
const LOAD_TIMEOUT = 10_000;

const bucketOf = (name, id) => `${name}-${parseInt(stableHash(id).slice(0, 4), 16) % BUCKETS[name]}`;

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('timeout'), ms))]);
}

export class Store {
  constructor() {
    this.mode = 'loading'; // 'db' | 'local' | 'memory'
    this.maps = Object.fromEntries(Object.keys(BUCKETS).map((n) => [n, new Map()]));
    this.docs = Object.fromEntries(DOCS.map((d) => [d, null]));
    this.dirty = new Set();
    this.writing = false;
    this.timer = null;
    this.onStatus = () => {};
    this.status = '';
  }

  async init() {
    const claude = window.claude;
    const capabilities = claude?.use
      ? await withTimeout(Promise.all([claude.use('db').catch(() => null), claude.use('user').catch(() => null)]), LOAD_TIMEOUT)
      : [null, null];
    if (capabilities !== 'timeout') {
      const [db, user] = capabilities;
      const id = user ? await user.id().catch(() => null) : null;
      if (db && id) {
        this.db = db;
        this.collection = db.collection(`data/users/${id}`);
        const snapshot = await withTimeout(this.collection.get().catch((e) => ({ error: e })), LOAD_TIMEOUT);
        if (snapshot !== 'timeout' && !snapshot.error) {
          for (const doc of snapshot.docs) this.absorb(doc.id, doc.data());
          this.mode = 'db';
          return;
        }
        this.setStatus('Хранилище Claude не ответило — данные сохраняются только в этом браузере.');
      }
    } else {
      this.setStatus('Хранилище Claude не ответило — данные сохраняются только в этом браузере.');
    }
    this.mode = this.localAvailable() ? 'local' : 'memory';
    if (this.mode === 'local') {
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (!key.startsWith(LOCAL_PREFIX)) continue;
        try {
          this.absorb(key.slice(LOCAL_PREFIX.length), JSON.parse(localStorage.getItem(key)));
        } catch { /* a broken entry is skipped */ }
      }
    }
  }

  localAvailable() {
    try {
      localStorage.setItem(`${LOCAL_PREFIX}probe`, '1');
      localStorage.removeItem(`${LOCAL_PREFIX}probe`);
      return true;
    } catch {
      return false;
    }
  }

  absorb(key, body) {
    if (!body || typeof body !== 'object') return;
    const name = key.replace(/-\d+$/u, '');
    if (BUCKETS[name] && key !== name) {
      for (const [id, item] of Object.entries(body.items ?? {})) this.maps[name].set(id, item);
    } else if (DOCS.includes(key)) {
      this.docs[key] = body.value ?? null;
    }
  }

  setStatus(text) {
    this.status = text;
    this.onStatus(text);
  }

  // MARK: Reading and changing

  all(name) { return [...this.maps[name].values()]; }

  get(name, id) { return this.maps[name].get(id) ?? null; }

  put(name, item) {
    this.maps[name].set(item.id, item);
    this.touch(bucketOf(name, item.id));
  }

  remove(name, id) {
    if (!this.maps[name].delete(id)) return;
    this.touch(bucketOf(name, id));
  }

  clearAll() {
    for (const name of Object.keys(BUCKETS)) {
      for (const id of this.maps[name].keys()) this.dirty.add(bucketOf(name, id));
      this.maps[name].clear();
    }
    for (const d of DOCS) {
      this.docs[d] = null;
      this.dirty.add(d);
    }
    this.schedule();
  }

  doc(name) { return this.docs[name]; }

  setDoc(name, value) {
    this.docs[name] = value;
    this.touch(name);
  }

  touch(key) {
    this.dirty.add(key);
    this.schedule();
  }

  // MARK: Writing: one write at a time per document, coalesced

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 500);
  }

  body(key) {
    if (DOCS.includes(key)) return { value: this.docs[key] };
    const name = key.replace(/-\d+$/u, '');
    const items = {};
    for (const [id, item] of this.maps[name]) if (bucketOf(name, id) === key) items[id] = item;
    return { items };
  }

  async flush() {
    if (this.writing) return;
    this.writing = true;
    try {
      while (this.dirty.size) {
        const key = this.dirty.values().next().value;
        this.dirty.delete(key);
        await this.write(key, this.body(key));
      }
    } finally {
      this.writing = false;
    }
  }

  async write(key, body) {
    if (this.mode === 'local') {
      try {
        localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(body));
      } catch {
        this.setStatus('Браузер не даёт сохранить данные: нет места.');
      }
      return;
    }
    if (this.mode !== 'db') return;
    const ref = this.collection.doc(key);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await ref.set(body);
        if (this.status) this.setStatus('');
        return;
      } catch (error) {
        if (error?.code === 'unavailable' && attempt === 0) {
          await new Promise((r) => setTimeout(r, 800 + Math.random() * 1200));
          continue;
        }
        this.setStatus(error?.code === 'quota_exceeded'
          ? 'Хранилище переполнено: удали старые тексты или карточки.'
          : error?.code === 'invalid_argument'
            ? 'Сохранить не получилось: возможно, у тебя доступ только на чтение.'
            : 'Не удалось сохранить изменения. Они пропадут, если закрыть страницу.');
        this.dirty.add(key);
        return;
      }
    }
  }

  get pending() { return this.dirty.size > 0 || this.writing; }

  describeMode() {
    if (this.mode === 'db') return 'В хранилище Claude этой страницы, только для тебя: видны на любом устройстве, где ты открываешь её в Claude.';
    if (this.mode === 'local') return 'Только в этом браузере: открой страницу на claude.ai, чтобы данные хранились в Claude.';
    return 'Нигде: браузер не даёт сохранять данные, всё пропадёт при закрытии.';
  }

  /** Everything as one JSON object, for the export. */
  exportAll() {
    const out = { exported: new Date().toISOString(), app: 'Po polsku (web)' };
    for (const name of Object.keys(BUCKETS)) out[name] = this.all(name);
    for (const d of DOCS) out[d] = this.docs[d];
    return out;
  }
}

export const store = new Store();
