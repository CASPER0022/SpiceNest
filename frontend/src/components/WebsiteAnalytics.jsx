// Admin dashboard "Google Analytics" tab: Google Analytics (GA4) figures, fetched by the backend
import { useEffect, useMemo, useRef, useState } from 'react';
import { Users, UserPlus, Eye, ShoppingBag, Percent, Clock, Radio, RefreshCw, AlertTriangle, Repeat, Layers, MousePointerClick, Trophy } from 'lucide-react';

// Quick ranges. "days" = the last N days up to today; Yesterday is sent as a one-day custom range.
const RANGES = [
  { id: 'today', label: 'Today', days: 1 },
  { id: 'yesterday', label: 'Yesterday', yesterday: true },
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '28', label: 'Last 28 days', days: 28 },
  { id: '90', label: 'Last 90 days', days: 90 }
];

const FUNNEL_LABELS = {
  view_item: 'Viewed a product',
  add_to_cart: 'Added to cart',
  begin_checkout: 'Started checkout',
  purchase: 'Bought'
};

const DEVICE_LABELS = { mobile: 'Mobile', desktop: 'Computer', tablet: 'Tablet' };

const num = (value) => Math.round(value || 0).toLocaleString('en-IN');
const pct = (value, digits = 1) => `${((value || 0) * 100).toFixed(digits)}%`;
const ratio = (value) => (value || 0).toFixed(1);
const rupees = (value) => `₹${Math.round(value || 0).toLocaleString('en-IN')}`;
function duration(seconds) {
  const s = Math.round(seconds || 0);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}
const shortDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const longDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const hourLabel = (hour) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
// Today's date in India, as YYYY-MM-DD (the date picker's format)
const todayIso = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const yesterdayIso = () => new Date(Date.now() + 5.5 * 3600 * 1000 - 86400000).toISOString().slice(0, 10);

// The selection a quick-range button stands for
function presetSelection(range) {
  if (range.yesterday) {
    const day = yesterdayIso();
    return { preset: range.id, start: day, end: day };
  }
  return { preset: range.id, days: range.days };
}
const rangeText = (start, end) => (start === end ? longDate(start) : `${shortDate(start)} – ${longDate(end)}`);

function Card({ title, subtitle, children, className = '' }) {
  return (
    <div className={`bg-white rounded-3xl border border-gray-100 p-6 shadow-sm ${className}`}>
      <div className="mb-5">
        <h3 className="text-sm font-black uppercase tracking-wider text-gray-800">{title}</h3>
        {subtitle && <p className="text-xs text-gray-500 mt-1">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

// Headline number with the change against the previous period of the same length
function Kpi({ icon: Icon, label, value, now, before, format = num, hint, lowerIsBetter = false }) {
  let change = null;
  if (before > 0) change = (now - before) / before;
  else if (now > 0) change = null;
  const up = change !== null && change >= 0;
  const good = lowerIsBetter ? !up || change === 0 : up;
  return (
    <div className="bg-white rounded-3xl border border-gray-100 p-5 shadow-sm" title={hint}>
      <div className="flex items-center gap-2 text-gray-500">
        <Icon className="w-4 h-4" />
        <span className="text-[11px] font-black uppercase tracking-wider">{label}</span>
      </div>
      <div className="text-3xl font-black text-gray-900 mt-2 tabular-nums">{value}</div>
      <div className="text-xs mt-1 text-gray-500">
        {change === null ? (
          <span>no earlier data</span>
        ) : (
          <>
            <span className={`font-bold ${good ? 'text-emerald-700' : 'text-red-600'}`}>
              {up ? '▲' : '▼'} {Math.abs(change * 100).toFixed(0)}%
            </span>{' '}
            vs previous ({format(before)})
          </>
        )}
      </div>
    </div>
  );
}

// Visitors over time: one line, per day (or per hour for a single day). Hover shows the numbers.
function TimelineChart({ timeline }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const points = timeline.points;
  const hourly = timeline.unit === 'hour';
  const width = 800;
  const height = 220;
  const pad = { top: 16, right: 12, bottom: 28, left: 36 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(5, ...points.map((d) => d.activeUsers));
  const niceMax = Math.ceil(max / 5) * 5;
  const x = (i) => pad.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v) => pad.top + innerH - (v / niceMax) * innerH;
  const path = points.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.activeUsers).toFixed(1)}`).join(' ');
  const area = `${path} L${x(points.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const ticks = [0, niceMax / 2, niceMax];
  const labelEvery = Math.max(1, Math.ceil(points.length / (hourly ? 8 : 7)));
  const axisLabel = (p) => (hourly ? hourLabel(p.key) : shortDate(p.key));
  const tooltipLabel = (p) => (hourly
    ? `${hourLabel(p.key)} – ${hourLabel((p.key + 1) % 24)}`
    : new Date(`${p.key}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }));

  function onMove(event) {
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    const i = Math.round(((px - pad.left) / innerW) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  }

  if (!points.length) return <p className="text-sm text-gray-400">No data yet.</p>;
  const point = hover !== null ? points[hover] : null;
  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={hourly ? 'Visitors per hour' : 'Visitors per day'}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="#f1f5f9" strokeWidth="1" />
            <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#94a3b8">{num(t)}</text>
          </g>
        ))}
        {points.map((p, i) => (i % labelEvery === 0 || i === points.length - 1) && (
          <text key={p.key} x={x(i)} y={height - 8} textAnchor="middle" fontSize="11" fill="#94a3b8">{axisLabel(p)}</text>
        ))}
        <path d={area} fill="#047857" opacity="0.08" />
        <path d={path} fill="none" stroke="#047857" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.length === 1 && <circle cx={x(0)} cy={y(points[0].activeUsers)} r="4" fill="#047857" />}
        {point && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerH} stroke="#cbd5e1" strokeWidth="1" />
            <circle cx={x(hover)} cy={y(point.activeUsers)} r="5" fill="#047857" stroke="#fff" strokeWidth="2" />
          </g>
        )}
        <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="transparent" />
      </svg>
      {point && (
        <div
          className="absolute top-0 pointer-events-none bg-gray-900 text-white text-xs rounded-xl px-3 py-2 shadow-lg whitespace-nowrap"
          style={{ left: `${(x(hover) / width) * 100}%`, transform: `translateX(${hover > points.length / 2 ? '-105%' : '5%'})` }}
        >
          <div className="font-bold">{tooltipLabel(point)}</div>
          <div>{num(point.activeUsers)} visitors · {num(point.sessions)} visits</div>
        </div>
      )}
    </div>
  );
}

// Horizontal bar list: label, bar, value. Bars share one scale within the list.
function BarList({ rows, valueKey, labelOf, formatValue = num, extra, titleOf }) {
  const max = Math.max(1, ...rows.map((r) => r[valueKey]));
  if (!rows.length) return <p className="text-sm text-gray-400">No data yet.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((row, i) => (
        <li key={i} className="text-sm" title={`${titleOf ? titleOf(row) : labelOf(row)}: ${formatValue(row[valueKey])}`}>
          <div className="flex justify-between gap-3 mb-1">
            <span className="text-gray-700 truncate">{labelOf(row)}</span>
            <span className="font-bold text-gray-900 tabular-nums shrink-0">
              {formatValue(row[valueKey])}
              {extra && <span className="font-normal text-gray-500"> {extra(row)}</span>}
            </span>
          </div>
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div className="h-full bg-emerald-700 rounded-full" style={{ width: `${(row[valueKey] / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Funnel({ steps }) {
  const top = Math.max(1, steps[0]?.users || 0);
  return (
    <ol className="space-y-4">
      {steps.map((step, i) => {
        const previous = i > 0 ? steps[i - 1].users : null;
        const kept = previous ? step.users / previous : null;
        return (
          <li key={step.event}>
            <div className="flex justify-between text-sm mb-1">
              <span className="font-semibold text-gray-800">{i + 1}. {FUNNEL_LABELS[step.event]}</span>
              <span className="tabular-nums">
                <span className="font-black text-gray-900">{num(step.users)}</span>
                <span className="text-gray-500"> people</span>
              </span>
            </div>
            <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-700 rounded-full" style={{ width: `${(step.users / top) * 100}%` }} />
            </div>
            {kept !== null && (
              <div className="text-xs text-gray-500 mt-1">{pct(kept, 0)} of the step before</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// Google search (Search Console): how people find the shop on Google
function SearchSection({ search, singleDay }) {
  if (!search || !search.configured) return null;
  if (search.error) {
    return (
      <Card title="Google search" subtitle="From Google Search Console">
        <div className="flex gap-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-2xl p-4">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{search.error}</span>
        </div>
      </Card>
    );
  }
  const t = search.totals;
  const b = search.previousTotals;
  const position = (v) => (v ? v.toFixed(1) : '–');
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h2 className="text-lg font-black text-gray-900">Google search</h2>
          <p className="text-xs text-gray-500">From Google Search Console: how people find you on Google</p>
        </div>
        {singleDay && (
          <p className="text-xs text-amber-700 bg-amber-50 px-3 py-1.5 rounded-full">Google shares search data 2–3 days late, so a single recent day may show little.</p>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi icon={MousePointerClick} label="Clicks from Google" value={num(t.clicks)} now={t.clicks} before={b.clicks} hint="Times someone clicked your site in Google search results" />
        <Kpi icon={Eye} label="Shown in Google" value={num(t.impressions)} now={t.impressions} before={b.impressions} hint="Times your site appeared in Google search results (impressions)" />
        <Kpi icon={Percent} label="Click rate" value={pct(t.ctr)} now={t.ctr} before={b.ctr} format={(v) => pct(v)} hint="Clicks per time shown (CTR)" />
        <Kpi icon={Trophy} label="Avg. position" value={position(t.position)} now={t.position} before={b.position} format={position} lowerIsBetter hint="Average place in Google results. 1 is the top; lower is better." />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card title="Top searches" subtitle="What people typed into Google before finding you">
          <SearchTable rows={search.queries} labelOf={(r) => r.query} empty="No searches yet for these dates." />
        </Card>
        <Card title="Top pages in Google" subtitle="Which pages get the clicks from Google">
          <SearchTable rows={search.pages} labelOf={(r) => (r.page === '/' ? 'Home' : r.page)} empty="No pages yet for these dates." />
        </Card>
      </div>
    </div>
  );
}

function SearchTable({ rows, labelOf, empty }) {
  if (!rows.length) return <p className="text-sm text-gray-400">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-100">
            <th className="py-2 pr-3 font-black">Search / page</th>
            <th className="py-2 px-2 font-black text-right">Clicks</th>
            <th className="py-2 px-2 font-black text-right">Shown</th>
            <th className="py-2 pl-2 font-black text-right">Position</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-gray-50 last:border-0">
              <td className="py-2 pr-3 text-gray-800 break-words">{labelOf(r)}</td>
              <td className="py-2 px-2 text-right tabular-nums font-bold">{num(r.clicks)}</td>
              <td className="py-2 px-2 text-right tabular-nums">{num(r.impressions)}</td>
              <td className="py-2 pl-2 text-right tabular-nums text-gray-500">{r.position.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SetupSteps() {
  return (
    <div className="bg-white rounded-3xl border border-amber-200 p-8 shadow-sm max-w-3xl">
      <div className="flex items-center gap-3 mb-4">
        <AlertTriangle className="w-6 h-6 text-amber-500" />
        <h3 className="text-lg font-black text-gray-900">Connect Google Analytics</h3>
      </div>
      <p className="text-sm text-gray-600 mb-4">
        This tab reads your Google Analytics figures. It needs a one-time connection on the server:
      </p>
      <ol className="list-decimal pl-5 space-y-2 text-sm text-gray-700">
        <li>In Google Cloud Console, create a project, turn on the <strong>Google Analytics Data API</strong>, and create a <strong>service account</strong> with a JSON key.</li>
        <li>In Google Analytics: Admin → Property access management → add the service account's email as a <strong>Viewer</strong>.</li>
        <li>In Google Analytics: Admin → Property details, copy the numeric <strong>Property ID</strong>.</li>
        <li>On Render (backend → Environment), add <code className="bg-gray-100 px-1 rounded">GA_PROPERTY_ID</code> and <code className="bg-gray-100 px-1 rounded">GA_SERVICE_ACCOUNT_JSON</code> (the whole key file), then redeploy.</li>
      </ol>
    </div>
  );
}

export default function WebsiteAnalytics({ apiUrl }) {
  // A quick range ({ preset, days } or { preset, start, end }) or a custom range ({ start, end })
  const [selection, setSelection] = useState(() => presetSelection(RANGES.find((r) => r.id === '28')));
  const [showCustom, setShowCustom] = useState(false);
  const [customStart, setCustomStart] = useState(() => todayIso());
  const [customEnd, setCustomEnd] = useState(() => todayIso());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const query = selection.days
      ? `days=${selection.days}`
      : `start=${encodeURIComponent(selection.start)}&end=${encodeURIComponent(selection.end)}`;
    fetch(`${apiUrl}/api/site-analytics?${query}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Failed to load website analytics');
        return body;
      })
      .then((body) => { if (!cancelled) setData(body); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [apiUrl, selection]);

  function choose(next) {
    const same = next.preset === selection.preset && next.days === selection.days
      && next.start === selection.start && next.end === selection.end;
    if (same) return;
    setLoading(true);
    setError('');
    setSelection(next);
  }

  function applyCustom(event) {
    event.preventDefault();
    if (!customStart || !customEnd) return setError('Choose a From and To date.');
    if (customStart > customEnd) return setError('The From date must be on or before the To date.');
    choose({ start: customStart, end: customEnd });
  }

  const totals = data?.totals || {};
  const before = data?.previousTotals || {};
  const conversion = (t) => (t.sessions ? t.ecommercePurchases / t.sessions : 0);
  const visitsPerVisitor = (t) => (t.activeUsers ? t.sessions / t.activeUsers : 0);
  const pagesPerVisit = (t) => (t.sessions ? t.screenPageViews / t.sessions : 0);
  const totalDeviceUsers = useMemo(() => (data?.devices || []).reduce((sum, d) => sum + d.activeUsers, 0), [data]);

  if (!loading && data && !data.configured) return <SetupSteps />;

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Range + live visitors */}
      <div className="bg-white/80 p-4 rounded-2xl border border-gray-100 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex flex-wrap bg-gray-100 p-1 rounded-2xl sm:rounded-full gap-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => { setShowCustom(false); choose(presetSelection(r)); }}
              className={`text-xs font-black uppercase tracking-wider px-4 py-2 rounded-full transition-all ${
                selection.preset === r.id && !showCustom ? 'bg-white text-emerald-700 shadow' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {r.label}
            </button>
          ))}
          <button
            onClick={() => setShowCustom(true)}
            className={`text-xs font-black uppercase tracking-wider px-4 py-2 rounded-full transition-all ${
              showCustom || !selection.preset ? 'bg-white text-emerald-700 shadow' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Custom
          </button>
        </div>
        <div className="flex items-center gap-4 text-sm">
          {data?.liveVisitors !== null && data?.liveVisitors !== undefined && (
            <span className="flex items-center gap-2 bg-emerald-50 text-emerald-800 font-bold px-3 py-1.5 rounded-full">
              <Radio className="w-4 h-4" /> {num(data.liveVisitors)} on the site now
            </span>
          )}
          {loading && <span className="flex items-center gap-2 text-gray-500"><RefreshCw className="w-4 h-4 animate-spin" /> Loading…</span>}
          {!loading && data?.generatedAt && (
            <span className="text-xs text-gray-400">Updated {new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>
          )}
        </div>
      </div>

      {showCustom && (
        <form onSubmit={applyCustom} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex flex-wrap items-end gap-4">
          <label className="text-xs font-black uppercase tracking-wider text-gray-500">
            From
            <input
              type="date"
              value={customStart}
              max={customEnd || todayIso()}
              onChange={(e) => setCustomStart(e.target.value)}
              className="block mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm font-semibold text-gray-800 normal-case tracking-normal"
            />
          </label>
          <label className="text-xs font-black uppercase tracking-wider text-gray-500">
            To
            <input
              type="date"
              value={customEnd}
              min={customStart}
              max={todayIso()}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="block mt-1 border border-gray-200 rounded-xl px-3 py-2 text-sm font-semibold text-gray-800 normal-case tracking-normal"
            />
          </label>
          <button type="submit" className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full">
            Show
          </button>
        </form>
      )}

      {data?.configured && data.start && (
        <p className="text-sm text-gray-600 px-1">
          Showing <strong>{rangeText(data.start, data.end)}</strong>
          <span className="text-gray-400"> · compared with {rangeText(data.previousStart, data.previousEnd)}</span>
        </p>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl p-4 text-sm">{error}</div>
      )}

      {data?.configured && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Kpi icon={Users} label="Visitors" value={num(totals.activeUsers)} now={totals.activeUsers} before={before.activeUsers} hint="People who visited the site" />
            <Kpi icon={UserPlus} label="New visitors" value={num(totals.newUsers)} now={totals.newUsers} before={before.newUsers} hint="First-time visitors" />
            <Kpi icon={Eye} label="Page views" value={num(totals.screenPageViews)} now={totals.screenPageViews} before={before.screenPageViews} />
            <Kpi icon={ShoppingBag} label="Orders" value={num(totals.ecommercePurchases)} now={totals.ecommercePurchases} before={before.ecommercePurchases} hint="Purchases Google Analytics saw. Visitors who block tracking are not counted, so this can be lower than your real orders." />
            <Kpi icon={Percent} label="Conversion" value={pct(conversion(totals))} now={conversion(totals)} before={conversion(before)} format={(v) => pct(v)} hint="Orders per visit" />
            <Kpi icon={Clock} label="Avg. visit" value={duration(totals.averageSessionDuration)} now={totals.averageSessionDuration} before={before.averageSessionDuration} format={duration} hint="Average time spent per visit" />
            <Kpi icon={Repeat} label="Visits per visitor" value={ratio(visitsPerVisitor(totals))} now={visitsPerVisitor(totals)} before={visitsPerVisitor(before)} format={ratio} hint="How many times each visitor came, on average. Higher means people come back." />
            <Kpi icon={Layers} label="Pages per visit" value={ratio(pagesPerVisit(totals))} now={pagesPerVisit(totals)} before={pagesPerVisit(before)} format={ratio} hint="How many pages people look at in one visit. Higher means they browse more." />
          </div>

          <Card
            title={data.timeline.unit === 'hour' ? 'Visitors per hour' : 'Visitors per day'}
            subtitle={data.timeline.unit === 'hour' ? 'Hover the chart to see each hour (India time)' : 'Hover the chart to see each day'}
          >
            <TimelineChart timeline={data.timeline} />
          </Card>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card title="Shopping funnel" subtitle="How many people reached each step. Big drops show where buyers give up.">
              <Funnel steps={data.funnel} />
            </Card>
            <Card title="Where visitors come from" subtitle="Visits by type of source, with orders">
              <BarList
                rows={data.channels}
                valueKey="sessions"
                labelOf={(r) => r.sessionDefaultChannelGroup}
                extra={(r) => (r.ecommercePurchases ? `· ${num(r.ecommercePurchases)} orders` : '')}
              />
            </Card>
          </div>

          <SearchSection search={data.search} singleDay={data.days === 1} />

          <Card title="Products" subtitle="Which spices people look at, add to cart and buy">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-100">
                    <th className="py-2 pr-4 font-black">Product</th>
                    <th className="py-2 px-3 font-black text-right">Viewed</th>
                    <th className="py-2 px-3 font-black text-right">Added to cart</th>
                    <th className="py-2 px-3 font-black text-right">Cart rate</th>
                    <th className="py-2 px-3 font-black text-right">Bought</th>
                    <th className="py-2 pl-3 font-black text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.products.length === 0 && (
                    <tr><td colSpan="6" className="py-4 text-gray-400">No product data yet.</td></tr>
                  )}
                  {data.products.map((p) => (
                    <tr key={p.itemName} className="border-b border-gray-50 last:border-0">
                      <td className="py-2.5 pr-4 font-semibold text-gray-800">{p.itemName}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{num(p.itemsViewed)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{num(p.itemsAddedToCart)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-gray-500">{p.itemsViewed ? pct(p.itemsAddedToCart / p.itemsViewed, 0) : '–'}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{num(p.itemsPurchased)}</td>
                      <td className="py-2.5 pl-3 text-right tabular-nums font-bold">{rupees(p.itemRevenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid lg:grid-cols-3 gap-6">
            <Card title="Top sources" subtitle="Google, Instagram, WhatsApp…">
              <BarList rows={data.sources} valueKey="sessions" labelOf={(r) => (r.sessionSource === '(direct)' ? 'Typed / bookmarked' : r.sessionSource)} />
            </Card>
            <Card title="Top content" subtitle="Page views, by page">
              <BarList
                rows={data.pages}
                valueKey="screenPageViews"
                labelOf={(r) => (r.pagePath === '/' ? 'Home' : r.pageTitle || r.pagePath)}
                titleOf={(r) => r.pagePath}
              />
            </Card>
            <Card title="Top cities" subtitle="Visitors, and share of all visitors">
              <BarList
                rows={data.cities}
                valueKey="activeUsers"
                labelOf={(r) => (r.city === '(not set)' ? 'Unknown' : `${r.city}${r.region && r.region !== '(not set)' ? `, ${r.region}` : ''}`)}
                extra={(r) => (totals.activeUsers ? `(${pct(r.activeUsers / totals.activeUsers)})` : '')}
              />
            </Card>
          </div>

          <Card title="Devices" subtitle="Share of visitors">
            <BarList
              rows={data.devices}
              valueKey="activeUsers"
              labelOf={(r) => DEVICE_LABELS[r.deviceCategory] || r.deviceCategory}
              extra={(r) => (totalDeviceUsers ? `(${pct(r.activeUsers / totalDeviceUsers, 0)})` : '')}
            />
          </Card>
        </>
      )}
    </div>
  );
}
