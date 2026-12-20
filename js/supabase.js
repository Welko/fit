const { supabaseUrl, supabaseKey } = window.REPS_CONFIG;

// A weak connection can leave a request hanging for minutes, and a hung
// request holds up everything queued behind it. Every request gives up after
// a while instead. Reads (GET) may be large on a slow connection and get
// longer; so do logins and token renewals: if a renewal reached the server but
// its answer was lost, sending it again much later could be refused.
const TIMEOUT_MS = 15_000;
const LONG_TIMEOUT_MS = 40_000;

function fetchWithTimeout(input, init = {}) {
  const url = String(input?.url ?? input);
  const method = (init.method ?? input?.method ?? 'GET').toUpperCase();
  const ms = url.includes('/auth/v1/') || method === 'GET' ? LONG_TIMEOUT_MS : TIMEOUT_MS;
  const ctrl = new AbortController();
  // An AbortError: supabase-js would otherwise retry a timed-out read three more times.
  const timer = setTimeout(() => ctrl.abort(new DOMException('Network request timed out', 'AbortError')), ms);
  const outer = init.signal;
  if (outer?.aborted) ctrl.abort(outer.reason);
  else outer?.addEventListener('abort', () => ctrl.abort(outer.reason), { once: true });
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

/** Live updates need WebSockets, which the Apple Watch's browser lacks. */
export const hasWebSocket = typeof WebSocket !== 'undefined';

/**
 * Without WebSockets supabase-js would not even start (Realtime asks for one
 * up front). This stand-in lets it start; a connection attempt fails at once.
 * The watch page does not listen there and asks for changes instead.
 */
class NoWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  constructor(url) {
    this.url = url;
    this.readyState = 3;
    setTimeout(() => {
      this.onerror?.(new Event('error'));
      this.onclose?.({ code: 1006, reason: 'no WebSocket here', wasClean: false });
    }, 0);
  }
  send() {}
  close() {}
}

export const db = window.supabase.createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  global: { fetch: fetchWithTimeout },
  ...(hasWebSocket ? {} : { realtime: { transport: NoWebSocket } }),
});

/** Unwraps a Supabase result, throwing its error. */
export function must({ data, error }) {
  if (error) throw error;
  return data;
}

/**
 * Why a request failed, which decides what happens next:
 *  'network' no answer, a timeout or a server hiccup (5xx): try again later
 *  'auth'    not logged in right now (token expired, being renewed): try again later
 *  'refused' the server answered no (a check, a missing row): trying again will not help
 */
export class RequestError extends Error {
  constructor(message, kind, status = 0, code = '') {
    super(message);
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

const NETWORK_TEXT = /fetch|network|load failed|offline|abort|timed out|connection/i;

export function classify(error, status = error?.status ?? error?.statusCode ?? 0) {
  if (error instanceof RequestError) return error;
  const message = String(error?.message ?? error ?? 'Unknown error');
  const code = String(error?.code ?? '');
  const n = Number(status) || 0;
  let kind = 'refused';
  if (n === 0 || n >= 500 || n === 408 || n === 429 || (!n && NETWORK_TEXT.test(message))) kind = 'network';
  else if (n === 401 || /jwt|token/i.test(code + message)) kind = 'auth';
  return new RequestError(message, kind, n, code);
}

/** Runs a Supabase request and returns its data, or throws a RequestError. */
export async function call(request) {
  let result;
  try {
    result = await request;
  } catch (error) {
    throw classify(error, 0);
  }
  if (result.error) throw classify(result.error, result.status ?? result.error.status ?? result.error.statusCode);
  return result.data;
}
