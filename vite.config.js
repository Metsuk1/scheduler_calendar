import { defineConfig } from 'vite';

// Имя репозитория = путь сайта на GitHub Pages (https://<user>.github.io/<repo>/).
// В GitHub Actions берётся автоматически из GITHUB_REPOSITORY ("owner/repo"),
// локально — значение по умолчанию ниже (поменяйте, если репозиторий называется иначе).
const REPO_NAME = process.env.GITHUB_REPOSITORY?.split('/')[1] || 'scheduler_calendar';

// Content-Security-Policy: браузер сам заблокирует любые запросы и скрипты, кроме
// своего сайта и Google (вход + Calendar API). Даже если в код или зависимость попадёт
// что-то лишнее, данные таблицы не смогут уйти на сторонний сервер.
// Домены GIS — по документации Google Identity Services.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' https://accounts.google.com/gsi/style",
  "connect-src https://www.googleapis.com https://accounts.google.com/gsi/",
  'frame-src https://accounts.google.com/gsi/',
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const cspPlugin = {
  name: 'csp-meta',
  apply: 'build', // в dev-режиме Vite нужны inline-скрипты и websocket для перезагрузки
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
  ],
};

export default defineConfig(({ command, isPreview }) => ({
  // dev-сервер работает на http://localhost:5173/ , сборка и preview — под /<repo>/
  base: command === 'build' || isPreview ? `/${REPO_NAME}/` : '/',
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  plugins: [cspPlugin],
}));
