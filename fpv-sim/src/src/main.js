import { App } from './core/App.js';
import { t } from './i18n/I18n.js';

const app = new App();
app.boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('loading-text');
  if (el) el.textContent = t('loading.startupFailed', { error: e.message });
});
