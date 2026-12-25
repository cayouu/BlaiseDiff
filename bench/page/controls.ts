/** The lists at the top of the bench. The address keeps their values, so a page can be shared. */
import { settings } from './scenarios.ts';

const form = document.querySelector('form');
const tab = document.querySelector('iframe');
if (!form || !tab) throw new Error('The page of the bench is incomplete.');

const address = new URLSearchParams(location.search);

const lists = Object.entries(settings).map(([name, values]) => {
  const list = document.createElement('select');
  list.name = name;
  list.append(...values.map((value) => new Option(value)));
  const chosen = address.get(name);
  if (chosen !== null && values.includes(chosen)) list.value = chosen;

  const label = document.createElement('label');
  label.append(name, ' ', list);
  form.append(label);
  return list;
});

const show = () => {
  const query = new URLSearchParams(lists.map((list) => [list.name, list.value])).toString();
  history.replaceState(null, '', `?${query}`);
  tab.src = `tab.html?${query}`;
};
form.addEventListener('change', show);
show();

// Sent by esbuild after each build.
new EventSource('/esbuild').addEventListener('change', () => location.reload());
