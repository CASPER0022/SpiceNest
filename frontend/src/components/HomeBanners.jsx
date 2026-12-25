import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { BANNERS } from '../data/homeBanners';
import { shopCategory } from '../data/collections';
import { webSrc, phoneSrc } from '../utils/images';
import { priceLine } from '../utils/priceLine';

const FACTS = ['Hand-picked in Idukki', 'Whole spices, nothing blended in', 'Shipped across India', 'FSSAI registered'];

// The banners at the top of the home page, one after another (data/homeBanners.js).
// Phones: the words above the picture, in a banner with the shape of the phone photo.
// Tablets and computers: the words on the left, the picture on the right, one screen high (less on
// narrow or very short ones), with a strip of short facts along the bottom.
export default function HomeBanners({ products }) {
  const [current, setCurrent] = useState(0);
  // Photos are downloaded only when needed: the banner on screen, the next one, and those already shown
  const [shown, setShown] = useState(() => new Set([0]));
  const next = (current + 1) % BANNERS.length;
  const goTo = (index) => {
    setShown((before) => (before.has(index) ? before : new Set(before).add(index)));
    setCurrent(index);
  };

  // Narrows a little and rounds its corners as the page scrolls down
  const [scrolled, setScrolled] = useState(0); // 0 at the top, 1 after 400 px
  useEffect(() => {
    const onScroll = () => requestAnimationFrame(() => setScrolled(Math.min(window.scrollY / 400, 1)));
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <section
      aria-label="Highlights"
      className="group/banners relative overflow-hidden bg-[#ccdab9] aspect-[1170/1380] min-h-100 max-md:w-full md:aspect-auto md:min-h-0 md:h-[max(30rem,min(100vh,53vw))] md:flex md:flex-col"
      style={{ clipPath: `inset(0% ${scrolled * 4}% 0% ${scrolled * 4}% round ${scrolled * 48}px)` }}
    >
      <div className="relative h-full md:h-auto md:flex-1">
        {BANNERS.map((banner, index) => {
          const active = index === current;
          const Title = index === 0 ? 'h1' : 'h2';
          const price = priceLine(products, (product) => (banner.product ? product.slug === banner.product : shopCategory(product) === banner.category));
          return (
            <div
              key={banner.id}
              className={`absolute inset-0 transition-[opacity,visibility] duration-1000 ease-in-out ${active ? 'opacity-100' : 'opacity-0 invisible'} ${banner.dark ? 'text-white' : 'text-[#12301f]'}`}
              style={{ background: banner.background }}
            >
              {(active || index === next || shown.has(index)) && (
                <picture>
                  <source media="(min-width: 768px)" srcSet={webSrc(banner.photo.computer)} />
                  <img
                    src={phoneSrc(banner.photo.phone)}
                    alt=""
                    fetchPriority={index === 0 ? 'high' : 'low'}
                    className="absolute inset-0 h-full w-full object-cover object-bottom md:object-right"
                  />
                </picture>
              )}

              <div className="relative h-full max-w-7xl mx-auto px-[5vw] pt-[calc(3.75rem+4vw)] md:px-6 lg:px-8 md:pt-[4.75rem] md:pb-9 md:flex md:flex-col md:items-start md:justify-center">
                <Title className="whitespace-pre-line font-black tracking-tight leading-[1.1] md:leading-[1.05] text-[min(7.4vw,3rem)] max-w-[10.8em] md:text-[min(3.7vw,9vh)] wide:text-[min(4vw,9vh,5.25rem)] md:max-w-[8.6em]">
                  {banner.title}
                </Title>
                <p className="hidden md:block mt-[min(1.4vw,2vh)] max-w-[20em] text-balance font-medium leading-normal text-[clamp(0.9375rem,1.45vw,1.625rem)]">{banner.text}</p>
                {/* the line keeps its height while the prices load */}
                <p className="mt-[1.2vw] md:mt-[min(1.2vw,1.8vh)] min-h-[1.375em] font-bold leading-snug text-[min(4vw,1.5rem)] md:text-[clamp(1rem,1.55vw,1.75rem)]">{price}</p>
                <Link
                  to={banner.to || `/product/${banner.product}`}
                  className={`mt-[2.4vw] md:mt-[min(1.8vw,2.8vh)] inline-flex items-center gap-2.5 rounded-full px-5 py-2.5 md:px-7 md:py-3 wide:px-9 wide:py-4 text-[0.9375rem] md:text-base wide:text-xl font-bold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 ${
                    banner.dark
                      ? 'bg-white text-[#12301f] hover:bg-emerald-50 focus-visible:outline-white'
                      : 'bg-[#0b5137] text-white hover:bg-[#08402b] focus-visible:outline-[#0b5137]'
                  }`}
                >
                  {banner.button}
                  <ArrowRight size={18} strokeWidth={2.5} aria-hidden="true" className={banner.dark ? 'text-emerald-700' : ''} />
                </Link>
              </div>
            </div>
          );
        })}

        {/* One bar per banner. The current one fills up in 5 seconds, then the next banner comes.
            It waits while the keyboard is on a banner; with reduced motion the banners only change by hand */}
        <div className="absolute inset-x-0 bottom-1.5 md:bottom-[min(1.4vw,2vh)] max-w-7xl mx-auto md:px-6 lg:px-8 flex justify-center md:justify-start pointer-events-none">
          {/* Phones: on a dark pill, so the bars show on every photo */}
          <div className="relative flex px-1.5 md:px-0 md:gap-2 pointer-events-auto max-md:before:absolute max-md:before:inset-x-0 max-md:before:inset-y-[3px] max-md:before:rounded-full max-md:before:bg-[#12271e]/55">
            {BANNERS.map((banner, index) => (
              <button
                key={banner.id}
                type="button"
                onClick={() => goTo(index)}
                aria-label={`Banner ${index + 1} of ${BANNERS.length}: ${banner.title.replace('\n', ' ')}`}
                aria-current={index === current}
                className={`relative px-[3px] md:px-0 py-2.5 cursor-pointer rounded focus-visible:outline-2 text-white ${BANNERS[current].dark ? '' : 'md:text-[#12301f]'}`}
              >
                <span className="block h-[3px] w-[min(5.6vw,2.5rem)] md:w-[clamp(1.75rem,3vw,3.5rem)] overflow-hidden rounded-full bg-current/35 md:bg-current/25">
                  {index === current && (
                    <span
                      onAnimationEnd={() => goTo(next)}
                      className="block h-full rounded-full bg-current animate-[bannerFill_5s_linear_forwards] motion-reduce:animate-none group-has-[:focus-visible]/banners:[animation-play-state:paused]"
                    />
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="hidden md:block bg-[#12271e] text-white">
        {/* The extra space on the right keeps the last words clear of the round WhatsApp button */}
        <ul className="max-w-7xl mx-auto pl-6 lg:pl-8 pr-24 min-[1450px]:pr-8 flex items-center justify-between gap-4 py-4 text-xs lg:text-sm font-bold">
          {FACTS.map((fact) => (
            <li key={fact} className="flex items-center gap-2">
              <CheckCircle2 size={16} aria-hidden="true" className="shrink-0 text-emerald-400" />
              {fact}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
