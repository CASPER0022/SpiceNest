import { Droplet, Flower2, Sparkles, Hexagon, Sun, Coffee, Cherry, Home, Wind, IndianRupee } from 'lucide-react';

// The story section of the small bee honey page (product slug 'small-bee-honey'), shown under the
// product details in warm honey colours. Loaded on its own, only on this product's page.
// Wording is about the honey and how it is made, without health claims (FSSAI rules for food).

// Gold honeycomb lines, drawn over the dark hero band
const HONEYCOMB = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="97" viewBox="0 0 56 97"><path d="M28 0 L56 16.2 L56 48.5 L28 64.7 L0 48.5 L0 16.2 Z M28 64.7 L28 97" fill="none" stroke="#fbbf24" stroke-width="1.2"/></svg>'
)}")`;

const QUICK_FACTS = [
  { value: 'No sting', text: 'These tiny bees cannot sting at all' },
  { value: '≈ 4 mm', text: 'Each bee is smaller than a grain of rice' },
  { value: 'Resin pots', text: 'Honey is kept in little pots, not wax combs' },
  { value: 'A few hundred g', text: 'All one colony makes in a whole year' }
];

const TASTE = [
  { icon: Droplet, title: 'Light and runny', text: 'Much thinner than the honey you know. It pours almost like a syrup and soaks right into food.' },
  { icon: Sparkles, title: 'Sweet with a gentle tang', text: 'A bright, slightly sour note sits under the sweetness, which is how people recognise real cheruthen.' },
  { icon: Flower2, title: 'Floral and woody', text: 'It carries the scent of the small forest flowers the bees visit and of the resin their pots are made from.' }
];

const STEPS = [
  { title: 'Colonies in Idukki', text: 'Reji looks after colonies of stingless bees in the green hills of Idukki, where they forage on wild and garden flowers.' },
  { title: 'Drop by drop', text: 'The bees store their honey in tiny pots of wax and plant resin, filling them a few drops at a time.' },
  { title: 'Collected by hand', text: 'When the pots are full, the honey is gently drained from them by hand, leaving the bees enough to live on.' },
  { title: 'Strained and bottled', text: 'The honey is strained and filled into jars as it is. Nothing is added to it.' }
];

const ENJOY = [
  { icon: Cherry, text: 'A spoonful on its own, to taste the tang' },
  { icon: Coffee, text: 'Stirred into warm (not hot) water, tea or lemon juice' },
  { icon: Flower2, text: 'Over fruit, curd, dosa or pancakes' },
  { icon: Home, text: 'Kept in a small bottle at home, as Kerala families have long done' }
];

const GOOD_TO_KNOW = [
  {
    icon: Wind,
    title: 'A little fizz is natural',
    text: 'Small bee honey holds more water than regular honey, so it can ferment slowly. Some bubbles or a sourer taste over time are part of its nature.'
  },
  {
    icon: Sun,
    title: 'Keep it cool and dry',
    text: 'Store the jar in a cool, dry place away from sunlight; it does not need the fridge. Close the lid tightly and always use a dry spoon.'
  },
  {
    icon: IndianRupee,
    title: 'Why it costs more',
    text: 'A colony of these tiny bees makes only a few hundred grams in a year, and every drop is collected by hand.'
  }
];

export default function SmallBeeHoney() {
  return (
    <section className="mt-12 md:mt-16 space-y-10 md:space-y-14" aria-labelledby="cheruthen-heading">
      {/* Hero band: dark honey brown with a gold honeycomb */}
      <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#3a1d05] via-[#6b3409] to-[#b45309] text-amber-50 shadow-xl shadow-amber-900/20">
        <div className="absolute inset-0 opacity-[0.13]" style={{ backgroundImage: HONEYCOMB, backgroundSize: '56px 97px' }} aria-hidden="true" />
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-amber-300/30 blur-3xl" aria-hidden="true" />
        <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.15fr_1fr] lg:items-center lg:gap-12 lg:p-14">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-200/10 px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-amber-200">
              <Hexagon size={14} aria-hidden="true" /> Cheruthen <span lang="ml" className="normal-case tracking-normal">ചെറുതേൻ</span>
            </p>
            <h2 id="cheruthen-heading" className="mt-4 text-3xl sm:text-4xl lg:text-5xl font-black leading-tight tracking-tight text-white">
              Honey from Kerala’s tiny stingless bees
            </h2>
            <p className="mt-4 text-base sm:text-lg leading-relaxed text-amber-100/90">
              Small bee honey comes from bees so small they are easy to miss: they cannot sting, they nest in tree hollows and
              wooden or bamboo hives, and they visit the little flowers that bigger honeybees pass by. Because they make so little of it,
              it has always been a rare, treasured honey in Kerala homes.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:gap-4">
            {QUICK_FACTS.map(({ value, text }) => (
              <div key={value} className="rounded-2xl border border-amber-200/20 bg-white/10 p-4 sm:p-5 backdrop-blur-sm">
                <dt className="text-xl sm:text-2xl font-black text-amber-300 leading-tight">{value}</dt>
                <dd className="mt-1.5 text-xs sm:text-sm leading-snug text-amber-50/85">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Taste */}
      <div>
        <h2 className="text-2xl md:text-3xl font-black tracking-tight text-[#3a1d05]">What it tastes like</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {TASTE.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-3xl border border-amber-200/70 bg-gradient-to-b from-amber-50 to-white p-6 shadow-sm">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400 text-amber-950 shadow-md shadow-amber-400/30">
                <Icon size={22} aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-lg font-black text-gray-900">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-gray-600">{text}</p>
            </div>
          ))}
        </div>
      </div>

      {/* From the bees to the jar */}
      <div className="rounded-[2rem] bg-[#fff8eb] p-6 sm:p-10 border border-amber-100">
        <h2 className="text-2xl md:text-3xl font-black tracking-tight text-[#3a1d05]">From Reji’s bees to your jar</h2>
        <ol className="relative mt-8 grid gap-6 md:grid-cols-4 md:gap-5">
          {/* the line joining the steps (computers) */}
          <div className="absolute left-7 right-7 top-7 hidden h-0.5 bg-gradient-to-r from-amber-300 via-amber-400 to-amber-300 md:block" aria-hidden="true" />
          {STEPS.map(({ title, text }, i) => (
            <li key={title} className="relative flex gap-4 md:block">
              <span className="relative flex h-14 w-14 shrink-0 items-center justify-center" aria-hidden="true">
                <Hexagon size={56} strokeWidth={1.5} className="absolute inset-0 fill-amber-400 text-amber-500" />
                <span className="relative text-lg font-black text-amber-950">{i + 1}</span>
              </span>
              <div className="md:mt-4">
                <h3 className="text-base font-black text-gray-900">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-gray-600">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* How to enjoy it, and good to know */}
      <div className="grid gap-6 lg:grid-cols-[1fr_1.25fr]">
        <div className="rounded-[2rem] bg-gradient-to-br from-amber-400 to-amber-500 p-6 sm:p-8 text-amber-950 shadow-lg shadow-amber-500/20">
          <h2 className="text-2xl font-black tracking-tight">How to enjoy it</h2>
          <ul className="mt-5 space-y-3">
            {ENJOY.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 rounded-2xl bg-white/35 px-4 py-3 text-sm font-semibold leading-snug">
                <Icon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-[2rem] border border-amber-100 bg-white p-6 sm:p-8 shadow-sm">
          <h2 className="text-2xl font-black tracking-tight text-[#3a1d05]">Good to know</h2>
          <div className="mt-5 space-y-5">
            {GOOD_TO_KNOW.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base font-black text-gray-900">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-gray-600">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
