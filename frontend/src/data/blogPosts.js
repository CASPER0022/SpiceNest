// Blog articles: title, date, cover and other details for lists and links. Each article's text (its
// content blocks) is in blogPostBlocks.js, which only the article page loads, so the rest of the site
// does not download every article. Add a new post here and its blocks there; the newest date shows first.
// products: slugs of the products the post is about; their product pages link to it.

export const BLOG_POSTS = [
  {
    slug: 'kerala-christmas-plum-cake-spices',
    title: 'The 5 Spices That Make a Kerala Christmas Plum Cake',
    // Title in search results and link previews; the page heading stays `title`
    seoTitle: 'Kerala Plum Cake Recipe and the 5 Christmas Spices',
    excerpt:
      'Cinnamon, cloves, nutmeg, mace and cardamom give a Kerala plum cake its deep, warm Christmas flavour. Meet each spice, mix your own blend, bake the cake with our simple recipe, and plan your baking day by day until Christmas.',
    seoDescription: 'An easy Kerala Christmas plum cake recipe, and the 5 spices that make it: cardamom, cloves, nutmeg, mace and cinnamon. How much to use and when to bake.',
    date: '2026-12-01',
    readMinutes: 9,
    author: 'Idukki Origins',
    tags: ['Christmas', 'Recipes', 'Baking', 'Cardamom', 'Cloves', 'Nutmeg'],
    products: ['cardamom-medium-size', 'cloves', 'nutmeg', 'nutmeg-flower'],
    cover: '/images/blog/plum-cake.jpg',
    // Show the cover photo clearly (no dark layer over it), centred on the cake
    clearCover: true,
    coverFocus: '48% 55%',
    coverAlt: 'A dark Kerala plum cake with a slice cut, surrounded by bowls of nutmeg, cardamom, cloves, mace and cinnamon'
  },
  {
    slug: 'cardamom-cultivation-from-plant-to-plate',
    title: 'From Plant to Plate: How Cardamom Is Grown in Idukki',
    excerpt:
      'Shade trees, monsoon planting, flowers that creep along the ground, hand-picked pods and slow curing: follow every step of cardamom cultivation in the Cardamom Hills, from the forest garden to your cup of chai.',
    // Search-result description (~155 characters); the excerpt is longer
    seoDescription: 'How cardamom is grown in Idukki, Kerala: shade trees, monsoon planting, hand-picking and slow curing, from the farm to your cup of chai.',
    date: '2026-11-16',
    readMinutes: 9,
    author: 'Idukki Origins',
    tags: ['Cardamom', 'Farming', 'How it’s made'],
    products: ['cardamom-medium-size'],
    cover: '/images/homepage/homepage-bg3.jpg',
    coverAlt: 'Cardamom flower stalks with green pods in an Idukki plantation'
  },
  {
    slug: 'the-spice-route-from-idukki',
    title: 'The Spice Route: How Kerala’s Spices Changed the World',
    excerpt:
      'For more than two thousand years, pepper and cardamom from the hills behind the Malabar coast pulled ships across oceans. Follow the Spice Route from Idukki to Rome, Venice and Lisbon, and back to your kitchen.',
    seoDescription: 'How pepper and cardamom from the hills of Idukki pulled ships from Rome, Venice and Lisbon to Kerala for 2,000 years: the story of the Spice Route.',
    date: '2026-11-16',
    readMinutes: 8,
    author: 'Idukki Origins',
    tags: ['History', 'Spice Route', 'Black Pepper', 'Cardamom'],
    products: ['black-pepper', 'cardamom-medium-size', 'cloves', 'nutmeg', 'nutmeg-flower'],
    cover: '/images/blog/spice-route-cover.jpg',
    coverAlt: 'Whole black peppercorns and green cardamom pods from Idukki'
  }
];

export const getPost = (slug) => BLOG_POSTS.find((post) => post.slug === slug);

export const sortedPosts = () => [...BLOG_POSTS].sort((a, b) => b.date.localeCompare(a.date));

// Articles about a product, newest first, for its product page
export const postsForProduct = (slug) => sortedPosts().filter((post) => post.products?.includes(slug));

export const formatPostDate = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
