// Admin dashboard "Search Console" tab: how the shop does in Google search, from Google Search
// Console (fetched by the backend, routes/siteAnalytics.js /search). Google shares search data 2-3
// days late, so the latest days fill in over time.
import { useEffect, useMemo, useRef, useState } from 'react';
import { MousePointerClick, Eye, Percent, Trophy, RefreshCw, AlertTriangle } from 'lucide-react';
import { Card, Kpi, BarList } from './WebsiteAnalytics';

const RANGES = [
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '28', label: 'Last 28 days', days: 28 },
  { id: '90', label: 'Last 3 months', days: 90 },
  { id: '180', label: 'Last 6 months', days: 180 },
  { id: '365', label: 'Last 12 months', days: 365 }
];
const TYPES = [
  { id: 'web', label: 'Web search' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
  { id: 'news', label: 'News' }
];
const METRICS = [
  { key: 'clicks', label: 'Clicks' },
  { key: 'impressions', label: 'Shown' },
  { key: 'ctr', label: 'Click rate' },
  { key: 'position', label: 'Position' }
];
const DEVICE_LABELS = { MOBILE: 'Mobile', DESKTOP: 'Computer', TABLET: 'Tablet' };
// Search Console gives countries as 3-letter codes
const COUNTRIES = {
  ind: 'India', usa: 'United States', are: 'United Arab Emirates', gbr: 'United Kingdom', sau: 'Saudi Arabia',
  qat: 'Qatar', omn: 'Oman', kwt: 'Kuwait', bhr: 'Bahrain', can: 'Canada', aus: 'Australia', sgp: 'Singapore',
  mys: 'Malaysia', deu: 'Germany', fra: 'France', nld: 'Netherlands', irl: 'Ireland', nzl: 'New Zealand',
  lka: 'Sri Lanka', npl: 'Nepal', bgd: 'Bangladesh', pak: 'Pakistan', ita: 'Italy', esp: 'Spain', jpn: 'Japan',
  zaf: 'South Africa', che: 'Switzerland', swe: 'Sweden', nor: 'Norway', dnk: 'Denmark', bel: 'Belgium', idn: 'Indonesia',
  tha: 'Thailand', phl: 'Philippines', vnm: 'Vietnam', chn: 'China', hkg: 'Hong Kong', kor: 'South Korea', rus: 'Russia',
  bra: 'Brazil', mex: 'Mexico', isr: 'Israel', tur: 'Turkey', egy: 'Egypt', nga: 'Nigeria', ken: 'Kenya', mdv: 'Maldives', zzz: 'Unknown'
};
const APPEARANCE = {
  PRODUCT_SNIPPETS: 'Product results (price, stock)',
  MERCHANT_LISTINGS: 'Shopping listings',
  REVIEW_SNIPPET: 'Review stars',
  VIDEO: 'Video results',
  AMP_BLUE_LINK: 'AMP',
  WEBLITE: 'Web Light',
  TRANSLATED_RESULT: 'Translated result',
  RICHCARD: 'Rich card'
};

const num = (value) => Math.round(value || 0).toLocaleString('en-IN');
const pct = (value, digits = 1) => `${((value || 0) * 100).toFixed(digits)}%`;
const position = (value) => (value ? value.toFixed(1) : '–');
const metricText = { clicks: num, impressions: num, ctr: (v) => pct(v), position };
const shortDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const longDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const rangeText = (start, end) => (start === end ? longDate(start) : `${shortDate(start)} – ${longDate(end)}`);
const todayIso = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const countryName = (code) => COUNTRIES[code] || String(code || '').toUpperCase();
const pageName = (page) => (page === '/' ? 'Home' : page);

// One measure per day; buttons choose which. Hover shows the day's figures.
function DailyChart({ daily }) {
  const [metric, setMetric] = useState('clicks');
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const width = 800;
  const height = 240;
  const pad = { top: 16, right: 12, bottom: 28, left: 44 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const values = daily.map((d) => d[metric]);
  // Position: 1 is the top of Google, so the axis runs from the worst position at the bottom to 1 at the top
  const isPosition = metric === 'position';
  const max = Math.max(isPosition ? 2 : metric === 'ctr' ? 0.05 : 5, ...values);
  const top = isPosition ? 1 : 0;
  const scaleMax = metric === 'ctr' ? Math.ceil(max * 100) / 100 : isPosition ? Math.ceil(max) : Math.ceil(max / 5) * 5;
  const x = (i) => pad.left + (daily.length <= 1 ? innerW / 2 : (i / (daily.length - 1)) * innerW);
  const y = (v) => (isPosition
    ? pad.top + ((v - top) / Math.max(1, scaleMax - top)) * innerH
    : pad.top + innerH - (v / scaleMax) * innerH);
  // Days without a position (not shown in Google) are skipped in the position line
  const shown = daily.map((d, i) => ({ d, i })).filter(({ d }) => !isPosition || d.impressions > 0);
  const path = shown.map(({ d, i }, n) => `${n ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[metric]).toFixed(1)}`).join(' ');
  const baseline = y(isPosition ? scaleMax : 0);
  const area = shown.length ? `${path} L${x(shown[shown.length - 1].i).toFixed(1)},${baseline} L${x(shown[0].i).toFixed(1)},${baseline} Z` : '';
  const ticks = isPosition ? [1, Math.round((1 + scaleMax) / 2), scaleMax] : [0, scaleMax / 2, scaleMax];
  const labelEvery = Math.max(1, Math.ceil(daily.length / 7));

  function onMove(event) {
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    const i = Math.round(((px - pad.left) / innerW) * (daily.length - 1));
    setHover(Math.min(daily.length - 1, Math.max(0, i)));
  }

  const point = hover !== null ? daily[hover] : null;
  return (
    <div>
      <div className="flex flex-wrap gap-1 bg-gray-100 p-1 rounded-full w-fit mb-4">
        {METRICS.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMetric(m.key)}
            className={`text-[11px] font-black uppercase tracking-wider px-3 py-1.5 rounded-full transition-all cursor-pointer ${metric === m.key ? 'bg-white text-emerald-700 shadow' : 'text-gray-500 hover:text-gray-800'}`}
          >
            {m.label}
          </button>
        ))}
      </div>
      {!daily.length ? (
        <p className="text-sm text-gray-400">No search data for these dates yet.</p>
      ) : (
        <div className="relative">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto select-none"
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
            role="img"
            aria-label={`${METRICS.find((m) => m.key === metric).label} per day`}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="#f1f5f9" strokeWidth="1" />
                <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#94a3b8">{metricText[metric](t)}</text>
              </g>
            ))}
            {daily.map((d, i) => (i % labelEvery === 0 || i === daily.length - 1) && (
              <text key={d.date} x={x(i)} y={height - 8} textAnchor={i === daily.length - 1 && daily.length > 1 ? 'end' : i === 0 && daily.length > 1 ? 'start' : 'middle'} fontSize="11" fill="#94a3b8">{shortDate(d.date)}</text>
            ))}
            {area && <path d={area} fill="#047857" opacity="0.08" />}
            <path d={path} fill="none" stroke="#047857" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {shown.length === 1 && <circle cx={x(shown[0].i)} cy={y(shown[0].d[metric])} r="4" fill="#047857" />}
            {point && (!isPosition || point.impressions > 0) && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerH} stroke="#cbd5e1" strokeWidth="1" />
                <circle cx={x(hover)} cy={y(point[metric])} r="5" fill="#047857" stroke="#fff" strokeWidth="2" />
              </g>
            )}
            <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="transparent" />
          </svg>
          {point && (
            <div
              className="absolute top-0 pointer-events-none bg-gray-900 text-white text-xs rounded-xl px-3 py-2 shadow-lg whitespace-nowrap"
              style={{ left: `${(x(hover) / width) * 100}%`, transform: `translateX(${hover > daily.length / 2 ? '-105%' : '5%'})` }}
            >
              <div className="font-bold">{new Date(`${point.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</div>
              <div>{num(point.clicks)} clicks · shown {num(point.impressions)} times</div>
              <div>Click rate {pct(point.ctr)} · position {position(point.position)}</div>
            </div>
          )}
          {isPosition && <p className="text-xs text-gray-400 mt-1">1 is the top of Google; higher on the chart is better.</p>}
        </div>
      )}
    </div>
  );
}

// Clicks now against the period before: "+3", "−2", "new"
function ClickChange({ row }) {
  if (!row.previous) return row.clicks > 0 ? <span className="block text-[10px] font-bold text-emerald-700">new</span> : null;
  const change = Math.round(row.clicks - row.previous.clicks);
  if (!change) return null;
  return <span className={`block text-[10px] font-bold ${change > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{change > 0 ? `+${change}` : `−${-change}`}</span>;
}

// A sortable table of searches, pages or search → page pairs: the first 15, "Show all" for the rest,
// and a filter box. Click a column heading to sort by it (again to reverse).
const COLUMNS = [
  { key: 'clicks', label: 'Clicks', firstDown: true },
  { key: 'impressions', label: 'Shown', firstDown: true },
  { key: 'ctr', label: 'Click rate', firstDown: true },
  { key: 'position', label: 'Position', firstDown: false } // 1 is the top of Google, so smallest first
];
const ROWS_SHOWN = 15;
function SearchTable({ rows, label, heading, empty, showChange = false, sortKey = 'clicks' }) {
  const [sort, setSort] = useState({ key: sortKey, down: COLUMNS.find((c) => c.key === sortKey).firstDown });
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState('');
  const sorted = useMemo(() => {
    const words = filter.trim().toLowerCase();
    const list = words ? rows.filter((r) => label.text(r).toLowerCase().includes(words)) : [...rows];
    const sign = sort.down ? -1 : 1;
    return list.sort((a, b) => sign * (a[sort.key] - b[sort.key]) || b.clicks - a.clicks || b.impressions - a.impressions);
  }, [rows, label, sort, filter]);
  if (!rows.length) return <p className="text-sm text-gray-400">{empty}</p>;
  const visible = showAll || filter ? sorted : sorted.slice(0, ROWS_SHOWN);
  const sortBy = (column) => setSort((s) => (s.key === column.key ? { key: s.key, down: !s.down } : { key: column.key, down: column.firstDown }));
  return (
    <div>
      {rows.length > ROWS_SHOWN && (
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={`Search all ${num(rows.length)}...`}
          className="w-full mb-3 px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-400"
        />
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-100">
              <th className="py-2 pr-3 font-black">{heading}</th>
              {COLUMNS.map((column) => (
                <th key={column.key} className="py-2 px-2 last:pr-0 font-black text-right whitespace-nowrap">
                  <button type="button" onClick={() => sortBy(column)} className={`uppercase tracking-wider hover:text-emerald-700 cursor-pointer ${sort.key === column.key ? 'text-emerald-700' : ''}`}>
                    {column.label}{sort.key === column.key ? (sort.down ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <tr key={i} className="border-b border-gray-50 last:border-0 align-top">
                <td className="py-2 pr-3 text-gray-800 break-words">{label.render ? label.render(r) : label.text(r)}</td>
                <td className="py-2 px-2 text-right tabular-nums font-bold">{num(r.clicks)}{showChange && <ClickChange row={r} />}</td>
                <td className="py-2 px-2 text-right tabular-nums">{num(r.impressions)}</td>
                <td className="py-2 px-2 text-right tabular-nums text-gray-500">{pct(r.ctr)}</td>
                <td className="py-2 pl-2 text-right tabular-nums text-gray-500">{position(r.position)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filter && !sorted.length && <p className="text-sm text-gray-400 py-3">Nothing matches "{filter}".</p>}
      {!filter && rows.length > ROWS_SHOWN && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-3 text-xs font-black uppercase tracking-wider text-emerald-700 hover:text-emerald-900 cursor-pointer">
          {showAll ? 'Show fewer' : `Show all ${num(rows.length)}`}
        </button>
      )}
    </div>
  );
}

const QUERY_LABEL = { text: (r) => r.name };
const PAGE_LABEL = { text: (r) => pageName(r.name) };
const PAIR_LABEL = {
  text: (r) => `${r.query} ${r.page}`,
  render: (r) => (
    <>
      <span className="block">{r.query}</span>
      <span className="block text-xs text-gray-400">→ {pageName(r.page)}</span>
    </>
  )
};

const dateTime = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

export default function SearchConsole({ apiUrl }) {
  const [selection, setSelection] = useState({ preset: '28', days: 28 });
  const [type, setType] = useState('web');
  const [showCustom, setShowCustom] = useState(false);
  const [customStart, setCustomStart] = useState(() => todayIso());
  const [customEnd, setCustomEnd] = useState(() => todayIso());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const range = selection.days
      ? `days=${selection.days}`
      : `start=${encodeURIComponent(selection.start)}&end=${encodeURIComponent(selection.end)}`;
    fetch(`${apiUrl}/api/site-analytics/search?${range}&type=${type}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Failed to load Search Console');
        return body;
      })
      .then((body) => { if (!cancelled) setData(body); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [apiUrl, selection, type]);

  function choose(next) {
    if (next.preset === selection.preset && next.days === selection.days && next.start === selection.start && next.end === selection.end) return;
    setLoading(true);
    setError('');
    setSelection(next);
  }
  function chooseType(next) {
    if (next === type) return;
    setLoading(true);
    setError('');
    setType(next);
  }
  function applyCustom(event) {
    event.preventDefault();
    if (!customStart || !customEnd) return setError('Choose a From and To date.');
    if (customStart > customEnd) return setError('The From date must be on or before the To date.');
    choose({ start: customStart, end: customEnd });
  }

  // Searches on page 1-2 of Google but not near the top: a better title or page could win clicks
  const nearlyThere = useMemo(() => (data?.queries || [])
    .filter((q) => q.position >= 4 && q.position <= 20 && q.impressions >= 3)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 15), [data]);
  const totalDeviceClicks = (data?.devices || []).reduce((sum, d) => sum + d.impressions, 0);

  const t = data?.totals || {};
  const b = data?.previousTotals || {};
  const tabButton = (active) => `text-xs font-black uppercase tracking-wider px-4 py-2 rounded-full transition-all cursor-pointer ${active ? 'bg-white text-emerald-700 shadow' : 'text-gray-500 hover:text-gray-800'}`;

  if (!loading && data && !data.configured) {
    return (
      <div className="bg-white rounded-3xl border border-amber-200 p-8 shadow-sm max-w-3xl">
        <div className="flex items-center gap-3 mb-3">
          <AlertTriangle className="w-6 h-6 text-amber-500" />
          <h3 className="text-lg font-black text-gray-900">Search Console is not connected here</h3>
        </div>
        <p className="text-sm text-gray-600">
          Search Console uses the same Google service account as Google Analytics (GA_SERVICE_ACCOUNT_JSON on the server).
          It is set up on the live server; a local server without that key shows this message.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="bg-white/80 p-4 rounded-2xl border border-gray-100 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex flex-wrap bg-gray-100 p-1 rounded-2xl sm:rounded-full gap-1">
          {RANGES.map((r) => (
            <button key={r.id} type="button" onClick={() => { setShowCustom(false); choose({ preset: r.id, days: r.days }); }} className={tabButton(selection.preset === r.id && !showCustom)}>
              {r.label}
            </button>
          ))}
          <button type="button" onClick={() => setShowCustom(true)} className={tabButton(showCustom || !selection.preset)}>Custom</button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap bg-gray-100 p-1 rounded-2xl sm:rounded-full gap-1">
            {TYPES.map((option) => (
              <button key={option.id} type="button" onClick={() => chooseType(option.id)} className={tabButton(type === option.id)}>{option.label}</button>
            ))}
          </div>
          {loading && <span className="flex items-center gap-2 text-sm text-gray-500"><RefreshCw className="w-4 h-4 animate-spin" /> Loading…</span>}
        </div>
      </div>

      {showCustom && (
        <form onSubmit={applyCustom} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex flex-wrap items-end gap-4">
          <label className="text-xs font-black uppercase tracking-wider text-gray-500">
            From
            <input type="date" value={customStart} max={customEnd || todayIso()} onChange={(e) => setCustomStart(e.target.value)} className="block mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm font-semibold text-gray-800 normal-case tracking-normal" />
          </label>
          <label className="text-xs font-black uppercase tracking-wider text-gray-500">
            To
            <input type="date" value={customEnd} min={customStart} max={todayIso()} onChange={(e) => setCustomEnd(e.target.value)} className="block mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm font-semibold text-gray-800 normal-case tracking-normal" />
          </label>
          <button type="submit" className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full">Show</button>
        </form>
      )}

      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl p-4 text-sm">{error}</div>}
      {data?.error && (
        <div className="flex gap-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-2xl p-4">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{data.error}</span>
        </div>
      )}

      {data?.configured && !data.error && (
        <>
          <p className="text-sm text-gray-600 px-1">
            Showing <strong>{rangeText(data.start, data.end)}</strong>
            <span className="text-gray-400"> · compared with {rangeText(data.previousStart, data.previousEnd)} · Google shares search data 2–3 days late</span>
          </p>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Kpi icon={MousePointerClick} label="Clicks from Google" value={num(t.clicks)} now={t.clicks} before={b.clicks} hint="Times someone clicked your site in Google search results" />
            <Kpi icon={Eye} label="Shown in Google" value={num(t.impressions)} now={t.impressions} before={b.impressions} hint="Times your site appeared in Google search results (impressions)" />
            <Kpi icon={Percent} label="Click rate" value={pct(t.ctr)} now={t.ctr} before={b.ctr} format={(v) => pct(v)} hint="Clicks per time shown (CTR)" />
            <Kpi icon={Trophy} label="Avg. position" value={position(t.position)} now={t.position} before={b.position} format={position} lowerIsBetter hint="Average place in Google results. 1 is the top; lower is better." />
          </div>

          <Card title="Per day" subtitle="Hover the chart to see each day">
            <DailyChart daily={data.daily} />
          </Card>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card title="Top searches" subtitle="What people typed into Google before seeing you. Green / red: clicks against the period before.">
              <SearchTable rows={data.queries} label={QUERY_LABEL} heading="Search" showChange empty="No searches for these dates yet." />
            </Card>
            <Card title="Top pages" subtitle="Which of your pages Google shows and people click">
              <SearchTable rows={data.pages} label={PAGE_LABEL} heading="Page" showChange empty="No pages for these dates yet." />
            </Card>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card title="Nearly at the top" subtitle="Searches where you are on page 1–2 of Google but not in the top 3, most often shown first. A clearer title or more on the page can win these clicks.">
              <SearchTable rows={nearlyThere} label={QUERY_LABEL} heading="Search" sortKey="impressions" empty="None for these dates." />
            </Card>
            <Card title="Search → page" subtitle="Which page Google showed for each search">
              <SearchTable rows={data.queryPages} label={PAIR_LABEL} heading="Search → page" empty="No data for these dates yet." />
            </Card>
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            <Card title="Countries" subtitle="Times shown in Google, by country">
              <BarList
                rows={data.countries.slice(0, 15)}
                valueKey="impressions"
                labelOf={(r) => countryName(r.country)}
                extra={(r) => `· ${num(r.clicks)} clicks`}
              />
            </Card>
            <Card title="Devices" subtitle="Times shown in Google, by device">
              <BarList
                rows={data.devices}
                valueKey="impressions"
                labelOf={(r) => DEVICE_LABELS[r.device] || r.device}
                extra={(r) => `(${totalDeviceClicks ? pct(r.impressions / totalDeviceClicks, 0) : '0%'}) · ${num(r.clicks)} clicks`}
              />
            </Card>
            <Card title="How you appear" subtitle="Special Google results your pages showed in (product details, review stars, videos…)">
              {data.appearance.length ? (
                <BarList rows={data.appearance} valueKey="impressions" labelOf={(r) => APPEARANCE[r.appearance] || r.appearance.replace(/_/g, ' ').toLowerCase()} extra={(r) => `· ${num(r.clicks)} clicks`} />
              ) : (
                <p className="text-sm text-gray-400">Only plain results for these dates.</p>
              )}
            </Card>
          </div>

          <Card title="Sitemaps" subtitle="The page lists Google reads to find your pages">
            {data.sitemaps.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-100">
                      <th className="py-2 pr-3 font-black">Sitemap</th>
                      <th className="py-2 px-2 font-black text-right">Pages listed</th>
                      <th className="py-2 px-2 font-black text-right">Submitted</th>
                      <th className="py-2 px-2 font-black text-right">Last read by Google</th>
                      <th className="py-2 pl-2 font-black text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sitemaps.map((map) => (
                      <tr key={map.path} className="border-b border-gray-50 last:border-0">
                        <td className="py-2 pr-3 text-gray-800 break-all">{map.path}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{num(map.submitted)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-gray-500">{dateTime(map.lastSubmitted)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-gray-500">{dateTime(map.lastDownloaded)}</td>
                        <td className="py-2 pl-2 text-right font-bold">
                          {map.errors ? <span className="text-red-600">{map.errors} error{map.errors === 1 ? '' : 's'}</span>
                            : map.warnings ? <span className="text-amber-700">{map.warnings} warning{map.warnings === 1 ? '' : 's'}</span>
                              : map.isPending ? <span className="text-gray-500">Waiting</span>
                                : <span className="text-emerald-700">OK</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-gray-400">No sitemap submitted in Search Console.</p>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
