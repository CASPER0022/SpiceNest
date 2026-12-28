// Facts shown on each product page under the description (and given to search engines):
// local names in Malayalam and Hindi, where the spice comes from, when it is harvested and how to
// store it. Keyed by product slug; a product without an entry simply shows no facts.

// A product can also have a video in its photo gallery (none at the moment):
//   video: { src: '/images/x/x-video.mp4', poster: '/images/x/x-video-poster.jpg', position: 2 }
// (position: its place among the photos, 1 = first). Add it to PRODUCT_VIDEOS in backend/routes/feed.js too.
export const PRODUCT_FACTS = {
  // A box of several spices: what is inside, shown on its page
  'spice-box-square': {
    contents: [
      { name: 'Cardamom (8 mm)', weight: '50 g', slug: 'cardamom-8mm' },
      { name: 'Black pepper', weight: '50 g', slug: 'black-pepper' },
      { name: 'Cloves', weight: '50 g', slug: 'cloves' },
      { name: 'Star anise', weight: '30 g', slug: 'star-anise' }
    ]
  },
  'spice-box-round': {
    contents: [
      { name: 'Cardamom (8 mm)', weight: '75 g', slug: 'cardamom-8mm' },
      { name: 'Black pepper', weight: '75 g', slug: 'black-pepper' },
      { name: 'Cloves', weight: '75 g', slug: 'cloves' },
      { name: 'Star anise', weight: '35 g', slug: 'star-anise' }
    ]
  },
  'spice-box-round-medium': {
    contents: [
      { name: 'Cardamom (8 mm)', weight: '50 g', slug: 'cardamom-8mm' },
      { name: 'Black pepper', weight: '75 g', slug: 'black-pepper' },
      { name: 'Cloves', weight: '50 g', slug: 'cloves' },
      { name: 'Star anise', weight: '35 g', slug: 'star-anise' }
    ]
  },
  'black-pepper': {
    names: [
      { language: 'Malayalam', name: 'Kurumulaku', script: 'കുരുമുളക്' },
      { language: 'Hindi', name: 'Kali mirch', script: 'काली मिर्च' }
    ],
    origin: 'Idukki, Kerala. Pepper is native to the Western Ghats, and here it still grows as a vine climbing the shade trees of mixed spice farms.',
    harvest: 'December to March. Each spike is picked when a few berries turn red, and the berries are sun-dried for about a week until black and wrinkled.',
    storage: 'Keep the peppercorns whole in an airtight jar, away from heat and light, and grind only what you need. Whole pepper keeps its bite for a year or more.'
  },
  'cardamom-medium-size': {
    names: [
      { language: 'Malayalam', name: 'Elakka', script: 'ഏലയ്ക്ക' },
      { language: 'Hindi', name: 'Elaichi', script: 'इलायची' }
    ],
    origin: 'The Cardamom Hills of Idukki, Kerala, where cardamom grows in the shade of tall forest trees.',
    harvest: 'August to February. Pods ripen at different times, so they are picked by hand every few weeks and then dried slowly in curing houses.',
    storage: 'Keep the pods whole in an airtight jar, away from light and moisture, and open them just before use. Whole pods stay fragrant for many months.'
  },
  cloves: {
    names: [
      { language: 'Malayalam', name: 'Grambu', script: 'ഗ്രാമ്പൂ' },
      { language: 'Hindi', name: 'Laung', script: 'लौंग' }
    ],
    origin: 'Kerala. Cloves first came from the Maluku Islands of Indonesia and now grow on spice farms in the hills of Kerala.',
    harvest: 'Once a year, in the dry months after the monsoons. The flower buds are picked by hand as they turn pink, before they open, and dried in the sun.',
    storage: 'Airtight glass jar in a cool, dark place. A fresh clove feels slightly oily when pressed; use them within about a year for the best flavour.'
  },
  nutmeg: {
    names: [
      { language: 'Malayalam', name: 'Jathikka', script: 'ജാതിക്ക' },
      { language: 'Hindi', name: 'Jaiphal', script: 'जायफल' }
    ],
    origin: 'Kerala, the state that grows most of India’s nutmeg. The trees grow in the humid midlands and lower hills, often among coconut and arecanut palms.',
    harvest: 'Ripe fruits are picked through much of the year, with the main season in the monsoon months, about June to August.',
    storage: 'Keep the nutmegs in their shells in an airtight jar. Crack and grate one only when you need it: whole nutmeg stays aromatic far longer than ground.'
  },
  'mace-javitri': {
    names: [
      { language: 'Malayalam', name: 'Jathipathri', script: 'ജാതിപത്രി' },
      { language: 'Hindi', name: 'Javitri', script: 'जावित्री' }
    ],
    origin: 'Kerala. Mace, also called nutmeg flower, comes from the same fruit as nutmeg: it is the lacy red cover around the seed.',
    harvest: 'With the nutmeg, mainly in the monsoon months. It is peeled from the fresh fruit by hand and dried for a few days until orange-gold.',
    storage: 'Airtight jar, away from light, which fades its colour and aroma. Break off pieces as you need them; it is best within about a year.'
  },
  'cocoa-beans': {
    names: [
      { language: 'Malayalam', name: 'Kokko', script: 'കൊക്കോ' },
      { language: 'Hindi', name: 'Kokoa', script: 'कोको' }
    ],
    origin: 'Idukki, Kerala, where cocoa trees grow in the shade of taller trees on mixed spice farms.',
    harvest: 'Through much of the year: each pod is cut by hand when it changes colour, and the beans are fermented in their own pulp and dried in the sun.',
    storage: 'Airtight container in a cool, dry place, away from strong smells, which cocoa picks up easily. Roast the beans just before you use them.',
    // Shown under the price, so buyers know what they get before choosing a pack
    note: {
      title: 'Raw, naturally fermented and sun‑dried', // non-breaking hyphen keeps "sun-dried" on one line
      text: 'Our cocoa beans are not roasted. Roast them at home before you use them.'
    }
  }
};
// The same spice in a bigger pod size. sizeLabel: shown on its shop card on phones, where the badge in the photo is cropped off
PRODUCT_FACTS['cardamom-8mm'] = { ...PRODUCT_FACTS['cardamom-medium-size'], sizeLabel: '8 mm BOLD' };
PRODUCT_FACTS.spicebox = PRODUCT_FACTS['spice-box-square']; // its slug until December 2026

// "Kali Mirch": the Hindi name, shown in brackets after the product name on shop cards and the
// product page. Empty for products without one, or with it in the name already, like "Mace (Javitri)".
const titleCase = (text) => text.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
export function localNames({ slug, name = '' }) {
  const names = PRODUCT_FACTS[slug]?.names || [];
  return ['Hindi']
    .map((language) => names.find((entry) => entry.language === language)?.name)
    .filter((local) => local && !name.toLowerCase().includes(local.toLowerCase()))
    .map(titleCase)
    .join(' / ');
}
