import { styleText } from 'node:util';

const paint = (style, text) => styleText(style, text, { stream: process.stdout });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** `360 and 768 px, light and dark`, or nothing when it is everywhere. */
export function where(views, all) {
  if (views.length === all.length) return '';
  const widths = [...new Set(views.map(({ width }) => width))];
  const themes = [...new Set(views.map(({ theme }) => theme))];
  const both = new Set(all.map(({ theme }) => theme)).size > 1;
  return `at ${widths.join(', ').replace(/, (\d+)$/, ' and $1')} px${both && themes.length === 1 ? `, in ${themes[0]}` : ''}`;
}

export const totals = (problems) => {
  const errors = problems.filter(({ level }) => level === 'error').length;
  return [errors && plural(errors, 'thing').concat(' broken'), problems.length - errors && plural(problems.length - errors, 'warning')].filter(Boolean).join(' and ');
};

/** The result for a terminal. */
export function say({ url, views, problems, notes }) {
  const widths = [...new Set(views.map(({ width }) => width))].join(', ');
  const dark = views.some(({ theme }) => theme === 'dark') && views.some(({ theme }) => theme === 'light');
  const out = ['', `${paint('bold', url)}  ${paint('dim', `${widths} px${dark ? ', light and dark' : ''}`)}`, ''];
  for (const { level, selector, message, fix, count, also, views: at, when } of problems) {
    const mark = level === 'error' ? paint('red', '✖') : paint('yellow', '▲');
    const place = [where(at, views), when && `with ${when}`].filter(Boolean).join(', ');
    out.push(`  ${mark} ${message}${place ? paint('dim', ` · ${place}`) : ''}`);
    if (selector) out.push(paint('dim', `    ${selector}${count > 1 ? `  and ${count - 1} more: ${also.slice(0, 3).map(({ text, selector }) => (text ? `“${text}”` : selector)).join(', ')}${count > 4 ? '…' : ''}` : ''}`));
    if (fix) out.push(`    ${paint('green', '→')} ${fix}`);
    out.push('');
  }
  for (const note of notes) out.push(paint('dim', `  ${note}`), '');
  out.push(problems.length ? `  ${paint('bold', totals(problems))}` : `  ${paint('green', '✔')} Nothing looks broken.`, '');
  return out.join('\n');
}

const plain = (text) => text.replace(/[&<>|\\`*_[\]]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\s+/g, ' ').replaceAll('@', '&#64;');

/** The result for the page of a run of GitHub Actions, in Markdown. */
export const summary = (pages) =>
  pages.map(({ url, title, views, problems }) => [
    `### ${plain(title || url)}`,
    '',
    `${plain(url)}: ${problems.length ? totals(problems) : 'nothing looks broken'}`,
    '',
    ...(problems.length ? ['| | What | Where | How to fix it |', '| --- | --- | --- | --- |'] : []),
    ...problems.map(({ level, message, selector, fix, views: at, when }) => `| ${level === 'error' ? '✖' : '▲'} | ${plain(message)} | ${plain([selector, where(at, views), when && `with ${when}`].filter(Boolean).join(', '))} | ${plain(fix)} |`),
    '', '',
  ].join('\n')).join('');
