// The five spices of a Kerala Christmas plum cake. Used by the interactive parts of the plum cake
// article (components/blog/PlumCakeSpices.jsx) and by its ready-made HTML (scripts/prerender.js).
//   tspPerCake   level teaspoons of the ground spice for one cake made with 250 g (about 2 cups)
//                of flour, at classic strength
//   gramsPerTsp  weight of one level teaspoon of the ground spice
//   slug         product page, for the spices we sell
//   focus, zoom  which part of the photo to show, and how far to zoom in on the small round tile
//   color        the spice's colour in the spice jar picture

export const PLUM_CAKE_SPICES = [
  {
    id: 'cardamom',
    name: 'Cardamom',
    local: 'Elakka',
    malayalam: 'ഏലയ്ക്ക',
    slug: 'cardamom-medium-size',
    role: 'The Kerala touch',
    notes: ['Floral', 'Fresh', 'Sweet'],
    image: '/images/blog/plum-cardamom.jpg',
    imageAlt: 'Green cardamom pods in a brass bowl, two split open to show the black seeds',
    focus: '45% 43%',
    zoom: 1.6,
    color: '#8f9a5b',
    tspPerCake: 0.5,
    gramsPerTsp: 2,
    text: 'Cardamom is what makes a Kerala plum cake taste of Kerala. English Christmas cakes rarely use it, but here its cool, floral sweetness lifts the heavy fruit and the dark caramel, so the cake tastes bright rather than heavy.',
    tip: 'Grind whole pods together with a spoonful of the sugar from your recipe; the sugar helps them break down. Sieve out any stringy bits of husk.'
  },
  {
    id: 'cloves',
    name: 'Cloves',
    local: 'Grambu',
    malayalam: 'ഗ്രാമ്പൂ',
    slug: 'cloves',
    role: 'The depth',
    notes: ['Intense', 'Warm', 'Peppery'],
    image: '/images/blog/plum-cloves.jpg',
    imageAlt: 'Whole dried cloves spilling from a wooden scoop',
    focus: '50% 57%',
    zoom: 1.4,
    color: '#4a2a1c',
    tspPerCake: 0.25,
    gramsPerTsp: 2.1,
    text: 'Cloves are the dried flower buds of a tropical tree, and the strongest of the five. A little gives the cake its deep, dark warmth; too much and it starts to taste like medicine, so cloves get one of the smallest shares of the mix.',
    tip: 'Press the round head of a clove with your fingernail: a fresh clove feels a little oily. Dry, dusty cloves have lost most of their flavour.'
  },
  {
    id: 'nutmeg',
    name: 'Nutmeg',
    local: 'Jathikka',
    malayalam: 'ജാതിക്ക',
    slug: 'nutmeg',
    role: 'The warmth',
    notes: ['Nutty', 'Sweet', 'Warm'],
    image: '/images/blog/plum-nutmeg.jpg',
    imageAlt: 'A ripe nutmeg fruit split open, with the brown nutmeg seed wrapped in red mace',
    focus: '31% 51%',
    zoom: 2.2,
    color: '#9c6b43',
    tspPerCake: 0.5,
    gramsPerTsp: 2.2,
    text: 'Nutmeg gives the cake a sweet, nutty warmth that makes it taste rich and buttery. Its aroma fades quickly once it is ground, so grate it fresh on baking day.',
    tip: 'Our nutmeg comes in its shell, which keeps it fresh for longer. Tap it with a rolling pin to crack the shell, then grate the seed on the fine side of a grater. About a quarter of a nutmeg is enough for one cake.'
  },
  {
    id: 'mace',
    name: 'Mace',
    local: 'Jathipathri',
    malayalam: 'ജാതിപത്രി',
    slug: 'mace-javitri',
    role: 'The secret',
    notes: ['Delicate', 'Citrusy', 'Warm'],
    image: '/images/blog/plum-mace.jpg',
    imageAlt: 'Pieces of dried orange-gold mace beside whole nutmegs',
    focus: '30% 62%',
    zoom: 1.8,
    color: '#d9822b',
    tspPerCake: 0.25,
    gramsPerTsp: 1.7,
    text: 'Mace is the lacy red cover around the nutmeg seed, dried until it turns orange-gold. It tastes like a finer, more fragrant nutmeg with a hint of citrus, and it pulls the other spices together. Many home bakers leave it out; we think it is what turns a good cake into a great one.',
    tip: 'Mace is also called javitri or nutmeg flower. Good mace is orange-gold and smells strongly when you snap a piece. Break it into small bits before grinding.'
  },
  {
    id: 'cinnamon',
    name: 'Cinnamon',
    local: 'Karuvapatta',
    malayalam: 'കറുവപ്പട്ട',
    role: 'The backbone',
    notes: ['Sweet', 'Woody', 'Warm'],
    image: '/images/blog/plum-cinnamon.jpg',
    imageAlt: 'A bundle of cinnamon sticks tied with string, beside a brass bowl of ground cinnamon',
    focus: '40% 52%',
    zoom: 1.5,
    color: '#a0522d',
    tspPerCake: 1,
    gramsPerTsp: 2.6,
    text: 'Cinnamon is the base of the blend and the biggest part of it. Its sweet, woody warmth is the smell most of us think of as Christmas baking, and it softens the sharper spices around it.',
    tip: 'True cinnamon is thin bark rolled into soft, papery layers. Cassia, the stick most shops in India sell as cinnamon, is a single thick, hard curl. Both work: true cinnamon is sweeter and gentler, so if you use cassia, use a little less.'
  }
];

const FRACTIONS = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'];

// A spoon measure rounded to the nearest ⅛ teaspoon: "a pinch", "¼ tsp", "2½ tsp", "1 tbsp + ½ tsp"
export function spoonText(tsp) {
  const eighths = Math.round(tsp * 8);
  if (eighths === 0) return 'a pinch';
  const teaspoons = (n) => `${Math.floor(n / 8) || ''}${FRACTIONS[n % 8]} tsp`;
  if (eighths < 24) return teaspoons(eighths);
  const tablespoons = Math.floor(eighths / 24); // 1 tbsp = 3 tsp
  const rest = eighths - tablespoons * 24;
  return `${tablespoons} tbsp${rest ? ` + ${teaspoons(rest)}` : ''}`;
}

// Grams with one decimal below 10 g: "0.5 g", "2.6 g", "14 g"
export const gramsText = (grams) => `${grams < 10 ? Number(grams.toFixed(1)) : Math.round(grams)} g`;

// The article's recipe: one cake with 250 g of flour, the size the spice mixer starts from.
// An ingredient or step is plain text, { rum, juice } when it differs between the plan with rum
// and the alcohol-free one, or { text, href } to link to another part of the article.
export const PLUM_CAKE_RECIPE = {
  name: 'Kerala Christmas Plum Cake',
  description: 'A dark, rich Kerala plum cake with soaked fruit, caramelised sugar and five warm spices: cardamom, cloves, nutmeg, mace and cinnamon.',
  makes: '1 cake, 20 cm (8 inch) round',
  slices: 16,
  prepMinutes: 30,
  bakeMinutes: 90,
  groups: [
    {
      title: 'For the soaked fruit',
      items: [
        '300 g mixed dried fruit: raisins, black currants, chopped dates, tutti-frutti and candied orange peel',
        { rum: '120 ml (½ cup) dark rum or brandy', juice: '120 ml (½ cup) orange or grape juice' }
      ]
    },
    {
      title: 'For the caramel',
      items: ['75 g sugar', '75 ml hot water']
    },
    {
      title: 'For the cake',
      items: [
        '250 g plain flour (maida), about 2 cups',
        '1 tsp baking powder',
        '¼ tsp baking soda',
        '¼ tsp salt',
        { text: '2½ tsp plum cake spice mix, ground fresh (classic mix above)', href: '#spice-mix' },
        '200 g butter, soft',
        '175 g powdered sugar, brown or white',
        '4 eggs, at room temperature',
        '1 tsp vanilla extract',
        'Grated zest of 1 orange (optional)',
        '50 g cashew nuts, roughly chopped'
      ]
    }
  ],
  steps: [
    {
      title: 'Soak the fruit',
      text: {
        rum: 'Mix the dried fruit with the rum or brandy in a clean, dry glass jar. Close it and leave it for at least a day, or up to several weeks, shaking it now and then.',
        juice: 'Mix the dried fruit with the juice, cover and leave it in the fridge for a day or two.'
      }
    },
    {
      title: 'Make the caramel',
      text: 'Heat the 75 g of sugar in a heavy pan over a medium flame, without stirring, until it melts and turns a deep, dark brown and just starts to smoke. Take it off the heat and carefully pour in the hot water; it will splutter. Stir until smooth and leave to cool completely.'
    },
    {
      title: 'Get ready',
      text: 'Heat the oven to 160 °C (150 °C fan). Grease a 20 cm (8 inch) round tin, at least 7 cm deep, and line it with baking paper. Sift the flour, baking powder, baking soda, salt and spice mix together. Toss the soaked fruit and the cashews with 2 tablespoons of this flour mix, so they do not sink.'
    },
    {
      title: 'Mix the batter',
      text: 'Beat the butter and powdered sugar until pale and fluffy, about 3 minutes. Beat in the eggs one at a time, then the vanilla, orange zest and cooled caramel. Fold in the flour mix in three parts, then the fruit and nuts. Stop as soon as everything is mixed.'
    },
    {
      title: 'Bake',
      text: 'Spread the batter in the tin and bake for 1¼ to 1½ hours, until a skewer pushed into the middle comes out clean. If the top browns too quickly, cover it loosely with foil.'
    },
    {
      title: 'Cool and rest',
      text: {
        rum: 'Cool the cake in the tin for 15 minutes, then on a rack. Wrap it well and leave it for at least a day before cutting. To keep it for longer, feed it with rum as in the plan below.',
        juice: 'Cool the cake in the tin for 15 minutes, then on a rack. Wrap it well and leave it overnight before cutting. Eat it within about a week, or keep it in the fridge.'
      }
    }
  ]
};

// The text of a recipe ingredient or step for a plan ('rum' or 'juice')
export function recipeText(entry, plan = 'rum') {
  if (typeof entry === 'string') return entry;
  if (entry.text) return entry.text;
  return entry[plan];
}

// The same text for search engines and the ready-made page, which show one version:
// the rum version, with the alcohol-free choice in brackets
export function recipeTextBoth(entry) {
  if (typeof entry === 'string' || entry.text) return recipeText(entry);
  return `${entry.rum} (alcohol-free: ${entry.juice})`;
}

// The baking plans: with rum or brandy, and alcohol-free. from / to: the days before Christmas
// when each step is done.
export const BAKING_PLANS = [
  {
    id: 'rum',
    label: 'With rum or brandy',
    short: 'With rum',
    steps: [
      {
        id: 'soak',
        title: 'Soak the fruit',
        from: 42,
        to: 14,
        text: 'Chop raisins, black currants, dates, tutti-frutti and candied orange peel, put them in a clean, dry glass jar and pour over enough dark rum or brandy to cover. Close the jar and shake it every few days. The longer the fruit soaks, the richer the cake.',
        late: 'Missed it? A few days of soaking still helps, or switch to the alcohol-free plan.'
      },
      {
        id: 'spices',
        title: 'Buy whole spices',
        from: 28,
        to: 10,
        text: 'Buy whole spices rather than powders: they keep their aroma until you grind them. Check last year’s jars too. If a crushed clove or cardamom pod hardly smells, it is time for fresh ones.'
      },
      {
        id: 'bake',
        title: 'Grind the spices and bake',
        from: 21,
        to: 7,
        text: 'On baking day, grind the spice mix and make the caramel: cook sugar until it is very dark, then carefully add hot water (it will splutter) to make a syrup. Baking two or three weeks early gives the flavours time to settle.',
        late: 'Running late? The alcohol-free plan bakes just a few days before Christmas.'
      },
      {
        id: 'feed',
        title: 'Let the cake mature',
        from: 20,
        to: 1,
        text: 'Wrap the cooled cake in baking paper and foil and keep it in an airtight tin. Every few days, poke a few holes with a skewer and brush over a spoonful or two of rum or brandy.'
      },
      {
        id: 'cut',
        title: 'Cut the cake',
        from: 1,
        to: 0,
        text: 'Slice it thin: it is rich. In Kerala, Christmas cake is for sharing with neighbours and friends, so it is worth baking a spare one.'
      }
    ]
  },
  {
    id: 'juice',
    label: 'Alcohol-free',
    short: 'Alcohol-free',
    steps: [
      {
        id: 'spices',
        title: 'Buy whole spices',
        from: 14,
        to: 4,
        text: 'Buy whole spices rather than powders: they keep their aroma until you grind them. Check last year’s jars too. If a crushed clove or cardamom pod hardly smells, it is time for fresh ones.'
      },
      {
        id: 'soak',
        title: 'Soak the fruit in juice',
        from: 7,
        to: 3,
        text: 'Soak the chopped fruit in orange or grape juice, covered, in the fridge for a day or two before baking.'
      },
      {
        id: 'bake',
        title: 'Grind the spices and bake',
        from: 5,
        to: 2,
        text: 'Grind the spice mix fresh and make the caramel (careful: hot caramel splutters when the water goes in), then bake. A cake without alcohol does not keep as long, so bake it close to Christmas.'
      },
      {
        id: 'rest',
        title: 'Let the cake rest',
        from: 4,
        to: 1,
        text: 'Once it has cooled, wrap the cake and keep it in an airtight tin in a cool place; a day or two of rest lets the spices settle. Eat it within about a week, or keep it in the fridge for longer.'
      },
      {
        id: 'cut',
        title: 'Cut the cake',
        from: 1,
        to: 0,
        text: 'Slice it thin: it is rich. In Kerala, Christmas cake is for sharing with neighbours and friends, so it is worth baking a spare one.'
      }
    ]
  }
];

// The Christmas Spice Kit: the products it adds to the cart, and the pack size (the smallest pack,
// whose price is the product's listed price)
export const SPICE_KIT = { slugs: ['cardamom-medium-size', 'cloves', 'nutmeg', 'mace-javitri'], weight: '100g' };
