import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowRight, CakeSlice, CalendarClock, Check, Citrus, Copy, Gift, MessageCircle, Minus, Plus, ShoppingCart, Wine } from 'lucide-react';
import SiteImg from '../SiteImg';
import { useCart } from '../../context/CartContext';
import { BAKING_PLANS, SPICE_KIT, PLUM_CAKE_RECIPE, PLUM_CAKE_SPICES, gramsText, recipeText, spoonText } from '../../data/plumCakeSpices';

// Interactive parts of the plum cake spices article: the five spices, the spice mix
// calculator and the Christmas baking plan. The spice details are in data/plumCakeSpices.js.

const ARTICLE_URL = 'https://www.idukkiorigins.com/blog/kerala-christmas-plum-cake-spices';

// ---------- The five spices ----------

export function FiveSpices() {
  const [index, setIndex] = useState(0);
  const spice = PLUM_CAKE_SPICES[index];
  const go = (i) => setIndex((i + PLUM_CAKE_SPICES.length) % PLUM_CAKE_SPICES.length);

  return (
    <div
      className="not-prose my-10 rounded-3xl border border-amber-100 bg-white shadow-sm overflow-hidden"
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') go(index + 1);
        if (event.key === 'ArrowLeft') go(index - 1);
      }}
    >
      <div className="grid grid-cols-5 gap-1 sm:gap-3 px-2 py-4 sm:p-5 bg-amber-50 border-b border-amber-100" role="tablist" aria-label="The five plum cake spices">
        {PLUM_CAKE_SPICES.map((s, i) => {
          const current = i === index;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={current}
              onClick={() => go(i)}
              className="group flex flex-col items-center gap-2 cursor-pointer"
            >
              <span
                className={`block w-14 h-14 sm:w-20 sm:h-20 rounded-full overflow-hidden ring-2 ring-offset-2 ring-offset-amber-50 transition-all duration-300 ${
                  current ? 'ring-emerald-600 scale-105 shadow-md' : 'ring-transparent opacity-70 group-hover:opacity-100'
                }`}
              >
                <SiteImg
                  size="thumb"
                  src={s.image}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                  style={{ objectPosition: s.focus, transform: `scale(${s.zoom})`, transformOrigin: s.focus }}
                />
              </span>
              <span className={`text-[11px] sm:text-sm font-extrabold leading-tight ${current ? 'text-emerald-800' : 'text-gray-500'}`}>{s.name}</span>
            </button>
          );
        })}
      </div>

      <div className="grid md:grid-cols-2" role="tabpanel" aria-label={spice.name}>
        <div className="relative h-56 sm:h-64 md:h-auto md:min-h-[380px] overflow-hidden bg-stone-100">
          <SiteImg
            key={spice.id}
            size="web"
            src={spice.image}
            alt={spice.imageAlt}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover animate-[fadeIn_.5s_ease]"
            style={{ objectPosition: spice.focus }}
          />
          <span className="absolute top-4 left-4 rounded-full bg-white/90 backdrop-blur px-3 py-1 text-xs font-black text-emerald-800 shadow">
            {index + 1} of {PLUM_CAKE_SPICES.length}
          </span>
        </div>

        <div key={spice.id} className="p-6 sm:p-8 flex flex-col animate-[fadeIn_.4s_ease]">
          <p className="text-xs font-extrabold uppercase tracking-widest text-amber-700">{spice.role}</p>
          <h3 className="mt-1 text-2xl font-black text-gray-900">{spice.name}</h3>
          <p className="mt-0.5 text-sm font-semibold text-gray-500">
            {spice.local} · <span lang="ml">{spice.malayalam}</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {spice.notes.map((note) => (
              <span key={note} className="rounded-full bg-amber-50 border border-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                {note}
              </span>
            ))}
          </div>
          <p className="mt-4 text-gray-600 leading-relaxed">{spice.text}</p>
          <p className="mt-4 rounded-2xl bg-emerald-50 border border-emerald-100 px-4 py-3 text-sm text-emerald-900">
            <strong>In one cake</strong> (250 g flour): {spoonText(spice.tspPerCake)} ground, about {gramsText(spice.tspPerCake * spice.gramsPerTsp)}
          </p>
          <p className="mt-3 rounded-2xl bg-amber-50 border border-amber-100 p-4 text-sm font-medium text-amber-900">
            <strong>Tip:</strong> {spice.tip}
          </p>
          <div className="mt-auto pt-6 flex flex-wrap items-center justify-between gap-3">
            {spice.slug ? (
              <Link to={`/product/${spice.slug}`} className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-700 hover:text-emerald-900">
                Shop our {spice.name.toLowerCase()} <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => go(index + 1)}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Next spice <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Spice mix calculator ----------

const STRENGTHS = [
  { id: 'gentle', label: 'Gentle', factor: 0.6, hint: 'Lightly spiced; good for children.' },
  { id: 'classic', label: 'Classic', factor: 1, hint: 'Warm and well balanced: our choice.' },
  { id: 'festive', label: 'Festive', factor: 1.4, hint: 'Dark and strongly spiced.' }
];
const FLOUR_STEP = 125; // 1 cup of flour
const FLOUR_MIN = 125;
const FLOUR_MAX = 3000;

const flourText = (grams) => `${grams.toLocaleString('en-IN')} g`;
const cupsText = (grams) => `${grams / 125} cup${grams === 125 ? '' : 's'}`;

// A glass jar filled with layers of the five ground spices, in proportion
function SpiceJar({ rows }) {
  const total = rows.reduce((sum, r) => sum + r.tsp, 0);
  const top = 50;
  const bottom = 167;
  const heights = rows.map((r) => (r.tsp / total) * (bottom - top));
  const layers = rows.map((r, i) => {
    const below = heights.slice(0, i).reduce((sum, h) => sum + h, 0);
    return { ...r, h: heights[i], y: bottom - below - heights[i] };
  });
  const label = `Spice jar: ${rows.map((r) => `${Math.round((r.tsp / total) * 100)}% ${r.name.toLowerCase()}`).join(', ')}`;

  return (
    <svg viewBox="0 0 120 176" className="w-full h-auto" role="img" aria-label={label}>
      <defs>
        <clipPath id="plum-jar-inside">
          <rect x="13" y="32" width="94" height="135" rx="15" />
        </clipPath>
        <pattern id="plum-jar-grain" width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.7" fill="#fff" opacity="0.25" />
          <circle cx="4.5" cy="4.5" r="0.6" fill="#000" opacity="0.12" />
        </pattern>
      </defs>
      <rect x="30" y="18" width="60" height="12" rx="3" fill="#f5ece0" stroke="#d6c3a8" strokeWidth="2" />
      <rect x="24" y="4" width="72" height="17" rx="5" fill="#9a3412" />
      <rect x="24" y="15" width="72" height="3" fill="#7c2d12" />
      <rect x="8" y="27" width="104" height="145" rx="20" fill="#ffffff" fillOpacity="0.65" stroke="#d6c3a8" strokeWidth="2" />
      <g clipPath="url(#plum-jar-inside)">
        {layers.map((l) => (
          <rect key={l.id} x="13" y={l.y} width="94" height={l.h + 0.5} fill={l.color} />
        ))}
        <rect x="13" y={top} width="94" height={bottom - top} fill="url(#plum-jar-grain)" />
        {layers.slice(1).map((l) => (
          <line key={l.id} x1="13" x2="107" y1={l.y + l.h} y2={l.y + l.h} stroke="#fff7ed" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        ))}
      </g>
      <rect x="17" y="46" width="7" height="96" rx="3.5" fill="#fff" opacity="0.45" />
    </svg>
  );
}

export function SpiceMixCalculator() {
  const [flour, setFlour] = useState(250);
  const [strengthId, setStrengthId] = useState('classic');
  const strength = STRENGTHS.find((s) => s.id === strengthId);
  const scale = (flour / 250) * strength.factor;

  // Spoons are rounded to ⅛ tsp, and the total adds up the rounded spoons so the list sums correctly
  const rows = PLUM_CAKE_SPICES.map((s) => {
    const exact = s.tspPerCake * scale;
    return { ...s, tsp: Math.max(1, Math.round(exact * 8)) / 8, grams: exact * s.gramsPerTsp };
  });
  const totalTsp = rows.reduce((sum, r) => sum + r.tsp, 0);
  const totalGrams = rows.reduce((sum, r) => sum + r.grams, 0);

  const listText = [
    'Kerala plum cake spice mix',
    `For ${flourText(flour)} flour (about ${cupsText(flour)}), ${strength.label.toLowerCase()} strength:`,
    ...rows.map((r) => `${r.name}: ${spoonText(r.tsp)} (${gramsText(r.grams)})`),
    `Total: ${spoonText(totalTsp)} (${gramsText(totalGrams)})`,
    'Grind the whole spices fresh on baking day.',
    ARTICLE_URL
  ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(listText);
      toast.success('Spice list copied');
    } catch {
      toast.error('Could not copy the list');
    }
  };

  const stepButton = 'w-11 h-11 shrink-0 rounded-xl bg-amber-50 text-amber-900 hover:bg-amber-100 flex items-center justify-center disabled:opacity-30 cursor-pointer disabled:cursor-default';

  return (
    <div className="not-prose my-10 rounded-3xl bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-100 p-5 sm:p-8">
      <p className="text-xs font-extrabold uppercase tracking-widest text-amber-800">Try it: your spice mix</p>
      <p className="mt-1 text-sm text-gray-600">Set the flour in your recipe and how spiced you like your cake.</p>

      <div className="mt-5 grid sm:grid-cols-2 gap-4">
        <div>
          <p className="mb-2 text-xs font-bold text-gray-500">Flour in your recipe</p>
          <div className="flex items-center gap-2 rounded-2xl bg-white border border-amber-100 p-1.5">
            <button
              type="button"
              onClick={() => setFlour((f) => Math.max(FLOUR_MIN, f - FLOUR_STEP))}
              disabled={flour <= FLOUR_MIN}
              aria-label="Less flour"
              className={stepButton}
            >
              <Minus className="w-4 h-4" />
            </button>
            <div className="flex-1 text-center" aria-live="polite">
              <p className="text-xl font-black text-gray-900 leading-tight">{flourText(flour)}</p>
              <p className="text-xs font-semibold text-gray-400">about {cupsText(flour)}</p>
            </div>
            <button
              type="button"
              onClick={() => setFlour((f) => Math.min(FLOUR_MAX, f + FLOUR_STEP))}
              disabled={flour >= FLOUR_MAX}
              aria-label="More flour"
              className={stepButton}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-bold text-gray-500">Strength</p>
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white border border-amber-100 p-1.5" role="radiogroup" aria-label="Strength">
            {STRENGTHS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === strengthId}
                onClick={() => setStrengthId(s.id)}
                className={`rounded-xl px-2 h-11 text-sm font-extrabold transition-colors cursor-pointer ${
                  s.id === strengthId ? 'bg-emerald-700 text-white shadow' : 'text-gray-600 hover:bg-amber-50'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-500">{strength.hint}</p>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-[96px_1fr] sm:grid-cols-[140px_1fr] gap-4 sm:gap-8 items-center">
        <SpiceJar rows={rows} />
        <ul className="divide-y divide-amber-100/80">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <span className="w-3 h-3 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-extrabold text-gray-900">{r.name}</span>
                {r.slug && (
                  <Link to={`/product/${r.slug}`} className="text-[11px] font-bold text-emerald-700 hover:underline">
                    Shop
                  </Link>
                )}
              </span>
              <span className="text-right">
                <span className="block text-sm font-black text-gray-900">{spoonText(r.tsp)}</span>
                <span className="block text-[11px] font-semibold text-gray-400">{gramsText(r.grams)}</span>
              </span>
            </li>
          ))}
          <li className="flex items-center justify-between gap-3 pt-3">
            <span className="text-sm font-black text-gray-900">Total</span>
            <span className="text-right">
              <span className="block text-sm font-black text-emerald-800">{spoonText(totalTsp)}</span>
              <span className="block text-[11px] font-semibold text-gray-400">{gramsText(totalGrams)}</span>
            </span>
          </li>
        </ul>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-2 rounded-full bg-white border border-amber-200 px-4 py-2 text-sm font-bold text-gray-800 hover:border-emerald-300 cursor-pointer"
        >
          <Copy className="w-4 h-4" /> Copy the list
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(listText)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
        >
          <MessageCircle className="w-4 h-4" /> Send on WhatsApp
        </a>
      </div>
      <p className="mt-4 text-xs text-gray-500">
        Level measuring spoons. A home recipe for one cake usually uses 125 to 250 g (1 to 2 cups) of flour.
      </p>
    </div>
  );
}

// ---------- Christmas Spice Kit ----------
// One button that puts the smallest pack of each kit spice in the cart, at the shop's own prices.
// A spice that is out of stock is left out of the kit; with none in stock the kit is hidden.

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const KIT_SLUGS = SPICE_KIT.slugs;
const KIT_WEIGHT = SPICE_KIT.weight;
const FREE_DELIVERY_FROM = 500; // as in the cart drawer
const rupees = (amount) => `₹${Math.round(amount).toLocaleString('en-IN')}`;
const spiceName = (slug) => PLUM_CAKE_SPICES.find((s) => s.slug === slug)?.name || slug;

// The article shows the kit twice; both share one request for the shop's products. The answer is
// kept for 5 minutes (like the server's product cache); a failed request is not kept.
const PRODUCTS_FOR = 5 * 60 * 1000;
let shopProducts = null;
let shopProductsAt = 0;
function loadShopProducts() {
  if (!shopProducts || Date.now() - shopProductsAt > PRODUCTS_FOR) {
    shopProductsAt = Date.now();
    shopProducts = fetch(`${API_URL}/api/products`)
      .then((res) => (res.ok ? res.json() : []))
      .catch(() => []);
    shopProducts.then((list) => {
      if (!Array.isArray(list) || !list.length) shopProducts = null;
    });
  }
  return shopProducts;
}

export function SpiceKit() {
  const { addToCart } = useCart();
  const [products, setProducts] = useState(null); // null while loading

  useEffect(() => {
    let cancelled = false;
    loadShopProducts()
      .then((list) => {
        if (cancelled) return;
        const bySlug = new Map((Array.isArray(list) ? list : []).map((p) => [p.slug, p]));
        setProducts(KIT_SLUGS.map((slug) => bySlug.get(slug)).filter((p) => p && p.stock >= 0.1));
      })
      .catch(() => !cancelled && setProducts([]));
    return () => {
      cancelled = true;
    };
  }, []);

  if (products && products.length === 0) return null;
  const total = (products || []).reduce((sum, p) => sum + p.price, 0);
  const names = (products || KIT_SLUGS.map((slug) => ({ slug }))).map((p) => spiceName(p.slug));
  const namesText = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];

  const addKit = () => {
    products.forEach((p) => addToCart(p, KIT_WEIGHT, p.price));
    toast.success(`Christmas Spice Kit added: ${namesText.toLowerCase()}`, {
      style: { borderRadius: '10px', background: '#333', color: '#fff' }
    });
  };

  return (
    <div className="not-prose my-10 rounded-3xl bg-emerald-950 text-white p-5 sm:p-8">
      <div className="grid sm:grid-cols-[auto_1fr] gap-6 sm:gap-8 items-center">
        <div className="flex justify-center -space-x-4">
          {(products || KIT_SLUGS.map((slug) => ({ id: slug }))).map((p, i, packs) => (
            <div
              key={p.id}
              className="w-20 h-24 sm:w-24 sm:h-28 rounded-2xl bg-white p-1.5 ring-4 ring-emerald-950 shadow-lg"
              style={{ transform: `rotate(${(i - (packs.length - 1) / 2) * 6}deg)` }}
            >
              {p.images?.[0] || p.image ? (
                <SiteImg size="thumb" src={p.images?.[0] || p.image} alt={`${p.name} pack`} loading="lazy" decoding="async" className="w-full h-full object-contain" />
              ) : (
                <div className="w-full h-full rounded-xl bg-gray-100 animate-pulse" />
              )}
            </div>
          ))}
        </div>

        <div>
          <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-emerald-300">
            <Gift className="w-4 h-4" /> Christmas Spice Kit
          </p>
          <h3 className="mt-2 text-2xl font-black leading-tight">
            {namesText}, {KIT_WEIGHT.replace('g', ' g')} each
          </h3>
          <p className="mt-2 text-sm text-emerald-50/80 leading-relaxed">
            Whole spices for your plum cake, straight from our farmers in Idukki. Enough for dozens of cakes.
          </p>
          {products && (
            <p className="mt-2 text-xs text-emerald-100/60">
              {products.map((p) => `${spiceName(p.slug)}${p.slug === 'nutmeg-flower' ? ' (nutmeg flower)' : ''} ${rupees(p.price)}`).join(' · ')}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
            {products ? (
              <p className="text-3xl font-black">{rupees(total)}</p>
            ) : (
              <span className="h-9 w-24 rounded-lg bg-white/10 animate-pulse" aria-label="Loading price" />
            )}
            {products && total >= FREE_DELIVERY_FROM && (
              <span className="rounded-full bg-emerald-800 px-3 py-1 text-xs font-bold text-emerald-100">Free delivery</span>
            )}
          </div>
          <button
            type="button"
            onClick={addKit}
            disabled={!products}
            className="mt-4 w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-amber-400 px-6 py-3 font-extrabold text-emerald-950 hover:bg-amber-300 disabled:opacity-50 cursor-pointer disabled:cursor-default"
          >
            <ShoppingCart className="w-5 h-5" />
            {!products || products.length === KIT_SLUGS.length ? `Add all ${KIT_SLUGS.length} spices to cart` : `Add ${products.length === 1 ? 'it' : `these ${products.length}`} to cart`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Recipe ----------
// The recipe card, with the same rum / alcohol-free choice as the baking plan. Readers can tick off
// ingredients and steps as they go (kept only while the page is open).

export function RecipeCard() {
  const [planId, setPlanId] = useState('rum');
  const [ticked, setTicked] = useState(() => new Set());
  const recipe = PLUM_CAKE_RECIPE;
  const toggle = (key) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const facts = [
    ['Makes', `${recipe.makes}, about ${recipe.slices} slices`],
    ['Prep', `${recipe.prepMinutes} min`],
    ['Bake', '1¼–1½ hours'],
    ['Soak', planId === 'rum' ? 'A day or more' : '1–2 days, in the fridge']
  ];

  return (
    <div className="not-prose my-10 rounded-3xl border border-amber-100 bg-white shadow-sm overflow-hidden">
      <div className="bg-amber-50 p-5 sm:p-8">
        <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-amber-800">
          <CakeSlice className="w-4 h-4" /> Recipe
        </p>
        <h3 className="mt-2 text-2xl sm:text-3xl font-black text-gray-900">{recipe.name}</h3>
        <p className="mt-2 text-sm sm:text-base text-gray-600 leading-relaxed">{recipe.description}</p>
        <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
          {facts.map(([label, value]) => (
            <div key={label} className="rounded-2xl bg-white border border-amber-100 px-3 py-2">
              <dt className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">{label}</dt>
              <dd className="text-sm font-bold text-gray-900 leading-snug">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 inline-grid grid-cols-2 gap-1 rounded-2xl bg-white border border-amber-100 p-1" role="radiogroup" aria-label="Recipe version">
          {PLANS.map((p) => {
            const Icon = p.icon;
            const current = p.id === planId;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={current}
                onClick={() => setPlanId(p.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  current ? 'bg-emerald-700 text-white shadow' : 'text-gray-600 hover:bg-amber-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="sm:hidden">{p.short}</span>
                <span className="hidden sm:inline">{p.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid md:grid-cols-[2fr_3fr] gap-8 p-5 sm:p-8">
        <div>
          <h4 className="text-lg font-black text-gray-900">Ingredients</h4>
          {recipe.groups.map((group) => (
            <div key={group.title} className="mt-4">
              <p className="text-xs font-extrabold uppercase tracking-wider text-gray-400">{group.title}</p>
              <ul className="mt-2 space-y-2">
                {group.items.map((item, i) => {
                  const key = `i-${group.title}-${i}`;
                  const on = ticked.has(key);
                  return (
                    <li key={key}>
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input type="checkbox" checked={on} onChange={() => toggle(key)} className="mt-1 w-4 h-4 shrink-0 accent-emerald-600 cursor-pointer" />
                        <span className={`text-sm leading-relaxed ${on ? 'text-gray-400 line-through' : 'text-gray-700'}`}>
                          {recipeText(item, planId)}
                          {item.href && (
                            <a href={item.href} className="ml-1.5 font-bold text-emerald-700 hover:underline whitespace-nowrap">
                              Open the mixer
                            </a>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <div>
          <h4 className="text-lg font-black text-gray-900">Method</h4>
          <p className="mt-1 text-xs text-gray-400">Tap a step when it is done.</p>
          <ol className="mt-4 space-y-3">
            {recipe.steps.map((step, i) => {
              const key = `s-${i}`;
              const done = ticked.has(key);
              return (
                <li key={key} id={`recipe-step-${i + 1}`} className="scroll-mt-28">
                  <button
                    type="button"
                    onClick={() => toggle(key)}
                    aria-pressed={done}
                    className={`w-full flex items-start gap-3 rounded-2xl p-3 text-left transition-colors cursor-pointer ${done ? 'bg-gray-50' : 'hover:bg-amber-50/60'}`}
                  >
                    <span
                      className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-black ${
                        done ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {done ? <Check className="w-4 h-4" /> : i + 1}
                    </span>
                    <span className={done ? 'opacity-50' : ''}>
                      <span className="block font-extrabold text-gray-900">{step.title}</span>
                      <span className="mt-0.5 block text-sm text-gray-600 leading-relaxed">{recipeText(step.text, planId)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}

// ---------- Christmas baking plan ----------
// The plans and their steps are in data/plumCakeSpices.js

const PLAN_ICONS = { rum: Wine, juice: Citrus };
const PLANS = BAKING_PLANS.map((plan) => ({ ...plan, icon: PLAN_ICONS[plan.id] }));

const DAY_MS = 24 * 60 * 60 * 1000;

// Days from today until the coming Christmas (0 on Christmas Day)
function countdown(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let year = today.getFullYear();
  if (today > new Date(year, 11, 25)) year += 1;
  return { year, days: Math.round((new Date(year, 11, 25) - today) / DAY_MS) };
}

const shortDate = (date) => date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function dateRange(start, end) {
  if (start.getMonth() === end.getMonth()) return `${start.getDate()}–${shortDate(end)}`;
  return `${shortDate(start)} – ${shortDate(end)}`;
}

function joinTitles(steps) {
  const titles = steps.map((s) => s.title.toLowerCase());
  return titles.length > 1 ? `${titles.slice(0, -1).join(', ')} and ${titles[titles.length - 1]}` : titles[0];
}

export function BakingTimeline() {
  const [planId, setPlanId] = useState('rum');
  const plan = PLANS.find((p) => p.id === planId);
  const { year, days } = countdown();
  const afterChristmas = year > new Date().getFullYear(); // 26–31 December: counting to next year's Christmas
  const before = (n) => new Date(year, 11, 25 - n);
  const statusOf = (step) => (days > step.from ? 'later' : days < step.to ? 'past' : 'now');

  const now = plan.steps.filter((s) => statusOf(s) === 'now');
  const next = plan.steps.find((s) => statusOf(s) === 'later');
  let message;
  if (days === 0) message = 'Time to cut the cake. We hope it is a good one.';
  else if (afterChristmas) message = `We hope this year’s cake was a good one. This plan starts again on ${shortDate(before(plan.steps[0].from))} ${year}, so bookmark this page.`;
  else if (days > 60) message = `It’s a little early. This plan starts on ${shortDate(before(plan.steps[0].from))}, so bookmark this page and come back then.`;
  else {
    message = [
      now.length ? `Right now: ${joinTitles(now)}.` : '',
      next ? `Next: ${next.title.toLowerCase()}, from ${shortDate(before(next.from))}.` : ''
    ].filter(Boolean).join(' ');
  }

  return (
    <div className="not-prose my-10 rounded-3xl bg-white border border-emerald-100 shadow-sm p-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-widest text-emerald-700">
          <CalendarClock className="w-4 h-4" /> Your plum cake plan
        </p>
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-gray-50 border border-gray-100 p-1" role="radiogroup" aria-label="Plan">
          {PLANS.map((p) => {
            const Icon = p.icon;
            const current = p.id === planId;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={current}
                onClick={() => setPlanId(p.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  current ? 'bg-emerald-700 text-white shadow' : 'text-gray-600 hover:bg-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="sm:hidden">{p.short}</span>
                <span className="hidden sm:inline">{p.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 rounded-2xl bg-gradient-to-r from-emerald-800 to-emerald-700 p-5 text-white flex items-center gap-5">
        <div className="text-center shrink-0">
          {days === 0 || afterChristmas ? (
            <Gift className="w-12 h-12 mx-auto" aria-hidden="true" />
          ) : (
            <p className="text-5xl font-black leading-none">{days}</p>
          )}
          <p className="mt-1 text-[11px] font-extrabold uppercase tracking-widest text-emerald-200">
            {days === 0 ? 'Today' : afterChristmas ? 'Next year' : days === 1 ? 'day to go' : 'days to go'}
          </p>
        </div>
        <div className="min-w-0">
          <p className="font-black text-lg leading-snug">
            {days === 0 ? 'Happy Christmas!' : afterChristmas ? 'Bake it again next year' : `Christmas ${year}`}
          </p>
          <p className="mt-1 text-sm text-emerald-50/90 leading-relaxed">{message}</p>
        </div>
      </div>

      <ol className="mt-6">
        {plan.steps.map((step, i) => {
          const status = statusOf(step);
          const last = i === plan.steps.length - 1;
          return (
            <li key={`${plan.id}-${step.id}`} className={`relative pl-12 ${last ? '' : 'pb-6'}`}>
              {!last && <span className="absolute left-4 top-9 bottom-0 w-0.5 -translate-x-1/2 bg-emerald-100" aria-hidden="true" />}
              <span
                className={`absolute left-0 top-0 w-8 h-8 rounded-full flex items-center justify-center text-xs font-black ${
                  status === 'now' ? 'bg-emerald-600 text-white ring-4 ring-emerald-100' : status === 'past' ? 'bg-gray-100 text-gray-400' : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {i + 1}
              </span>
              <div className={status === 'past' ? 'opacity-60' : ''}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h4 className="font-extrabold text-gray-900">{step.title}</h4>
                  {status !== 'later' && (
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${status === 'now' ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      {status === 'now' ? 'Now' : 'Past'}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs font-bold text-amber-700">{dateRange(before(step.from), before(step.to))}</p>
                <p className="mt-1 text-sm text-gray-600 leading-relaxed">{step.text}</p>
              </div>
              {status === 'past' && step.late && days > 0 && (
                <p className="mt-2 rounded-xl bg-amber-50 border border-amber-100 px-3 py-2 text-xs font-semibold text-amber-900">{step.late}</p>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-6 text-xs text-gray-400">Timings are a guide; follow your own recipe for baking times and temperatures.</p>
    </div>
  );
}
