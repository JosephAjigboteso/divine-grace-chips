// =====================================================================
// notify-new-order · Supabase Edge Function
// ---------------------------------------------------------------------
// Runs on Supabase's servers every time a new order is saved (a
// "Database Webhook" on the orders table calls it), and emails the
// admin the full order through Resend.
//
// Secrets (Supabase → Edge Functions → Secrets), never in the website:
//   RESEND_API_KEY   from resend.com → API Keys
//   ADMIN_EMAIL      where the alerts go (the email you signed up to Resend with)
//   WEBHOOK_SECRET   any long random text; the webhook sends the same text
//   SITE_URL         e.g. https://josephajigboteso.github.io/divine-grace-chips
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// =====================================================================

const env = (k) => Deno.env.get(k) || '';
const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const intlPhone = (p) => '234' + String(p || '').replace(/\D/g, '').replace(/^234/, '').replace(/^0/, '');

// read from the database with the server-only key
const db = async (path, init = {}) => {
  const res = await fetch(`${env('SUPABASE_URL')}${path}`, {
    ...init,
    headers: { apikey: env('SUPABASE_SERVICE_ROLE_KEY'), Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json', ...(init.headers || {}) }
  });
  if (!res.ok) throw new Error(`Database ${res.status}: ${await res.text()}`);
  return res.json();
};

export const buildEmail = ({ order, items, batch, receiptUrl, siteUrl }) => {
  const first = order.customer_name.split(/\s+/)[0];
  const place = order.location === 'Home Delivery' ? `Home Delivery: ${order.address}` : `Pickup: ${order.location}`;
  const when = order.awaiting_batch
    ? 'Ordered between batches: <strong>needs a delivery date</strong> (send it from the admin)'
    : batch ? `Batch ${batch.number}: ${new Date(batch.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}${batch.note ? `, ${esc(batch.note)}` : ''}` : '';
  const rows = items.map((it) => `
      <tr><td style="padding:8px 0;border-bottom:1px solid #eee">${esc(it.name)}${it.type ? ` <span style="color:#8a7a5c">(${esc(it.type)})</span>` : ''} × ${it.qty}</td>
          <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${naira(it.qty * it.price)}</td></tr>`).join('');
  const line = (label, value) => value ? `<tr><td style="padding:4px 12px 4px 0;color:#8a7a5c;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:4px 0">${value}</td></tr>` : '';
  const wa = `https://wa.me/${intlPhone(order.phone)}?text=${encodeURIComponent(`Hi ${first}, thank you for your Divine Grace order ${order.ref}.`)}`;

  const subject = `New order ${order.ref} · ${naira(order.total)} · ${order.customer_name}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f6f1e7;font-family:Arial,Helvetica,sans-serif;color:#231a06">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px">
    <div style="background:#1c140b;color:#f6c744;border-radius:14px 14px 0 0;padding:18px 22px;font-weight:bold;letter-spacing:.08em;font-size:13px">DIVINE GRACE CHIPS · NEW ORDER</div>
    <div style="background:#ffffff;border-radius:0 0 14px 14px;padding:22px">
      <h1 style="margin:0 0 4px;font-size:22px">${esc(order.ref)} · ${naira(order.total)}</h1>
      <p style="margin:0 0 16px;color:#b3261e;font-weight:bold">Payment yet to confirm: check your bank app before confirming.</p>
      <table style="width:100%;border-collapse:collapse;font-size:15px">${rows}
        <tr><td style="padding:10px 0;font-weight:bold">Total</td><td style="padding:10px 0;text-align:right;font-weight:bold">${naira(order.total)}</td></tr></table>
      <table style="margin-top:14px;font-size:14px;border-collapse:collapse">
        ${line('Customer', esc(order.customer_name))}
        ${line('Phone', `<a href="tel:${esc(order.phone)}">${esc(order.phone)}</a>`)}
        ${line('Paid from', esc(order.payer_name))}
        ${line('Receipt', receiptUrl ? `<a href="${esc(receiptUrl)}">View transfer receipt</a> (link works for 7 days)` : '')}
        ${line('Order type', esc(order.order_type))}
        ${line('Delivery', esc(place))}
        ${line('When', when)}
        ${line('Email', esc(order.email))}
        ${line('Review', order.review ? `“${esc(order.review)}”` : '')}
      </table>
      <p style="margin:22px 0 0">
        <a href="${esc(siteUrl)}/admin.html#orders" style="display:inline-block;background:#f0b429;color:#231a06;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:10px">Open in admin</a>
        <a href="${esc(wa)}" style="display:inline-block;margin-left:8px;background:#1f9d55;color:#fff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:10px">WhatsApp ${esc(first)}</a>
      </p>
    </div>
  </div></body></html>`;
  const text = [`New order ${order.ref} · ${naira(order.total)}`, 'Payment yet to confirm.', '',
    ...items.map((it) => `${it.name}${it.type ? ` (${it.type})` : ''} × ${it.qty}: ${naira(it.qty * it.price)}`), '',
    `Customer: ${order.customer_name}`, `Phone: ${order.phone}`, order.payer_name ? `Paid from: ${order.payer_name}` : '',
    `Order type: ${order.order_type}`, place, order.awaiting_batch ? 'Needs a delivery date (ordered between batches)' : '',
    receiptUrl ? `Receipt: ${receiptUrl}` : '', '', `Admin: ${siteUrl}/admin.html#orders`].filter((l) => l !== null).join('\n');
  return { subject, html, text };
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!env('WEBHOOK_SECRET') || req.headers.get('x-webhook-secret') !== env('WEBHOOK_SECRET')) return new Response('Unauthorized', { status: 401 });

  try {
    const payload = await req.json();
    if (payload.type !== 'INSERT' || payload.table !== 'orders' || !payload.record?.id) return new Response('Ignored', { status: 200 });

    // the full order (the webhook's copy is enough, but read it fresh to be safe) + its items + batch
    const [order] = await db(`/rest/v1/orders?id=eq.${payload.record.id}&select=*`);
    if (!order) return new Response('Order not found', { status: 404 });
    const items = await db(`/rest/v1/order_items?order_id=eq.${order.id}&select=name,type,qty,price&order=id`);
    const [batch] = order.batch_id ? await db(`/rest/v1/batches?id=eq.${order.batch_id}&select=number,date,note`) : [];

    // a private link to the transfer receipt, valid for 7 days
    let receiptUrl = '';
    if (order.receipt_path) {
      const signed = await db(`/storage/v1/object/sign/receipts/${order.receipt_path}`, { method: 'POST', body: JSON.stringify({ expiresIn: 604800 }) }).catch(() => null);
      if (signed?.signedURL) receiptUrl = `${env('SUPABASE_URL')}/storage/v1${signed.signedURL}`;
    }

    const mail = buildEmail({ order, items, batch, receiptUrl, siteUrl: env('SITE_URL').replace(/\/$/, '') });
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Divine Grace Orders <onboarding@resend.dev>', to: [env('ADMIN_EMAIL')], subject: mail.subject, html: mail.html, text: mail.text })
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
    return new Response('Sent', { status: 200 });
  } catch (err) {
    console.error(err);
    return new Response('Failed: ' + err.message, { status: 500 });
  }
});
