import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, Quote, Star } from 'lucide-react';
import Reveal from './Reveal';
import SiteImg from './SiteImg';

const AVATAR_COLORS = ['bg-emerald-600', 'bg-amber-500', 'bg-sky-600', 'bg-rose-500', 'bg-violet-600', 'bg-stone-600'];

export function Stars({ value, size = 'w-4 h-4' }) {
  return (
    <span className="inline-flex gap-0.5 text-gold" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`${size} ${i <= Math.round(value) ? 'fill-current' : 'text-gray-300'}`} />
      ))}
    </span>
  );
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

export default function ReviewCard({ review, index }) {
  const [expanded, setExpanded] = useState(false);
  const long = review.comment.length > 220;
  const subject = review.product || review.farmer;
  const subjectLink = review.product ? (review.product.slug ? `/product/${review.product.slug}` : null) : review.farmer ? `/farmer/${review.farmer.id}` : null;
  const subjectImage = review.product?.image || review.farmer?.image;
  const initials = review.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <Reveal delay={(index % 3) * 80} className="h-full">
      <article className="relative flex h-full flex-col rounded-3xl bg-white border border-gray-100 p-6 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
        <Quote className="absolute right-5 top-5 w-10 h-10 text-emerald-50" aria-hidden="true" />
        <div className="flex items-center gap-3">
          <span className={`w-11 h-11 shrink-0 rounded-full ${AVATAR_COLORS[review.id % AVATAR_COLORS.length]} text-white font-black flex items-center justify-center`}>
            {initials}
          </span>
          <div className="min-w-0">
            <p className="font-black text-gray-900 truncate">{review.name}</p>
            <p className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
              <BadgeCheck className="w-3.5 h-3.5" /> Verified buyer
            </p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <Stars value={review.rating} />
          <span className="text-xs text-gray-400">{formatDate(review.createdAt)}</span>
        </div>
        <p className={`mt-3 text-gray-700 leading-relaxed whitespace-pre-line ${long && !expanded ? 'line-clamp-5' : ''}`}>{review.comment}</p>
        {long && (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-1 self-start text-sm font-extrabold text-emerald-700 hover:underline">
            {expanded ? 'Show less' : 'Read more'}
          </button>
        )}
        {subject && (
          <div className="mt-auto pt-5">
            {subjectLink ? (
              <Link
                to={subjectLink}
                className="group flex items-center gap-3 rounded-2xl bg-gray-50 p-2 pr-4 hover:bg-emerald-50 transition-colors"
              >
                {subjectImage && <SiteImg size="thumb" src={subjectImage} alt="" loading="lazy" className="w-10 h-10 rounded-xl object-cover bg-white" />}
                <span className="flex-1 min-w-0 text-sm font-bold text-gray-700 truncate">
                  {review.farmer && !review.product ? `Farmer: ${subject.name}` : subject.name}
                </span>
                <ArrowRight className="w-4 h-4 text-emerald-700 transition-transform group-hover:translate-x-1" />
              </Link>
            ) : (
              <p className="rounded-2xl bg-gray-50 px-4 py-3 text-sm font-bold text-gray-500">{subject.name}</p>
            )}
          </div>
        )}
      </article>
    </Reveal>
  );
}
