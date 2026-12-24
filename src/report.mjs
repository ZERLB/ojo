import { totals, where } from './say.mjs';

const safe = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A page with a photo of each problem. It needs only the photos that are next to it. */
export function report(pages) {
  const card = ({ level, check, selector, message, fix, count, also, views, when, photo }, all) => `
      <li class="${level}">
        <div class="told">
          <p class="what">${safe(message)}</p>
          ${selector ? `<p><code>${safe(selector)}</code></p>` : ''}
          ${fix ? `<p class="fix">${safe(fix)}</p>` : ''}
          <p class="where"><b>${check}</b> ${safe([where(views, all) || 'at every size', when && `with ${when}`].filter(Boolean).join(', '))}</p>
          ${count > 1 ? `<details><summary>and ${count - 1} more</summary><ul>${also.map((one) => `<li>${one.text ? `“${safe(one.text)}” ` : ''}<code>${safe(one.selector)}</code></li>`).join('')}</ul></details>` : ''}
        </div>
        ${photo ? `<a class="photo" href="${photo.file}"><img src="${photo.file}" width="${photo.width}" height="${photo.height}" loading="lazy" alt="The page at ${photo.view.width} px, with a mark around ${safe(photo.selector)}"></a>` : ''}
      </li>`;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ojo: ${safe(pages.map(({ title, url }) => title || url).join(', '))}</title>
<style>
  :root { color-scheme: light dark; --line: light-dark(#e2e2e6, #35353b); --soft: light-dark(#5c5c66, #a6a6b0); --card: light-dark(#fff, #1d1d21); --error: light-dark(#c4123a, #ff6f8b); --warning: light-dark(#8a5a00, #f0b429); --fix: light-dark(#17693b, #63d394) }
  * { box-sizing: border-box }
  body { margin: 0; padding: clamp(20px, 5vw, 56px) clamp(16px, 5vw, 40px); background: light-dark(#f5f5f7, #131316); font: 16px/1.5 system-ui, sans-serif }
  main { max-width: 1040px; margin: auto }
  h1 { margin: 0; font-size: clamp(22px, 4vw, 30px); line-height: 1.2; overflow-wrap: anywhere }
  h1 + p { margin: 8px 0 28px; color: var(--soft); overflow-wrap: anywhere }
  section + section { margin-top: 56px }
  main ul { margin: 0; padding: 0; list-style: none }
  .cards > li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 480px); gap: 24px; align-items: start; margin-top: 16px; padding: 20px; border: 1px solid var(--line); border-left: 5px solid var(--warning); border-radius: 12px; background: var(--card) }
  .cards > .error { border-left-color: var(--error) }
  .told > * { margin: 0 0 10px; overflow-wrap: anywhere }
  .what { font-size: 18px; font-weight: 600; line-height: 1.35 }
  code { font: 14px/1.5 ui-monospace, monospace; color: var(--soft) }
  .fix { color: var(--fix) }
  .fix::before { content: "→ " }
  .where, summary { color: var(--soft); font-size: 14px }
  summary { padding: 4px 0; cursor: pointer }
  .photo { justify-self: end }
  img { display: block; max-width: 100%; height: auto; border: 1px solid var(--line); border-radius: 8px }
  @media (max-width: 760px) { .cards > li { grid-template-columns: minmax(0, 1fr) } .photo { justify-self: start } }
</style>
<main>${pages.map(({ url, title, views, problems, notes }) => `
  <section>
    <h1>${safe(title || url)}</h1>
    <p>${safe(url)}<br>${problems.length ? totals(problems) : 'Nothing looks broken'}, looking at ${[...new Set(views.map(({ width }) => width))].join(', ')} px${new Set(views.map(({ theme }) => theme)).size > 1 ? ' in light and dark' : ''}</p>
    <ul class="cards">${problems.map((problem) => card(problem, views)).join('')}
    </ul>
    ${notes.map((note) => `<p class="where">${safe(note)}</p>`).join('')}
  </section>`).join('')}
</main>
</html>
`;
}
