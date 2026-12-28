import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import usePageMeta from '../utils/usePageMeta';
import { reviewLink } from '../utils/reviewLink';
import SiteImg from '../components/SiteImg';

// Opened from the "Write a review" button in the "delivered" email or WhatsApp message: the buyer
// rates each product of that order, without an account. The link's key is checked by the server.

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const MAX_COMMENT_LENGTH = 2000;
const STAR_WORDS = ['', 'Not good', 'Could be better', 'Good', 'Very good', 'Excellent'];

function StarPicker({ value, onChange }) {
  const [hovered, setHovered] = useState(0);
  const shown = hovered || value;
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <div className="flex -ml-1.5" role="radiogroup" aria-label="Your rating" onMouseLeave={() => setHovered(0)}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} ${star === 1 ? 'star' : 'stars'}: ${STAR_WORDS[star]}`}
            onClick={() => onChange(star)}
            onMouseEnter={() => setHovered(star)}
            className="p-1.5 rounded-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700"
          >
            <Star size={32} aria-hidden="true" fill={star <= shown ? 'currentColor' : 'none'} className={star <= shown ? 'text-gold' : 'text-gray-300'} />
          </button>
        ))}
      </div>
      <span className="text-sm font-bold text-gray-600" aria-hidden="true">{STAR_WORDS[shown]}</span>
    </div>
  );
}

function ProductReview({ link, product }) {
  const [saved, setSaved] = useState(product.review);
  const [editing, setEditing] = useState(!product.review);
  const [rating, setRating] = useState(product.review?.rating || 0);
  const [comment, setComment] = useState(product.review?.comment || '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const commentId = useId();

  const submit = async (e) => {
    e.preventDefault();
    if (!rating) return setError('Please choose your stars first.');
    if (!comment.trim()) return setError('Please write a few words.');
    setSending(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/api/reviews/order/${encodeURIComponent(link.order)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: link.key, productId: product.id, rating, comment })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Your review could not be saved. Please try again in a minute.');
      setSaved(data.review);
      setEditing(false);
    } catch (err) {
      setError(err instanceof TypeError ? 'No connection. Please check your internet and try again.' : err.message);
    } finally {
      setSending(false);
    }
  };

  const cancel = () => {
    setRating(saved.rating);
    setComment(saved.comment);
    setError('');
    setEditing(false);
  };

  return (
    <section className="bg-white rounded-3xl border border-gray-200 shadow-sm p-5 sm:p-8" aria-label={product.name}>
      <div className="flex items-center gap-4">
        {product.image && (
          <SiteImg size="thumb" src={product.image} alt="" className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 object-cover rounded-2xl border border-gray-100" />
        )}
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-black text-gray-900 leading-snug">{product.name}</h2>
          <p className="text-sm text-gray-500">{product.weights.join(', ')}</p>
        </div>
      </div>

      {editing ? (
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <StarPicker value={rating} onChange={(star) => { setRating(star); setError(''); }} />
          <div>
            <label htmlFor={commentId} className="block text-sm font-bold text-gray-700 mb-1.5">Your review</label>
            <textarea
              id={commentId}
              rows={4}
              maxLength={MAX_COMMENT_LENGTH}
              value={comment}
              onChange={(e) => { setComment(e.target.value); setError(''); }}
              placeholder="How was the aroma, the taste, the packing?"
              className="w-full rounded-2xl border border-gray-300 bg-white p-4 text-base focus:border-emerald-600 focus:outline-none transition-colors"
            />
          </div>
          {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={sending}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold py-3 px-8 rounded-xl transition-colors cursor-pointer"
            >
              {sending && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
              {sending ? 'Posting...' : saved ? 'Update review' : 'Post review'}
            </button>
            {saved && !sending && (
              <button type="button" onClick={cancel} className="w-full sm:w-auto py-3 px-4 font-bold text-gray-600 hover:text-gray-900 cursor-pointer">Cancel</button>
            )}
          </div>
        </form>
      ) : (
        <div className="mt-5 rounded-2xl bg-emerald-50 p-4 sm:p-5" role="status">
          <p className="flex items-center gap-2 font-black text-emerald-800">
            <CheckCircle2 size={20} aria-hidden="true" /> Thank you! Your review is posted.
          </p>
          <div className="mt-3 flex" role="img" aria-label={`${saved.rating} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Star key={star} size={18} aria-hidden="true" fill={star <= saved.rating ? 'currentColor' : 'none'} className={star <= saved.rating ? 'text-gold' : 'text-gray-300'} />
            ))}
          </div>
          <p className="mt-2 text-gray-700 leading-relaxed whitespace-pre-wrap break-words">{saved.comment}</p>
          <button type="button" onClick={() => setEditing(true)} className="mt-3 text-sm font-bold text-emerald-700 hover:underline cursor-pointer">Change my review</button>
        </div>
      )}
    </section>
  );
}

const NO_LINK = 'Please open this page with the "Write a review" button in our email or message.';

export default function WriteReview() {
  usePageMeta('Write a review', undefined, { noindex: true });
  const [link] = useState(reviewLink);
  const [order, setOrder] = useState(null); // { orderId, name, products }
  const [error, setError] = useState(link ? '' : NO_LINK);

  useEffect(() => {
    if (!link) return undefined;
    let cancelled = false;
    fetch(`${API_URL}/api/reviews/order/${encodeURIComponent(link.order)}?key=${encodeURIComponent(link.key)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Your order could not be loaded. Please try again in a minute.');
        if (!cancelled) setOrder(data);
      })
      .catch((err) => !cancelled && setError(err instanceof TypeError ? 'No connection. Please check your internet and try again.' : err.message));
    return () => { cancelled = true; };
  }, [link]);

  if (error) {
    return (
      <div className="max-w-md mx-auto px-4 py-24 text-center">
        <AlertCircle size={48} className="text-amber-600 mx-auto mb-4" aria-hidden="true" />
        <h1 className="text-2xl font-black text-gray-900 mb-2">We can&apos;t open your review page</h1>
        <p className="text-gray-600 mb-6">{error}</p>
        <a href="https://wa.me/918129074658" target="_blank" rel="noopener noreferrer" className="inline-block bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-3 px-6 rounded-xl transition-colors">
          Message us on WhatsApp
        </a>
      </div>
    );
  }
  if (!order) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center" role="status" aria-label="Loading your order">
        <Loader2 size={36} className="text-emerald-700 animate-spin" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14">
      <header className="mb-8 text-center">
        <p className="text-sm font-bold text-gray-500">Order #{order.orderId}</p>
        <h1 className="mt-1 text-3xl sm:text-4xl font-black text-gray-900 tracking-tight">How did you like your order?</h1>
        <p className="mt-3 text-gray-600">
          A line or two is plenty. Your review is shown on our website as <strong className="text-gray-900">{order.name}</strong>{order.name.endsWith('.') ? '' : '.'}
        </p>
      </header>
      {order.products.length > 0 ? (
        <div className="space-y-5">
          {order.products.map((product) => <ProductReview key={product.id} link={link} product={product} />)}
        </div>
      ) : (
        <p className="text-center text-gray-600">The products in this order are no longer in our shop, so they can&apos;t be reviewed.</p>
      )}
      <p className="mt-8 text-center">
        <Link to="/reviews" className="font-bold text-emerald-700 hover:underline">Read what other customers say</Link>
      </p>
    </div>
  );
}
