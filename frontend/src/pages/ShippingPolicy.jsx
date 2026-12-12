import usePageMeta from '../utils/usePageMeta';
import { pageMeta } from '../data/pageMeta';

export default function ShippingPolicy() {
  usePageMeta(...pageMeta('/shipping-policy'));

  return (
    <div className="max-w-4xl mx-auto px-4 py-16">
      <h1 className="text-4xl font-black text-gray-900 tracking-tight mb-8">Shipping Policy</h1>

      <div className="prose prose-emerald max-w-none text-gray-700 leading-relaxed space-y-6">
        <section className="space-y-3">
          <h2 className="text-xl font-bold text-emerald-800">Where we deliver</h2>
          <p>
            We deliver to <strong>all of India</strong>. Every order is packed by hand in Idukki, Kerala, and sent with our courier partners
            <strong> Delhivery</strong>, <strong>DTDC</strong> and <strong>India Post</strong>. We choose the one that serves your PIN code best; India Post reaches
            even the most remote PIN codes.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-emerald-800">Shipping charges</h2>
          <p>
            You pay what our courier, <strong>Delhivery</strong>, charges for your parcel. The price depends on the parcel&apos;s weight (your
            packs plus about 100 g of packaging) and on how far it travels from Idukki to your PIN code. For example:
          </p>
          <div className="bg-gray-50 border border-gray-100 p-6 rounded-2xl text-sm font-semibold text-gray-700 space-y-2">
            <p>One 100 g or 250 g pack: about <strong>₹43</strong> within Kerala, about <strong>₹69</strong> to most other cities</p>
            <p>One 500 g pack: about <strong>₹82</strong> within Kerala, about <strong>₹132</strong> to most other cities</p>
            <p>One 1 kg pack: about <strong>₹122</strong> within Kerala, about <strong>₹192</strong> to most other cities</p>
          </div>
          <p>
            Delhivery charges by weight step: every 500 g up to 2 kg, then every 1 kg. So a 700 g parcel costs the same as a 1 kg parcel,
            and you can add more packs up to the end of the step without paying more for shipping. Checkout shows how much more fits.
          </p>
          <p>
            The North-East, Jammu and Kashmir, Ladakh and the islands cost a little more. The exact shipping charge for your order is shown at
            checkout as soon as you enter your PIN code, before you pay. There are no other delivery charges.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-emerald-800">Dispatch and delivery times</h2>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Dispatch:</strong> packed and dispatched within 2 working days of your order (Monday to Saturday).</li>
            <li><strong>Delivery:</strong> usually, after dispatch: 1–4 days within Kerala; 3–5 days to Tamil Nadu, Puducherry and Karnataka; 4–7 days to Andhra Pradesh, Telangana, Maharashtra and Goa; 5–8 days to the rest of India; and 7–12 days to the North-East, Sikkim, Jammu, Kashmir and Ladakh, Andaman and Nicobar, and Lakshadweep. The checkout shows the estimated delivery dates for your PIN code.</li>
          </ul>
          <p>Delivery times are estimates from our courier partners and can be longer during holidays, heavy rain or other events outside our control.</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-emerald-800">Tracking your order</h2>
          <p>
            Once your order is shipped, we send you the courier name and tracking number by email. You can also follow your order on our{' '}
            <a href="/track-order" className="text-emerald-700 font-semibold hover:underline">Track Order</a> page, or in{' '}
            <a href="/orders" className="text-emerald-700 font-semibold hover:underline">My Orders</a> if you have an account.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-emerald-800">Address and delivery attempts</h2>
          <p>
            Please check your address, PIN code and phone number before you pay: the courier calls this number to deliver. If a parcel comes back to us
            because the address was wrong or nobody accepted it, we will contact you to send it again; the new shipping charge is then payable by you.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-emerald-800">Damaged or wrong items</h2>
          <p>
            If your parcel arrives damaged or contains the wrong item, tell us within <strong>7 days of delivery</strong> with photos and we will send a
            replacement or refund you. See our{' '}
            <a href="/cancellation-return" className="text-emerald-700 font-semibold hover:underline">Cancellation &amp; Return Policy</a>.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-emerald-800">Questions</h2>
          <p>
            WhatsApp or call us at <strong>+91 8129074658</strong> (Monday to Saturday, 9 AM–6 PM), or email{' '}
            <strong>info.idukkiorigins@gmail.com</strong>.
          </p>
        </section>
      </div>
    </div>
  );
}
