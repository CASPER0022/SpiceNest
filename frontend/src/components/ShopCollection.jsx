import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { webSrc, phoneSrc, thumbSrc } from '../utils/images';
import { packsFor, packPrice, packName, isBox, isComingSoon } from '../utils/packs';
import { shopCategory } from '../data/collections';

// Text sizes by card size. The vw parts keep the words clear of the pictures on small phones and small laptops
const LARGE = {
  words: 'inset-x-[5%] bottom-[4.5%]',
  title: 'text-[min(1.5rem,6vw)] sm:text-3xl lg:text-[min(1.875rem,2.4vw)] wide:text-4xl',
  text: 'text-[min(0.875rem,3.5vw)] sm:text-base lg:text-[min(1rem,1.25vw)] wide:text-lg',
  price: 'text-[min(0.875rem,3.5vw)] sm:text-base lg:text-[min(1rem,1.25vw)] wide:text-lg'
};
const WIDE = { // wide on computers, small on phones
  words: 'inset-x-[8%] bottom-[4.5%] sm:inset-x-6 sm:bottom-6 lg:inset-x-[5%] lg:bottom-[9%]',
  title: 'text-[min(1.125rem,4.5vw)] sm:text-2xl lg:text-[min(1.5rem,1.9vw)] wide:text-3xl',
  text: 'text-[min(0.75rem,3vw)] sm:text-sm lg:text-[min(0.875rem,1.1vw)] wide:text-base',
  price: 'text-[min(0.8rem,3.2vw)] sm:text-base lg:text-[min(1rem,1.25vw)] wide:text-lg'
};
const SMALL = {
  words: 'inset-x-[8%] bottom-[4.5%] sm:inset-x-6 sm:bottom-6 lg:inset-x-[8%] lg:bottom-[6%]',
  title: 'text-[min(1.125rem,4.5vw)] sm:text-2xl lg:text-[min(1.25rem,1.6vw)] wide:text-2xl',
  text: 'text-[min(0.75rem,3vw)] sm:text-sm lg:text-[min(0.8125rem,1.05vw)] wide:text-[0.9375rem]',
  price: 'text-[min(0.8rem,3.2vw)] sm:text-base lg:text-[min(0.875rem,1.1vw)] wide:text-base'
};
const BANNER = { // small on computers, wide on phones
  ...SMALL,
  words: 'inset-x-[5%] bottom-[8%] lg:inset-x-[8%] lg:bottom-[6%]',
  title: 'text-[min(1.375rem,5.5vw)] sm:text-3xl lg:text-[min(1.25rem,1.6vw)] wide:text-2xl',
  text: 'text-[min(0.8rem,3.2vw)] sm:text-base lg:text-[min(0.8125rem,1.05vw)] wide:text-[0.9375rem]'
};

// The cards under the home page slideshow. The photos have empty space where the words go.
// matches: the products a card stands for (for its price line)
// computer / phone: the photo at each size; phones and tablets get the phone one
const CARDS = [
  {
    title: 'Whole Spices',
    text: 'Cardamom, pepper, cloves, nutmeg and mace',
    to: '/shop?category=Whole%20Spices',
    matches: (product) => shopCategory(product) === 'Whole Spices',
    computer: webSrc('/images/homepage/collection/whole-spices.jpg'),
    phone: phoneSrc('/images/homepage/collection/whole-spices-phone.jpg'),
    place: 'col-span-2 aspect-[1200/1020] lg:col-span-1 lg:row-span-2',
    size: LARGE
  },
  {
    title: 'Spice Boxes',
    text: 'Four spices, ready to gift',
    to: '/shop?category=Spice%20Boxes',
    matches: isBox,
    computer: phoneSrc('/images/homepage/collection/spice-boxes.jpg'),
    phone: thumbSrc('/images/homepage/collection/spice-boxes-phone.jpg'),
    place: 'aspect-[172/222] lg:col-span-2',
    size: WIDE
  },
  {
    title: 'Cocoa Beans',
    text: 'Sun-dried, never roasted',
    to: '/product/cocoa-beans',
    matches: (product) => product.slug === 'cocoa-beans',
    computer: thumbSrc('/images/homepage/collection/cocoa-beans.jpg'),
    phone: thumbSrc('/images/homepage/collection/cocoa-beans.jpg'),
    place: 'aspect-[172/222]',
    size: SMALL
  },
  {
    title: 'Honey',
    text: 'Raw, from tiny stingless bees',
    to: '/product/small-bee-honey',
    matches: (product) => product.slug === 'small-bee-honey',
    computer: thumbSrc('/images/homepage/collection/honey.jpg'),
    phone: phoneSrc('/images/homepage/collection/honey-phone.jpg'),
    place: 'col-span-2 aspect-video lg:col-span-1',
    size: BANNER
  }
];

// "From ₹80 / 100g", "From ₹680": the cheapest smallest pack among a card's products, from the live
// product list (so it follows price changes), or "Coming soon" while all of them are sold out.
// Empty until the list has loaded, so no made-up price is shown.
function priceLine(products, matches) {
  const found = products.filter((product) => matches(product) && Number(product.price) > 0);
  if (found.length === 0) return '';
  if (found.every(isComingSoon)) return 'Coming soon';
  const { product, pack, price } = found
    .map((product) => ({ product, pack: packsFor(product)[0], price: Math.round(packPrice(product, packsFor(product)[0])) }))
    .sort((a, b) => a.price - b.price)[0];
  const size = pack.netWeight ? packName(pack) : pack.label;
  return `From ₹${price.toLocaleString('en-IN')}${isBox(product) ? '' : ` / ${size}`}`;
}

export default function ShopCollection({ products }) {
  return (
    <section aria-labelledby="shop-the-collection" className="bg-gray-50 pt-8 pb-8 md:pt-16 md:pb-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <p className="text-xs font-black text-emerald-700 uppercase tracking-widest mb-1.5">Packed by hand in Idukki</p>
        <h2 id="shop-the-collection" className="mb-5 md:mb-8 text-[1.75rem] md:text-4xl font-black text-gray-900 tracking-tight">Shop the Collection</h2>

        {/* Phones and tablets: Whole Spices, then two cards side by side, then Honey across.
            Computers: Whole Spices on the left; on its right the Spice Boxes, with Cocoa and Honey under them */}
        <ul className="grid grid-cols-2 lg:grid-cols-[3fr_1fr_1fr] lg:grid-rows-2 gap-3.5 sm:gap-5 lg:gap-6 lg:aspect-[1216/544] wide:aspect-[1616/680]">
          {CARDS.map(({ title, text, to, matches, computer, phone, place, size }) => (
            <li key={title} className={`${place} lg:aspect-auto min-w-0`}>
              <Link to={to} className="group relative block h-full overflow-hidden rounded-3xl bg-[#e9dfd0] text-[#12301f] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600">
                <picture>
                  <source media="(min-width: 1024px)" srcSet={computer} />
                  <img src={phone} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover transition-transform duration-1000 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100" />
                </picture>
                <div className={`absolute ${size.words}`}>
                  <h3 className={`font-black tracking-tight leading-tight ${size.title}`}>{title}</h3>
                  <p className={`mt-px sm:mt-1 font-medium leading-snug ${size.text}`}>{text}</p>
                  {/* the line keeps its height while the prices load */}
                  <p className={`mt-0.5 sm:mt-1 flex items-center gap-2 min-h-[1.3em] leading-tight font-bold ${size.price}`}>
                    {priceLine(products, matches)}
                    <ArrowRight size={16} strokeWidth={2.5} aria-hidden="true" className="shrink-0 text-emerald-700 transition-transform group-hover:translate-x-1" />
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
