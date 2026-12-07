// Вход через Google Identity Services (token client). Токен живёт только в памяти вкладки.
import { CONFIG } from './config.js';

let tokenClient = null;
let pending = null;
let session = null; // { token, expiresAt, scopes: Set<string> }

export class AuthError extends Error {}

function waitForGis(timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    (function check() {
      if (window.google?.accounts?.oauth2) return resolve(window.google.accounts.oauth2);
      if (Date.now() - started > timeoutMs) {
        return reject(new AuthError('Не загрузилась библиотека входа Google. Проверьте интернет или блокировщик рекламы.'));
      }
      setTimeout(check, 100);
    })();
  });
}

/** Подготовить token client заранее, чтобы окно входа открывалось сразу по клику. */
export async function initAuth() {
  if (!CONFIG.GOOGLE_CLIENT_ID || CONFIG.GOOGLE_CLIENT_ID.startsWith('PASTE_')) {
    throw new AuthError('Не задан Google Client ID: впишите его в src/config.js (см. README).');
  }
  const oauth2 = await waitForGis();
  tokenClient = oauth2.initTokenClient({
    client_id: CONFIG.GOOGLE_CLIENT_ID,
    scope: CONFIG.SCOPES.join(' '),
    callback: (resp) => {
      const p = pending;
      pending = null;
      if (resp.error) {
        p?.reject(new AuthError(`Вход не выполнен: ${resp.error_description || resp.error}`));
        return;
      }
      if (!oauth2.hasGrantedAllScopes(resp, CONFIG.REQUIRED_SCOPE)) {
        p?.reject(new AuthError('Нужно разрешить приложению доступ к календарям, которые оно создаёт. Войдите ещё раз и отметьте галочку.'));
        return;
      }
      session = {
        token: resp.access_token,
        expiresAt: Date.now() + Number(resp.expires_in || 3600) * 1000,
        scopes: new Set(CONFIG.SCOPES.filter((s) => oauth2.hasGrantedAllScopes(resp, s))),
      };
      p?.resolve(session);
    },
    error_callback: (err) => {
      const p = pending;
      pending = null;
      const msg = err?.type === 'popup_closed'
        ? 'Окно входа закрыто.'
        : err?.type === 'popup_failed_to_open'
          ? 'Браузер заблокировал окно входа. Разрешите всплывающие окна для этого сайта.'
          : `Ошибка входа: ${err?.message || err?.type || 'неизвестно'}`;
      p?.reject(new AuthError(msg));
    },
  });
}

export function isSignedIn() {
  return !!session && Date.now() < session.expiresAt - 60_000;
}

export function getToken() {
  return isSignedIn() ? session.token : null;
}

export function hasScope(scope) {
  return isSignedIn() && session.scopes.has(scope);
}

/**
 * Открыть окно входа. Вызывать синхронно из обработчика клика (иначе браузер
 * может заблокировать всплывающее окно).
 */
export function signIn() {
  if (!tokenClient) return Promise.reject(new AuthError('Вход ещё не готов, подождите секунду.'));
  pending?.reject(new AuthError('Окно входа открыто повторно.'));
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    tokenClient.requestAccessToken();
  });
}

export function signOut() {
  if (session?.token) window.google?.accounts?.oauth2?.revoke(session.token, () => {});
  session = null;
}

/** Токен протух или отозван — забыть его. */
export function invalidate() {
  session = null;
}
