// <img> that loads the web-sized version of a site photo (see utils/images.js) and falls back
// to the original if that version is missing. size="thumb" (600 px) for cards, tiles and
// portraits; size="web" (1600 px) for full-width banners and large photos. Other <img> props
// pass through. Outside images (e.g. Unsplash) are used as they are.
// With size="web", phones get the smaller 1000 px phone version of photos that have one
// (the home page photos, also used as blog covers).
// A page's own onError runs only when the original photo fails too.
import { thumbSrc, webSrc, phoneSrc, hasPhoneVersion } from '../utils/images';

export default function SiteImg({ src, size = 'web', onError, ...props }) {
  const resized = size === 'thumb' ? thumbSrc(src) : webSrc(src);
  const img = (
    <img
      src={resized}
      onError={(event) => {
        const el = event.currentTarget;
        if (resized !== src && src && el.dataset.fallback !== '1') {
          el.dataset.fallback = '1';
          // A <source> would keep winning over the new src, so drop the phone version first
          if (el.parentElement?.tagName === 'PICTURE') el.parentElement.querySelectorAll('source').forEach((s) => s.remove());
          el.src = src; // the resized version is missing: show the original
          return;
        }
        onError?.(event);
      }}
      {...props}
    />
  );
  if (size !== 'web' || !hasPhoneVersion(src)) return img;
  return (
    <picture>
      <source media="(max-width: 767px)" srcSet={phoneSrc(src)} type="image/webp" />
      {img}
    </picture>
  );
}
