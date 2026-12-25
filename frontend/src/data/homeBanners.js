// The banners at the top of the home page (components/HomeBanners.jsx), and the first one's
// photos, which scripts/prerender.js asks the browser to fetch straight away.
// computer: 2520 x 900 photo, its subject on the right and plain background far to the left, so it fits
// any screen shape; phone: 1170 x 1380 with the subject at the bottom.
// A \n in a title is a line break. A banner sells either a shop category (category, to) or one product
// (product: its link name): its price line comes from the live prices of those.
const photo = (name) => ({
  computer: `/images/homepage/banners/${name}.jpg`,
  phone: `/images/homepage/banners/${name}-phone.jpg`
});

export const BANNERS = [
  {
    id: 'packs',
    title: 'Whole spices,\nhand-picked in\u00a0Idukki',
    text: 'Pepper, cardamom, mace, cloves and nutmeg.',
    category: 'Whole Spices',
    button: 'Shop Now',
    to: '/shop',
    photo: photo('packs'),
    // The photo's own background colours, shown until it has loaded
    background: 'linear-gradient(#d0debb, #ccdab9, #c8d6b5)'
  },
  {
    id: 'gift',
    title: 'Four spices,\nready to gift',
    text: 'Cardamom, pepper, cloves and star anise in one box.',
    category: 'Spice Boxes',
    button: 'See Spice Boxes',
    to: '/shop?category=Spice%20Boxes',
    photo: photo('gift'),
    background: 'linear-gradient(#ebb549, #e6b149, #e2ad47)'
  },
  {
    id: 'cardamom',
    title: 'Cardamom,\npicked by hand',
    text: 'Grown in the shade of tall forest trees in the Cardamom Hills of Idukki.',
    product: 'cardamom-medium-size',
    button: 'Shop Cardamom',
    photo: photo('cardamom'),
    background: '#12281b',
    dark: true // a dark photo: white words and a white button
  },
  {
    id: 'pepper',
    title: 'Black pepper,\ndried in the sun',
    text: 'It grows as a vine, climbing the shade trees of Idukki’s spice farms.',
    product: 'black-pepper',
    button: 'Shop Black Pepper',
    photo: photo('pepper'),
    background: 'linear-gradient(#293f2b, #1a2e1f)',
    dark: true
  },
  {
    id: 'cloves',
    title: 'Cloves, picked\nbefore they open',
    text: 'The buds are picked by hand as they turn pink, then dried in the sun.',
    product: 'cloves',
    button: 'Shop Cloves',
    photo: photo('cloves'),
    background: 'linear-gradient(#2c442f, #142215)',
    dark: true
  },
  {
    id: 'nutmeg',
    title: 'Nutmeg, still\nin its shell',
    text: 'Crack and grate it fresh. The red lace around the seed is mace.',
    product: 'nutmeg',
    button: 'Shop Nutmeg',
    photo: photo('nutmeg'),
    background: 'linear-gradient(#2d442a, #1a2c1d)',
    dark: true
  }
];
