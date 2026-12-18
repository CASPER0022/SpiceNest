// Facts shown on each product page under the description (and given to search engines):
// local names in Malayalam and Hindi, where the spice comes from, when it is harvested and how to
// store it. Keyed by product slug; a product without an entry simply shows no facts.

export const PRODUCT_FACTS = {
  'black-pepper': {
    // Product video in the gallery, second after the pouch photo (see cocoa-beans below)
    video: { src: '/images/pepper/pepper-video.mp4', poster: '/images/pepper/pepper-video-poster.jpg', position: 2 },
    names: [
      { language: 'Malayalam', name: 'Kurumulaku', script: 'കുരുമുളക്' },
      { language: 'Hindi', name: 'Kali mirch', script: 'काली मिर्च' }
    ],
    origin: 'Idukki, Kerala. Pepper is native to the Western Ghats, and here it still grows as a vine climbing the shade trees of mixed spice farms.',
    harvest: 'December to March. Each spike is picked when a few berries turn red, and the berries are sun-dried for about a week until black and wrinkled.',
    storage: 'Keep the peppercorns whole in an airtight jar, away from heat and light, and grind only what you need. Whole pepper keeps its bite for a year or more.'
  },
  cardamom: {
    // Product video in the gallery, second after the pouch photo (see cocoa-beans below)
    video: { src: '/images/cardamom/cardamom-video.mp4', poster: '/images/cardamom/cardamom-video-poster.jpg', position: 2 },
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
  'nutmeg-flower': {
    names: [
      { language: 'Malayalam', name: 'Jathipathri', script: 'ജാതിപത്രി' },
      { language: 'Hindi', name: 'Javitri', script: 'जावित्री' }
    ],
    origin: 'Kerala. Nutmeg flower, or mace, comes from the same fruit as nutmeg: it is the lacy red cover around the seed.',
    harvest: 'With the nutmeg, mainly in the monsoon months. It is peeled from the fresh fruit by hand and dried for a few days until orange-gold.',
    storage: 'Airtight jar, away from light, which fades its colour and aroma. Break off pieces as you need them; it is best within about a year.'
  },
  // Only the video for now: products without local names show no facts section
  'small-bee-honey': {
    video: { src: '/images/honey/small-bee-honey-video.mp4', poster: '/images/honey/small-bee-honey-video-poster.jpg', position: 2 }
  },
  'cocoa-beans': {
    // A product video in the photo gallery (position: its place among the photos, 1 = first).
    // Made from the 1080 px original at 720 px, no sound (about 3 MB); the poster is its first frame.
    video: { src: '/images/cocoa/cocoa-beans-video.mp4', poster: '/images/cocoa/cocoa-beans-video-poster.jpg', position: 2 },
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

// "Kali Mirch": the Hindi name, shown in brackets after the product name on shop cards and the
// product page. Empty for products without one.
const titleCase = (text) => text.replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
export function localNames(slug) {
  const names = PRODUCT_FACTS[slug]?.names || [];
  return ['Hindi']
    .map((language) => names.find((entry) => entry.language === language)?.name)
    .filter(Boolean)
    .map(titleCase)
    .join(' / ');
}
