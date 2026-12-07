// Claude through the artifact's `sample` capability: requests run on the viewer's own Claude
// subscription. Outside claude.ai there is no Claude, and the AI features say so.

const MODEL = 'claude-sonnet-5-5';

/** Effort per kind of call, as in the iOS app (HANDOFF, section 3, item 6). */
const EFFORT = { translate: 'low', enrich: 'low', generate: 'medium', photo: 'medium', task: 'medium', check: 'medium', transcribe: 'medium', ping: 'low' };

let samplePromise = null;
let limitsPromise = null;
let blocked = null;

export const MODEL_CHOICES = {
  sonnet: 'Sonnet 5.5 — как в приложении',
  quick: 'Быстрая модель',
  complex: 'Самая сильная модель',
};

export function getSample() {
  if (!samplePromise) {
    samplePromise = window.claude?.use ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
  }
  return samplePromise;
}

export function getLimits() {
  if (!limitsPromise) {
    limitsPromise = getSample().then((s) => (s?.limits ? s.limits().catch(() => null) : null));
  }
  return limitsPromise;
}

export class AIError extends Error {
  constructor(code, message, partial) {
    super(message);
    this.code = code;
    this.partial = partial;
  }
}

/** Viewer-facing Russian text for an error code of `sample`. */
export function describe(error) {
  if (error instanceof AIError && error.message) return error.message;
  const code = error?.code;
  switch (code) {
    case 'not_granted':
      return 'Доступ к Claude для этой страницы не разрешён. Открой страницу заново и разреши использовать Claude.';
    case 'sampling_disabled':
    case 'not_declared':
    case 'capability_disabled':
    case 'capability_removed':
      return 'Claude недоступен на этой странице для твоего аккаунта.';
    case 'rate_limited':
      return error.reason === 'usage_limit'
        ? 'Исчерпан лимит твоей подписки Claude. Попробуй позже.'
        : 'Слишком много запросов подряд. Подожди немного и попробуй ещё раз.';
    case 'session_expired':
      return 'Сессия Claude истекла — войди заново и обнови страницу.';
    case 'refused':
      return 'Claude отказался отвечать на этот запрос. Попробуй другую тему или формулировку.';
    case 'prompt_too_large':
      return 'Слишком большой запрос — сократи текст.';
    case 'image_rejected':
      return 'Это фото не подошло (формат или размер). Выбери другое.';
    case 'images_unavailable':
      return 'Здесь нельзя отправить фото Claude.';
    case 'empty_completion':
      return 'Claude ничего не ответил. Попробуй ещё раз.';
    case 'invalid_response':
      return 'Ответ Claude не удалось разобрать. Попробуй ещё раз.';
    case 'refusal':
      return 'Claude не выполнил запрос. Попробуй ещё раз или выбери другую тему.';
    case 'no_claude':
      return 'Claude работает, только когда страница открыта на claude.ai.';
    default:
      return 'Сбой связи с Claude. Попробуй ещё раз.';
  }
}

const PERMANENT = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);

/**
 * Sends one prompt and resolves with the text. `kind` picks the effort; `fresh` turns the
 * 5-minute answer cache off ("Ещё раз", "Другой текст"); `onProgress(chars)` reports streaming.
 */
export async function ask(prompt, { kind, model = 'sonnet', images, fresh = false, signal, onProgress } = {}) {
  if (blocked) throw new AIError(blocked, describe({ code: blocked }));
  const sample = await getSample();
  if (!sample) throw new AIError('no_claude', describe({ code: 'no_claude' }));
  const options = { signal };
  if (model === 'quick') options.modelTier = 'quick';
  else if (model === 'complex') options.modelTier = 'complex';
  else options.model = MODEL;
  if (model !== 'quick') options.effort = EFFORT[kind] ?? 'medium';
  if (images?.length) options.images = images;
  if (fresh) options.cache = false;
  if (onProgress) options.onText = ({ text }) => onProgress(text.length);
  try {
    const { text } = await sample(prompt, options);
    return text;
  } catch (error) {
    const code = error?.code ?? 'upstream_error';
    if (PERMANENT.has(code)) blocked = code;
    throw new AIError(code, code === 'cancelled' ? '' : describe(error), error?.text);
  }
}

export const isBlocked = () => blocked;
