/* ============================================================
   BACKEND — the connection to Supabase
   ------------------------------------------------------------
   Loaded after stock.js on every page. When supabase-config.js has your
   project address, this:
     • fills the shared stores (products, stock, batches, reviews, flyer)
       from Supabase, keeping a copy in the browser so pages appear
       instantly next time, then refreshes them;
     • saves every admin change back to Supabase;
     • places orders through the database's safe place_order() route;
     • handles the admin login, orders, photo uploads and receipts.
   Without a project address, Backend.enabled is false and the site runs
   in demo mode (data in this browser only).
   ============================================================ */
const Backend = (() => {
  const cfg = window.DG_SUPABASE || {};
  const lib = window.supabase;
  const enabled = !!(cfg.url && cfg.key && lib && lib.createClient);
  if (!enabled) return { enabled: false, ready: Promise.resolve(), fresh: Promise.resolve(), onError() {} };

  // a password-reset link lands back on the admin page with "type=recovery" (or an error) in the address;
  // read it before the Supabase library tidies the address up
  const linkInfo = new URLSearchParams((location.hash || '').slice(1) + '&' + (location.search || '').slice(1));
  const recovery = { active: linkInfo.get('type') === 'recovery', error: linkInfo.get('error_description') || (linkInfo.get('error') ? 'This link is not valid.' : '') };

  const client = lib.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'dg-admin-auth' } });
  const CACHE = 'dg-cache-v1';
  let errorHandler = err => console.error(err);
  const fail = (what, error) => { const e = new Error(`${what}: ${error.message || error}`); e.cause = error; errorHandler(e); throw e; };
  const run = async (what, query) => { const { data, error } = await query; if (error) fail(what, error); return data; };
  const quiet = p => p.catch(() => {});                       // fire-and-forget writes report through errorHandler

  /* ---------- database rows ⇄ the shapes the pages use ---------- */
  const toProduct = r => ({ id: r.id, name: r.name, price: r.price, group: r.group, weight: r.weight, desc: r.description, photos: r.photos || [], placeholders: r.placeholders });
  const fromProduct = p => ({ id: p.id, name: p.name, price: p.price, group: p.group, weight: p.weight || '', description: p.desc || '', photos: p.photos || [], placeholders: p.placeholders !== false });
  const toBatch = r => ({ id: r.id, number: r.number, date: r.date, closes: r.closes || '', note: r.note || '', show: r.show, pickups: r.pickups || [], home: r.home, status: r.status, openedAt: r.opened_at, closedAt: r.closed_at || undefined });
  const fromBatch = b => ({ id: b.id, number: b.number, date: b.date, closes: b.closes || null, note: b.note || '', show: b.show !== false, pickups: b.pickups || [], home: b.home !== false, status: b.status, opened_at: b.openedAt || new Date().toISOString(), closed_at: b.closedAt || null });
  const toReview = r => ({ id: r.id, name: r.name, tag: r.tag, text: r.text, date: r.date_label || '', at: r.created_at, sample: r.sample || undefined, orderId: r.order_id || undefined });
  const toPromo = r => (r ? { id: r.version, image: r.image, link: r.link, until: r.until || '', alt: r.alt || '', show: r.show } : null);
  const toOrder = r => ({
    id: r.id, ref: r.ref, paymentRef: r.ref, createdAt: r.created_at,
    customer: { name: r.customer_name, phone: r.phone, email: r.email || '' },
    orderType: r.order_type, location: r.location, address: r.address || '', review: r.review || '',
    items: (r.order_items || []).slice().sort((a, b) => a.id - b.id).map(i => ({ productId: i.product_id, name: i.name, type: i.type, qty: i.qty, price: i.price })),
    total: r.total, status: r.status, history: r.history || [],
    batchId: r.batch_id, awaitingBatch: r.awaiting_batch, payerName: r.payer_name || '', receiptPath: r.receipt_path || ''
  });

  /* ---------- public data: load, keep a copy, tell the pages ---------- */
  const hydrate = snap => {
    Catalog.hydrate(snap.catalog);
    Stock.hydrate(snap.stock);
    Batch.hydrate(snap.batches);
    SiteReviews.hydrate(snap.reviews);
    Promo.hydrate(snap.promo);
  };
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE)); } catch (e) {}
  if (cached) hydrate(cached);                                 // instant start from the last visit

  async function refresh() {
    const [products, stock, batches, reviews, promo] = await Promise.all([
      run('Loading products', client.from('products').select('*').order('sort').order('created_at')),
      run('Loading stock', client.from('stock').select('*')),
      run('Loading batches', client.from('batches').select('*').order('number')),
      run('Loading reviews', client.from('reviews').select('*').order('created_at', { ascending: false }).limit(60)),
      run('Loading flyer', client.from('promo').select('*').eq('id', 1).maybeSingle())
    ]);
    const snap = {
      catalog: products.map(toProduct),
      stock: Object.fromEntries(stock.map(s => [s.product_id, { status: s.status, types: s.types, qty: s.qty || {} }])),
      batches: batches.map(toBatch),
      reviews: reviews.map(toReview),
      promo: toPromo(promo),
      at: Date.now()
    };
    hydrate(snap);
    try { localStorage.setItem(CACHE, JSON.stringify(snap)); } catch (e) {}
    ['catalog', 'stock', 'batches', 'reviews', 'promo'].forEach(DataEvents.emit);
    return snap;
  }

  const fresh = refresh().catch(err => { console.error(err); return null; });
  // pages can start straight away with last visit's copy; first-time visitors wait for the download
  const ready = cached ? Promise.resolve() : fresh;

  /* ---------- admin changes made through the shared stores ---------- */
  const saveStock = (id, entry) => quiet(run('Saving availability', client.from('stock').upsert({ product_id: id, status: entry.status, types: entry.types, qty: entry.qty || {}, updated_at: new Date().toISOString() })));
  const insertBatch = b => quiet(run('Opening the batch', client.from('batches').insert(fromBatch(b))));
  const updateBatch = (id, b) => { const row = fromBatch(b); delete row.id; return quiet(run('Saving the batch', client.from('batches').update(row).eq('id', id))); };
  const insertReview = r => quiet(run('Pushing the review', client.from('reviews').insert({ id: r.id, name: r.name, tag: r.tag || '', text: r.text, order_id: r.orderId || null, created_at: r.at })));
  const deleteReview = id => quiet(run('Removing the review', client.from('reviews').delete().eq('id', id)));

  /* ---------- photos ---------- */
  const dataUrlToBlob = async url => (await fetch(url)).blob();
  const extFor = type => (type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : 'jpg');
  // product photos and flyers: a data: picture becomes a public file address
  async function uploadPhoto(src, folder) {
    if (!String(src).startsWith('data:')) return src;          // already stored (or one of the site's own photos)
    const blob = await dataUrlToBlob(src);
    const path = `${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${extFor(blob.type)}`;
    await run('Uploading the photo', client.storage.from('product-photos').upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false }));
    return client.storage.from('product-photos').getPublicUrl(path).data.publicUrl;
  }

  /* ---------- shop: place an order ---------- */
  async function uploadReceipt(blob, ref) {
    const path = `${new Date().getFullYear()}/${ref}-${Math.random().toString(36).slice(2, 10).padEnd(6, '0')}.${extFor(blob.type)}`;
    const { error } = await client.storage.from('receipts').upload(path, blob, { contentType: blob.type, upsert: false });
    if (error) throw new Error('RECEIPT_UPLOAD: ' + error.message);
    return path;
  }
  async function placeOrder(payload) {
    const { data, error } = await client.rpc('place_order', { p: payload });
    if (error) throw new Error(error.message || 'Order failed');
    return data;
  }

  /* ---------- admin: login ---------- */
  async function isAdmin(userId) {
    const rows = await run('Checking admin access', client.from('admins').select('user_id').eq('user_id', userId));
    return rows.length > 0;
  }
  async function signIn(email, password) {
    const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(/invalid/i.test(error.message) ? 'Incorrect email or password.' : error.message);
    if (!(await isAdmin(data.user.id))) { await client.auth.signOut(); throw new Error('This account is not an admin.'); }
    return { email: data.user.email, name: 'Admin' };
  }
  async function getSession() {
    const { data } = await client.auth.getSession();
    const user = data.session && data.session.user;
    if (!user) return null;
    try { if (!(await isAdmin(user.id))) return null; } catch (e) { return null; }
    return { email: user.email, name: 'Admin' };
  }
  const signOut = () => client.auth.signOut();

  /* ---------- admin: passwords ---------- */
  const friendlyAuth = msg => (/rate limit|too many/i.test(msg) ? 'Too many emails just now. Please wait a while and try again.'
    : /different from the old/i.test(msg) ? 'Choose a password you haven’t used before.'
    : /weak|at least/i.test(msg) ? 'Choose a longer, stronger password.' : msg);
  // emails a link that opens this admin page with a "Set a new password" window
  async function sendPasswordReset(email) {
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname });
    if (error) throw new Error(friendlyAuth(error.message));
  }
  async function setNewPassword(password) {
    const { error } = await client.auth.updateUser({ password });
    if (error) throw new Error(friendlyAuth(error.message));
    recovery.active = false;
  }
  // signed in already: check the current password first, so nobody can change it on a laptop left open
  async function changePassword(current, password) {
    const { data } = await client.auth.getSession();
    const email = data.session && data.session.user.email;
    if (!email) throw new Error('Please sign in again.');
    const check = await client.auth.signInWithPassword({ email, password: current });
    if (check.error) throw new Error('Your current password is not right.');
    await setNewPassword(password);
  }

  /* ---------- admin: orders ---------- */
  const getOrders = async () => (await run('Loading orders', client.from('orders').select('*, order_items(*)').order('created_at', { ascending: false }).limit(1000))).map(toOrder);
  async function updateOrder(id, change) {
    // change(order) edits a fresh copy; only status, batch and history are saved
    const [row] = await run('Loading the order', client.from('orders').select('*, order_items(*)').eq('id', id));
    if (!row) throw new Error('Order not found.');
    const order = toOrder(row);
    change(order);
    const saved = await run('Saving the order', client.from('orders').update({ status: order.status, batch_id: order.batchId || null, awaiting_batch: !!order.awaitingBatch, history: order.history }).eq('id', id).select('*, order_items(*)'));
    return toOrder(saved[0]);
  }
  async function receiptUrl(path) {
    const data = await run('Opening the receipt', client.storage.from('receipts').createSignedUrl(path, 3600));
    return data.signedUrl;
  }

  /* ---------- admin: products and flyer ---------- */
  async function saveProduct(product, existing) {
    const merged = { ...(existing || {}), ...product };
    merged.photos = await Promise.all((merged.photos || []).map(src => uploadPhoto(src, `products/${merged.id}`)));
    const row = fromProduct(merged);
    if (existing) { delete row.id; await run('Saving the product', client.from('products').update(row).eq('id', merged.id)); }
    else await run('Adding the product', client.from('products').insert({ ...row, sort: Date.now() % 2147483647 }));
    return merged;
  }
  const deleteProduct = id => run('Deleting the product', client.from('products').delete().eq('id', id));
  async function savePromo(promo) {
    const image = await uploadPhoto(promo.image, 'promo');
    await run('Saving the flyer', client.from('promo').upsert({ id: 1, version: promo.id, image, link: promo.link, until: promo.until || null, alt: promo.alt || '', show: promo.show !== false, updated_at: new Date().toISOString() }));
    return { ...promo, image };
  }
  const deletePromo = () => run('Removing the flyer', client.from('promo').delete().eq('id', 1));

  return {
    enabled: true, client, ready, fresh, refresh,
    onError: fn => { errorHandler = fn; },
    saveStock, insertBatch, updateBatch, insertReview, deleteReview,
    uploadReceipt, placeOrder,
    signIn, getSession, signOut, recovery, sendPasswordReset, setNewPassword, changePassword, getOrders, updateOrder, receiptUrl,
    saveProduct, deleteProduct, savePromo, deletePromo
  };
})();
