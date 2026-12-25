import { render } from 'preact';
import { createTranslator, resolveLocale } from '../src/core/i18n.ts';
import { App } from './app.tsx';
import { connectToHost } from './host.ts';
import { isSelectAll } from './keyboard.ts';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('The page of the tab has no #root element.');

// The extension host picks the language and writes it on the page.
const t = createTranslator(resolveLocale(document.documentElement.lang));

// VS Code also obeys this shortcut, a moment after the page. It would select the text of the whole
// tab, or what the user has just typed: the next letter would then replace it.
root.addEventListener('keydown', (event) => {
  if (isSelectAll(event)) event.stopPropagation();
});

render(<App host={connectToHost()} t={t} />, root);
