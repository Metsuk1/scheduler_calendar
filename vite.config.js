import { defineConfig } from 'vite';

// Имя репозитория = путь сайта на GitHub Pages (https://<user>.github.io/<repo>/).
// В GitHub Actions берётся автоматически из GITHUB_REPOSITORY ("owner/repo"),
// локально — значение по умолчанию ниже (поменяйте, если репозиторий называется иначе).
const REPO_NAME = process.env.GITHUB_REPOSITORY?.split('/')[1] || 'scheduler_calendar';

export default defineConfig(({ command }) => ({
  // dev-сервер работает на http://localhost:5173/ , сборка — под /<repo>/
  base: command === 'build' ? `/${REPO_NAME}/` : '/',
  server: { port: 5173, strictPort: true },
}));
