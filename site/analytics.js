import { trendChart } from './charts.js';
import { platformScores, windowReadings, dailyEntries } from './graph-data.js';
import { scoreColor, scoreTone, STATUS_COLORS } from './status-colors.js';

const n = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const add = (e, ...kids) => { e.append(...kids.filter(Boolean)); return e; };
const text = (s) => n('p', 'muted', s);
const fmt = (at) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const pct = (v) => v == null ? '—' : `${v}%`;
const diff = (a, b) => a == null || b == null ? 'No comparison' : `${a - b > 0 ? '+' : ''}${a - b} pts`;
const btn = (label, fn, cls = 'graph-chip') => { const b = n('button', cls, label); b.type = 'button'; b.addEventListener('click', fn); return b; };

export function analyticsWorkbench(items, levers, page, totals, onPage, baseline = items[1]) {
  const root = n('section', 'analytics-workbench');
  const all = windowReadings(items).map((it) => {
    const scores = platformScores(it);
    return { ...it, ...it.levers, global: scores.global.value, salesnav: scores.salesnav.value, linkedin: scores.linkedin.value };
  });
  let range = 'all', view = 'trends', picked = all.at(-1)?.at;
  let active = ['global', 'salesnav', 'linkedin'];
  const names = { global: 'Global activity', salesnav: 'Sales Navigator', linkedin: 'LinkedIn profile', ...Object.fromEntries(levers.map((l) => [l.id, l.name])) };
  const reference = (key) => levers.find((l) => l.id === key)?.target ?? 70;
  const color = (key, value = all.find((it) => it.at === picked)?.[key]) => scoreColor(value, reference(key));
  const dash = (key) => ['', '7 4', '2 4', '10 3 2 3'][Object.keys(names).indexOf(key) % 4];
  const scores = platformScores(items[0]);
  const before = platformScores(baseline);
  const platformCards = n('div', 'platform-scores');
  for (const [key, label, note] of [['global', 'Global activity', 'All measured signals across the two scored platforms'], ['salesnav', 'Sales Navigator', 'InMail, saved leads, accounts and active lists'], ['linkedin', 'LinkedIn profile', 'Invitations, groups and two SSI signals']]) {
    const s = scores[key];
    const b = btn('', () => { active = key === 'global' ? ['global', 'salesnav', 'linkedin'] : [key]; view = 'trends'; draw(); chartPanel.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 'platform-score ' + key);
    b.setAttribute('aria-label', `Explore ${label}`);
    b.dataset.tone = scoreTone(s.value); b.style.setProperty('--status', scoreColor(s.value));
    b.append(n('span', 'platform-name', label), n('strong', null, pct(s.value)), n('span', 'platform-change', `${diff(s.value, before[key].value)}${baseline ? ' since ' + fmt(baseline.at) : ''}`), n('span', 'platform-note', `${s.measured}/${s.total} signals · ${note}`));
    platformCards.append(b);
  }
  const pageValue = totals.month.total != null && page.allowance > 0 && page.balanceAt?.slice(0, 7) === new Date().toISOString().slice(0, 7) ? Math.round(totals.month.total / page.allowance * 100) : null;
  const pageCard = btn('', onPage, 'platform-score company');
  pageCard.setAttribute('aria-label', 'Explore company Page');
  pageCard.dataset.tone = 'warn'; pageCard.style.setProperty('--status', STATUS_COLORS.warn);
  pageCard.append(n('span', 'platform-name', 'Company Page'), n('strong', null, pageValue == null ? '—' : `${pageValue}%`), n('span', 'platform-change', 'Monthly invitation progress'), n('span', 'platform-note', pageValue == null ? 'Add allowance and daily sends to calculate this percentage' : `${totals.month.loggedDays}/${totals.month.days} days logged · sends / initial allowance, not net credits used`));
  platformCards.append(pageCard); root.append(platformCards);
  root.append(text('Global = average of the available Sales Navigator and LinkedIn profile signals. Company Page progress uses a different measure and stays separate. Missing readings are excluded; the old Page visitor proxy is excluded.'));
  root.append(add(n('div', 'traffic-legend'), n('span', 'bad', 'Red · low / action needed'), n('span', 'warn', 'Orange · needs attention'), n('span', 'good', 'Green · at reference')));

  const chartPanel = n('section', 'card graph-studio');
  chartPanel.append(add(n('div', 'studio-title'), add(n('div'), n('span', 'eyebrow', 'INTERACTIVE ACTIVITY EXPLORER'), n('h2', null, 'See the change. Find the reason.')), n('span', 'graph-live-label', 'Your saved syncs')));
  const toolbar = n('div', 'graph-toolbar');
  const views = n('div', 'tabs');
  for (const [id, label] of [['trends', 'Trends'], ['map', 'Capability map'], ['changes', 'What changed']]) {
    const b = btn(label, () => { view = id; draw(); }, 'tab'); b.dataset.view = id; views.append(b);
  }
  const ranges = n('div', 'tabs');
  ranges.setAttribute('aria-label', 'Chart date range');
  for (const [id, label] of [['30', '30 days'], ['90', '90 days'], ['all', 'All history']]) {
    const b = btn(label, () => { range = id; draw(); }, 'tab'); b.dataset.range = id; ranges.append(b);
  }
  toolbar.append(views, ranges); chartPanel.append(toolbar);
  const legend = n('div', 'graph-legend'); chartPanel.append(legend);
  const stage = n('div', 'graph-stage');
  const canvas = n('div', 'graph-canvas');
  const detail = n('aside', 'graph-inspector'); detail.setAttribute('aria-live', 'polite');
  stage.append(canvas, detail); chartPanel.append(stage);
  const sliderWrap = n('label', 'graph-scrubber');
  sliderWrap.append(n('span', null, 'Inspect a saved sync'));
  const slider = n('input'); slider.type = 'range'; slider.min = 0; slider.step = 1; slider.setAttribute('aria-label', 'Inspect a saved sync');
  const stamp = n('output'); sliderWrap.append(slider, stamp); chartPanel.append(sliderWrap);
  const foot = n('p', 'graph-footnote'); chartPanel.append(foot); root.append(chartPanel);

  function selectPoint(at) { picked = at; draw(); }
  function inspect(points, item) {
    const first = points[0];
    detail.replaceChildren(n('span', 'eyebrow', 'SELECTED SYNC'), n('h3', null, fmt(item.at)), n('span', 'inspector-subtitle', `Compared with ${fmt(first.at)}`));
    const keys = view === 'trends' ? active : active.filter((key) => !['global', 'salesnav', 'linkedin'].includes(key));
    for (const key of keys.length ? keys : ['global', 'salesnav', 'linkedin']) {
      const row = n('div', 'inspector-value'); row.style.setProperty('--series', color(key, item[key]));
      row.append(n('span', null, names[key]), n('strong', null, pct(item[key])), n('small', null, item.at === first.at ? 'Start of range' : diff(item[key], first[key]))); detail.append(row);
    }
    if (points.length === 1) detail.append(text('One reading in this range. Another sync is needed to show a trend.'));
    detail.append(text('Percentages describe observed activity. A higher score does not establish better targeting or sales results.'));
  }
  function draw() {
    const points = windowReadings(all, range);
    const current = points.find((it) => it.at === picked) || points.at(-1);
    if (current) picked = current.at;
    for (const b of views.children) { b.classList.toggle('on', b.dataset.view === view); b.setAttribute('aria-pressed', String(b.dataset.view === view)); }
    for (const b of ranges.children) { b.classList.toggle('on', b.dataset.range === range); b.setAttribute('aria-pressed', String(b.dataset.range === range)); }
    legend.replaceChildren();
    for (const key of ['global', 'salesnav', 'linkedin', ...active.filter((key) => !['global', 'salesnav', 'linkedin'].includes(key))]) {
      const b = btn(names[key], () => { if (active.includes(key)) { if (active.length > 1) active = active.filter((k) => k !== key); } else active.push(key); view = 'trends'; draw(); });
      b.style.setProperty('--series', color(key)); b.setAttribute('aria-pressed', String(active.includes(key))); b.classList.toggle('selected', active.includes(key)); legend.append(b);
      b.style.borderBottomStyle = dash(key).startsWith('2 ') ? 'dotted' : dash(key) ? 'dashed' : 'solid';
      b.style.borderBottomColor = color(key);
    }
    const label = n('label', 'field'); const chooser = n('select'); chooser.setAttribute('aria-label', 'Add a capability to the graph');
    const placeholder = n('option', null, 'Compare a capability…'); placeholder.value = ''; chooser.append(placeholder);
    for (const l of levers.filter((l) => l.id !== 'pageVisitors')) { const o = n('option', null, l.name); o.value = l.id; chooser.append(o); }
    chooser.addEventListener('change', () => { if (!active.includes(chooser.value)) active.push(chooser.value); view = 'trends'; draw(); }); label.append(chooser); legend.append(label);
    canvas.replaceChildren();
    if (!points.length) { canvas.append(text('Run a sync to start exploring your activity.')); detail.replaceChildren(); sliderWrap.hidden = true; return; }
    sliderWrap.hidden = false; slider.max = points.length - 1; slider.value = points.indexOf(current); slider.disabled = points.length < 2;
    slider.setAttribute('aria-valuetext', fmt(current.at)); stamp.textContent = fmt(current.at);
    slider.oninput = () => selectPoint(points[Number(slider.value)].at);
    if (view === 'trends') canvas.append(trendChart(points, active.map((key) => ({ key, name: names[key], color: color(key), colorForValue: (v) => color(key, v), dash: dash(key), width: key === 'global' ? 3.5 : 2.5, area: active.length === 1 })), { selectedIndex: points.indexOf(current), onSelect: (it) => selectPoint(it.at) }));
    if (view === 'map') canvas.append(heatmap(points));
    if (view === 'changes') canvas.append(changes(points));
    inspect(points, current);
    foot.textContent = `${points.length} saved sync${points.length === 1 ? '' : 's'} · ${fmt(points[0].at)} to ${fmt(points.at(-1).at)}. Click a date on the graph or scrub through history. Gaps mean no reading; they are never filled with zero.`;
  }
  function heatmap(points) {
    const holder = n('div', 'heatmap-scroll'); const table = n('table', 'capability-map');
    const rows = points.slice(-12);
    table.append(add(n('thead'), add(n('tr'), n('th', null, 'Capability'), ...rows.map((it) => n('th', null, fmt(it.at))))));
    const body = n('tbody');
    for (const l of levers.filter((l) => l.id !== 'pageVisitors')) {
      const tr = add(n('tr'), n('th', null, l.name));
      for (const it of rows) {
        const value = it[l.id];
        const cell = btn(pct(value), () => { active = [l.id]; picked = it.at; view = 'trends'; draw(); }, 'map-cell');
        cell.setAttribute('aria-label', `${l.name}, ${fmt(it.at)}, ${value == null ? 'not measured' : value + ' percent'}. Explore trend`);
        if (value != null) { cell.style.background = scoreColor(value, l.target); cell.style.color = '#fff'; }
        else cell.classList.add('missing');
        tr.append(add(n('td'), cell));
      }
      body.append(tr);
    }
    table.append(body); holder.append(table, text('Last 12 syncs. Red = low, orange = below reference, green = at reference. Click any cell to open its trend.')); return holder;
  }
  function changes(points) {
    const box = n('div', 'changes-plot');
    const first = points[0], last = points.at(-1);
    box.append(text(`Start ${fmt(first.at)} · end ${fmt(last.at)}. Outline = start, filled point = end.`));
    const rows = levers.filter((l) => l.id !== 'pageVisitors').map((l) => ({ ...l, start: first[l.id], end: last[l.id] }))
      .sort((a, b) => Math.abs((b.end ?? 0) - (b.start ?? b.end ?? 0)) - Math.abs((a.end ?? 0) - (a.start ?? a.end ?? 0)));
    for (const row of rows) {
      const b = btn('', () => { active = [row.id]; view = 'trends'; picked = last.at; draw(); }, 'change-plot-row');
      const comparable = points.length > 1 && row.start != null && row.end != null;
      const track = n('span', 'change-plot-track');
      b.style.setProperty('--status', scoreColor(row.end, row.target));
      if (row.start != null) { const marker = n('i', 'start'); marker.style.left = row.start + '%'; track.append(marker); }
      if (row.end != null) { const marker = n('i', 'end'); marker.style.left = row.end + '%'; track.append(marker); }
      b.append(n('span', null, row.name), track, n('strong', row.end < row.start ? 'decrease' : '', comparable ? diff(row.end, row.start) : '—'));
      b.setAttribute('aria-label', `${row.name}: ${comparable ? `${row.start}% to ${row.end}%, ${diff(row.end, row.start)}` : 'No comparison'}. Explore trend`); box.append(b);
    }
    return box;
  }
  draw(); return root;
}

export function pageActivityGraph(entries, end, onSelect) {
  const root = n('div', 'page-activity-graph'); let days = 30;
  const toolbar = n('div', 'cardhead'); const controls = n('div', 'tabs');
  toolbar.append(n('h3', null, 'Daily Page invitations'), controls); root.append(toolbar);
  const chart = n('div', 'daily-bar-chart'); root.append(chart);
  const readout = n('p', 'graph-readout', 'Select a day to inspect or update its recorded invitations.'); readout.setAttribute('aria-live', 'polite'); root.append(readout);
  const buttons = [];
  for (const count of [7, 30, 90]) { const b = btn(`${count} days`, () => { days = count; draw(); }, 'tab'); buttons.push([b, count]); controls.append(b); }
  function draw() {
    buttons.forEach(([b, count]) => { b.classList.toggle('on', days === count); b.setAttribute('aria-pressed', String(days === count)); });
    chart.replaceChildren();
    const data = dailyEntries(entries, days, end); const max = Math.max(1, ...data.map((it) => it.count ?? 0));
    for (const it of data) {
      const b = btn('', () => { readout.textContent = `${fmt(it.date)}: ${it.count == null ? 'not recorded' : it.count + ' invitations sent'}. The daily entry form is ready below.`; onSelect(it); }, 'daily-bar ' + (it.count == null ? 'unknown' : ''));
      b.setAttribute('aria-label', `${it.date}: ${it.count == null ? 'not recorded' : it.count + ' invitations'}. Edit this day`);
      b.title = `${fmt(it.date)} · ${it.count ?? 'Unknown'}`;
      const bar = n('span'); bar.style.height = it.count == null ? '100%' : `${Math.max(2, it.count / max * 100)}%`;
      b.append(bar); chart.append(b);
    }
    root.querySelector('.daily-bar-chart').style.setProperty('--days', days);
  }
  root.append(text('Filled bars = recorded sends. Striped days = unknown; a recorded zero has a short baseline. Selecting a day opens its entry form.'));
  draw(); return root;
}
