import { render } from 'preact';
import { createTranslator, resolveLocale } from '../src/core/i18n.ts';
import { App } from './app.tsx';
import { connectToHost } from './host.ts';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('The page of the tab has no #root element.');

// The extension host picks the language and writes it on the page.
const t = createTranslator(resolveLocale(document.documentElement.lang));

render(<App host={connectToHost()} t={t} />, root);
