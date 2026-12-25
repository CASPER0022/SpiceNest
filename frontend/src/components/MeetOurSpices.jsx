import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { thumbSrc, onThumbError } from '../utils/images';
import { packsFor, packPrice, packName } from '../utils/packs';
import useReveal from '../utils/useReveal';

// Posters (4:5) on the home page, each linking to its product. The pictures have no words in them: the
// words are real text placed on top, so they stay sharp and search engines can read them.
// Sizes and positions are in cqw / % of the poster, so the text keeps its place at every width.
// className: the text colour, and the picture's main colour behind it while it loads.
// title, text: one entry per line.
const POSTERS = [
  {
    slug: 'black-pepper',
    img: '/images/creatives/black-pepper-ship.jpg',
    title: ['Ships crossed', 'oceans for this.'],
    titleClassName: 'text-[11.6cqw]',
    text: ['Whole black pepper', 'from Idukki, Kerala.'],
    className: 'bg-[#e6d3c0] text-[#2b140c]'
  },
  {
    slug: 'cloves',
    img: '/images/creatives/cloves-chai.jpg',
    title: ['Two cloves.', 'One good chai.'],
    text: ['Whole laung from Kerala,', 'hand-picked and dried in the sun.'],
    className: 'bg-[#25525a] text-[#fdebcf]'
  },
  {
    slug: 'cardamom-8mm',
    img: '/images/creatives/cardamom-elaichi.jpg',
    title: ['Elaichi'],
    titleClassName: 'text-[24cqw]',
    text: ['Green cardamom, hand-picked', 'in the hills of Idukki.'],
    className: 'bg-[#3a4224] text-[#fff6df]'
  },
  {
    slug: 'mace-javitri',
    img: '/images/creatives/nutmeg-flower-fruit.jpg',
    title: ['Every fruit hides', <span key="lace" className="text-[#a3111f]">one red lace.</span>],
    titleClassName: 'text-[10.8cqw]',
    text: ['Whole mace (javitri),', 'peeled by hand.'],
    className: 'bg-[#dfe8df] text-emerald-900'
  }
];

// products: the live product list, for names and prices. A poster whose product is no longer sold is left out.
export default function MeetOurSpices({ products }) {
  const posters = POSTERS
    .map((poster) => ({ ...poster, product: products.find((p) => p.slug === poster.slug) }))
    .filter((poster) => poster.product);
  return posters.length > 0 && <PosterRow posters={posters} />;
}

function PosterRow({ posters }) {
  const [sectionRef, shown] = useReveal(); // true once the row has been scrolled to: the posters rise in, one after another

  return (
    <section ref={sectionRef} aria-labelledby="meet-our-spices" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 md:pb-16">
      <p className="text-xs font-black text-emerald-600 uppercase tracking-widest mb-1.5">Every spice has a story</p>
      <h2 id="meet-our-spices" className="mb-6 md:mb-10 text-3xl font-black text-gray-900 uppercase tracking-tight">Meet Our Spices</h2>

      {/* A row to swipe, with the next poster peeking in; on computers all four fit side by side.
          The padding (taken back by the negative margins) leaves room for the shadows, the lift and the entrance */}
      <ul className="-mx-4 px-4 sm:-mx-6 sm:px-6 flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-px-4 sm:scroll-px-6 pt-3 -mt-3 pb-10 -mb-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mx-0 lg:px-0 lg:gap-6 lg:overflow-visible">
        {posters.map(({ slug, img, title, titleClassName = 'text-[12.4cqw]', text = [], className, product }, index) => {
          const pack = packsFor(product)[0];
          return (
            <li
              key={slug}
              className={`w-[74%] sm:w-[42%] lg:w-[calc((100%-4.5rem)/4)] shrink-0 snap-start transition-[opacity,translate] duration-900 ease-out motion-reduce:transition-none ${shown ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-8 motion-reduce:opacity-100 motion-reduce:translate-y-0'}`}
              style={{ transitionDelay: `${index * 130}ms` }}
            >
              <Link to={`/product/${slug}`} className="group block rounded-2xl transition-[translate] duration-300 ease-out hover:-translate-y-1.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600">
                <div className={`@container relative aspect-[4/5] overflow-hidden rounded-2xl shadow-sm group-hover:shadow-xl transition-shadow duration-300 ${className}`}>
                  <img
                    src={thumbSrc(img)}
                    onError={onThumbError(img)}
                    alt=""
                    width="600"
                    height="750"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-[6%] top-[5.5%]">
                    <p className={`font-black leading-[1.05] tracking-tight ${titleClassName}`}>
                      {title.map((line, i) => <span key={i} className="block whitespace-nowrap">{line} </span>)}
                    </p>
                    {text.length > 0 && (
                      <p className="mt-[3cqw] text-[4.9cqw] font-bold leading-[1.35]">
                        {text.map((line) => <span key={line} className="block whitespace-nowrap">{line} </span>)}
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate font-bold text-gray-900">{product.name}</span>
                    <span className="block text-sm text-gray-500">
                      ₹{Math.round(packPrice(product, pack)).toLocaleString('en-IN')} / {pack.netWeight ? packName(pack) : pack.label}
                    </span>
                  </span>
                  <ArrowRight size={18} aria-hidden="true" className="shrink-0 text-emerald-600 group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
