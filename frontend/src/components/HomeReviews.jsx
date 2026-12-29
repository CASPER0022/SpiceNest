import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import ReviewCard, { Stars } from './ReviewCard';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// "Customer Reviews" on the home page: the average of all reviews and the two newest ones,
// whatever their rating. Nothing is shown while there are no reviews, or if they can't be loaded.
export default function HomeReviews() {
  const [data, setData] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/reviews`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const count = data?.summary?.count || 0;
  if (!count) return null;
  const newest = data.reviews.slice(0, 2);

  return (
    <section aria-labelledby="home-reviews-heading" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 md:pb-16">
      <div className="mb-10">
        <p className="text-xs font-black text-emerald-600 uppercase tracking-widest mb-1.5">From our customers</p>
        <h2 id="home-reviews-heading" className="text-3xl font-black text-gray-900 uppercase tracking-tight">Customer Reviews</h2>
      </div>

      <div className={`grid gap-4 md:gap-6 ${newest.length > 1 ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2'}`}>
        <Link
          to="/reviews"
          className={`group flex flex-col items-center justify-center rounded-3xl bg-emerald-950 p-6 lg:p-8 text-center text-white shadow-sm hover:shadow-xl transition-shadow ${
            newest.length > 1 ? 'md:col-span-2 lg:col-span-1' : ''
          }`}
        >
          <span className="flex items-center gap-4 lg:flex-col lg:gap-2">
            <span className="text-5xl lg:text-6xl font-black">{data.summary.average.toFixed(1)}</span>
            <span className="flex flex-col items-start gap-1.5 lg:items-center">
              <Stars value={data.summary.average} size="w-5 h-5" />
              <span className="text-sm font-semibold text-emerald-50/80">
                {count === 1 ? '1 review from a verified buyer' : `${count} reviews from verified buyers`}
              </span>
            </span>
          </span>
          <span className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-emerald-800">
            Read all reviews <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
          </span>
        </Link>
        {newest.map((review, i) => (
          <ReviewCard key={review.id} review={review} index={i} />
        ))}
      </div>
    </section>
  );
}
