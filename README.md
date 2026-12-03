# Divine Grace Chips — website

A static website (HTML, CSS, JavaScript; no build step) plus a front-end admin dashboard.

## Pages

| File | What it is |
|---|---|
| `index.html` | Home page: hero, brand collage, why us, delivery tracker animation, reviews |
| `products.html` | Product catalogue; clicking a product opens its details and photo slider |
| `order.html` | Order page: order builder (ripe/unripe lines), customer form, bank-transfer payment step |
| `admin.html` | Admin dashboard: sign in, overview charts, orders, products (**sample data for now**) |

| File | What it does |
|---|---|
| `style.css` | All site styles (colours and fonts are set at the top) |
| `script.js` | Site behaviour, product list, payment account details |
| `admin.css`, `admin.js` | Admin dashboard styles and screens |
| `admin-data.js` | The admin **data layer**: the only place the dashboard reads or saves data |
| `stock.js` | Shared by shop and admin: product availability, **delivery batches** (open / close, the date and delivery locations customers see), the **promo flyer** pop-up, pushed reviews, the product list, and a demo inbox that passes shop orders to the admin |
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

- **Web3Forms key:** replace `YOUR_WEB3FORMS_ACCESS_KEY` in `order.html`.
- **Bank account:** replace the placeholder `PAYMENT_ACCOUNT` details in `script.js`.
- **Product weights:** the weights in `script.js` are placeholders.
- **WhatsApp number:** orders from "Send my order on WhatsApp" go to `BUSINESS_WHATSAPP` in `script.js`
  (currently 0815 725 5322 written as `2348157255322`).
- **Link preview image:** in the `<head>` of `index.html`, `products.html` and `order.html`, change
  `og:image` from `asset/og-image.jpg` to the full address once the site is live
  (e.g. `https://your-site.com/asset/og-image.jpg`). WhatsApp only shows the preview with a full address.
- **Instagram & Facebook:** the footer icons don't link anywhere yet. In the footer of `index.html`,
  `products.html` and `order.html`, replace each `href="#"` with your page address and delete `data-soon`.
- **Promo flyer:** set it in **Admin → Products → Promo flyer**. `asset/promo/sample-flyer.webp` is a made-up
  sample (prices included) for trying the feature; don't publish it as a real offer.
- **Sample reviews:** the home page starts with 5 sample reviews. Remove them in **Admin → Reviews** (bin icon)
  once you have pushed real ones.
- **Admin:** `admin.html` uses a demo sign-in (`admin@divinegrace.ng` / `demo1234`) and sample orders saved
  in the browser only. Do not rely on it until it is connected to a backend (below).

## Admin dashboard → backend

The admin screens only talk to `AdminData` in `admin-data.js`. Each function there has a
`// BACKEND:` comment saying what it should become. To go live, replace each function body
with a real API call that returns the same data shape; the screens don't change.

Suggested backend: **Supabase** (hosted Postgres database + admin sign-in + photo storage),
usable straight from this static site.

| Table | Holds |
|---|---|
| `products` | name, category, price, weight, description, available |
| `product_images` | product photos, in order (Supabase Storage) |
| `orders` | customer, phone, order type, delivery location, address, review, total, payment reference, status |
| `promo` | the promo flyer: image (in storage), button link, show until, description, on/off |
| `reviews` | reviews pushed to the home page: name, label, text, date, order (if it came from one). The site shows the newest 10 |
| `order_items` | product, ripe/unripe, quantity, price at time of order |
| `order_status_history` | each status change with its time (feeds the delivery charts) |
| `stock` | per product: status (full / limited / out), ripe-unripe availability, packs left per type |
| `batches` | numbered delivery batches: expected date, order-closing date, note, show on/off, open/closed, pickup points (list) and home delivery on/off |

Each order stores its `batch_id`, or `awaiting_batch = true` when it was placed after a batch closed
(shown in the admin with a **New batch** tag). Sending that customer the date on WhatsApp moves the
order into the open batch and removes the tag. Opening a batch resets every product to Fully available.

`stock.js` works the same way: today it saves in the browser (so admin changes only reach the shop
in that same browser); with the backend, its load/save become calls to the `stock` table and every
customer sees the same availability.

Order status: `pending` (payment to confirm) → `confirmed` → `out` (out for delivery) → `delivered`, or `cancelled`.
Admin access should be enforced on the backend (Supabase Auth + row-level security), never in the browser.
