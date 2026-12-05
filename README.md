# Divine Grace Chips — website

A static website (HTML, CSS, JavaScript; no build step) plus a front-end admin dashboard.

**Live at:** https://divinegracechips.pages.dev (Cloudflare Pages, updates automatically from the `main` branch on GitHub).
Admin: https://divinegracechips.pages.dev/admin

## Pages

| File | What it is |
|---|---|
| `index.html` | Home page: hero, brand collage, why us, delivery tracker animation, reviews |
| `products.html` | Product catalogue; clicking a product opens its details and photo slider |
| `order.html` | Order page: order builder (ripe/unripe lines), customer form, bank-transfer payment step |
| `admin.html` | Admin dashboard: sign in, overview charts, orders, products, reviews, flyer (**live data from Supabase**) |

| File | What it does |
|---|---|
| `style.css` | All site styles (colours and fonts are set at the top) |
| `script.js` | Site behaviour, product list, payment account details |
| `admin.css`, `admin.js` | Admin dashboard styles and screens |
| `admin-data.js` | The admin **data layer**: the only place the dashboard reads or saves data |
| `stock.js` | Shared by shop and admin: product availability, **delivery batches** (open / close, the date and delivery locations customers see), the **promo flyer** pop-up, pushed reviews, the product list, and a demo inbox that passes shop orders to the admin |
| `supabase-config.js` | Your Supabase project address and **public** key (empty = demo mode) |
| `backend.js` | The connection to Supabase: loads data, saves admin changes, places orders, admin login |
| `vendor/supabase/` | The official Supabase library (fixed version, kept in the project) |
| `supabase/` | Database setup (`schema.sql`), the order-email script and the setup guide (`SETUP.md`) |
| `asset/products/` | One folder of photos per product; see `asset/products/README.md` |
| `asset/icons/`, `asset/og-image.jpg` | Browser icon and the link-preview card shown on WhatsApp etc. |

## Updating the live site

The pages load their styles and scripts with a version tag, e.g. `style.css?v=20261125`.
Whenever you change a `.css` or `.js` file, change that tag in **all four** `.html` files
(any new number works, e.g. today's date). Browsers then fetch the new files straight away
instead of using an old saved copy, so nobody sees a half-updated page.

**Hero photo:** it comes in two sizes: `asset/hero-chips.webp` (1536 px, laptops and tablets) and
`asset/hero-chips-900.webp` (900 px, phones). If you change the hero photo, replace both.

## Before going live

- **Bank account:** replace the placeholder `PAYMENT_ACCOUNT` details in `script.js`.
- **Product weights:** the weights in `script.js` are placeholders.
- **WhatsApp number:** orders from "Send my order on WhatsApp" go to `BUSINESS_WHATSAPP` in `script.js`
  (currently 0815 725 5322 written as `2348157255322`).
- **If the website address changes** (e.g. your own domain): update `og:url` and `og:image` in the `<head>` of
  `index.html`, `products.html` and `order.html` (WhatsApp needs the full address for the preview image), and
  in Supabase the Site URL, Redirect URLs and the `SITE_URL` secret.
- **Instagram & Facebook:** the footer icons don't link anywhere yet. In the footer of `index.html`,
  `products.html` and `order.html`, replace each `href="#"` with your page address and delete `data-soon`.
- **Promo flyer:** set it in **Admin → Products → Promo flyer**. `asset/promo/sample-flyer.webp` is a made-up
  sample (prices included) for trying the feature; don't publish it as a real offer.
- **Sample reviews:** the home page starts with 5 sample reviews. Remove them in **Admin → Reviews** (bin icon)
  once you have pushed real ones.
- **Test orders:** delete the orders named “TEST ORDER Please Ignore” in **Admin → Orders** (cancel them).

## Supabase (database, admin login, order emails)

The site is connected to Supabase (project address and public key in `supabase-config.js`).
Setting it up from scratch is described step by step in `supabase/SETUP.md`.

- **Shop:** products, stock, delivery batches, reviews and the promo flyer load from Supabase. A copy is kept in
  the browser so pages appear instantly on the next visit, then refresh.
- **Orders:** placed through the database function `place_order()`, which checks everything on the server:
  real products and prices (the total is calculated there), stock limits, the batch's delivery locations,
  phone format and spam limits. Customers give the name on the account they paid from and can add a
  receipt screenshot (stored privately).
- **Order emails:** a database webhook runs the `notify-new-order` script (`supabase/functions/`), which emails
  the admin through Resend.
- **Admin:** real sign-in (Supabase Auth). Only accounts listed in the `admins` table can use the dashboard.
  The dashboard checks for new orders every minute.
- **Passwords:** “Forgot password?” on the login screen emails a reset link that opens the admin page with a
  “Set a new password” window; the key icon at the top of the dashboard changes the password (the current one
  is checked first). In Supabase → **Authentication → URL Configuration**, set **Site URL** and add a
  **Redirect URL** `https://divinegracechips.pages.dev/**` (Site URL: `https://divinegracechips.pages.dev/admin`).
  Supabase's built-in email sends only a few reset emails per hour.
- **Security:** row-level security on every table. Customers can read products, stock, batches, reviews and
  the flyer, and can only add orders through `place_order()`. Orders, phone numbers and receipts are
  visible to admins only. The public key in `supabase-config.js` is meant to be public; never put the
  secret / service_role key in the website.

| Table | Holds |
|---|---|
| `products` | name, category, price, weight, description, photos (first = main) |
| `stock` | per product: full / limited / out, ripe-unripe availability, packs left per type |
| `batches` | numbered delivery batches: date, order-closing date, note, pop-up on/off, pickup points, home delivery |
| `orders` + `order_items` | customer, phone, order type, location, address, review, total, status, batch, paid-from name, receipt, timeline |
| `reviews` | reviews pushed to the home page (the newest 10 are shown) |
| `promo` | the promo flyer |
| `admins` | which logins can use the dashboard |

Order status: `pending` (payment to confirm) → `confirmed` → `out` (out for delivery) → `delivered`, or `cancelled`.

**Demo mode:** set `url` to `''` in `supabase-config.js` and the site runs on sample data saved in the
browser only (demo login `admin@divinegrace.ng` / `demo1234`). The preview links use this.
