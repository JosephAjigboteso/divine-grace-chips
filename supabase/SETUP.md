# Setting up Supabase (database) and Resend (order emails)

About 20 minutes in total. Labels in the Supabase dashboard sometimes move a little; look for the
same words nearby.

---

## 1. Create the Supabase project

1. Go to **supabase.com** → **Start your project** → sign up (GitHub or email).
2. **New project**:
   - **Organization:** your personal one, **Free** plan
   - **Name:** `divine-grace-chips`
   - **Database password:** press **Generate**, then save it in a safe place (password manager or notes)
   - **Region:** **West EU (London)** or **Central EU (Frankfurt)**: the closest to Nigeria
   - **Data access:** keep **Enable Data API** ticked, and tick **Enable RLS on new tables automatically**.
     “Grant API access to new tables automatically” can stay off: `schema.sql` gives each table exactly the access it needs.
3. Press **Create new project** and wait about 2 minutes.
4. Open **Project Settings → API Keys** (or **Data API**) and copy:
   - the **Project URL**, like `https://abcdxyz.supabase.co`
   - the **publishable key** (`sb_publishable_…`) or **anon public** key

   These two are meant to be public: they go in the website, and the security rules protect the data.
   **Never share the `service_role` / secret key** with anyone, including in chat.

## 2. Create the tables and security rules

1. Supabase → **SQL Editor** → **New query**.
2. Paste the whole of `supabase/schema.sql` and press **Run**.
3. You should see **Success. No rows returned**. (Running it again later is safe.)

## 3. Your admin login

1. **Authentication → Users → Add user → Create new user**:
   your email + a strong password, and tick **Auto Confirm User**.
2. **SQL Editor → New query**, paste this with **your email**, press **Run**:

   ```sql
   insert into public.admins (user_id, email)
   select id, email from auth.users where email = 'YOUR-EMAIL@example.com';
   ```
3. **Authentication → Sign In / Providers**: turn **off** “Allow new users to sign up”,
   so nobody else can create an account.

## 4. Resend (sends the order emails)

1. Go to **resend.com** → sign up with **the email you want the order alerts sent to**.
2. **API Keys → Create API Key** → permission **Sending access** → copy the key (`re_…`).
   Keep it private: you paste it into Supabase in the next step, never into chat or the website.

## 5. The email script

1. Supabase → **Edge Functions → Deploy a new function → Via Editor**.
2. Name it **`notify-new-order`**, replace the example code with the whole of
   `supabase/functions/notify-new-order/index.ts`, and press **Deploy**.
3. **Edge Functions → Secrets** → add these four:

   | Name | Value |
   |---|---|
   | `RESEND_API_KEY` | the `re_…` key from step 4 |
   | `ADMIN_EMAIL` | the email you signed up to Resend with |
   | `WEBHOOK_SECRET` | make up a long random password (25+ letters and numbers) |
   | `SITE_URL` | `https://josephajigboteso.github.io/divine-grace-chips` |

## 6. Send an email for every new order

1. Supabase → **Database → Webhooks** (press **Enable webhooks** if asked) → **Create a new hook**:
   - **Name:** `new-order-email`
   - **Table:** `orders` · **Events:** tick **Insert** only
   - **Type:** **Supabase Edge Functions** → function **`notify-new-order`**, method **POST**
   - **HTTP Headers → Add a new header:** name `x-webhook-secret`, value **the same `WEBHOOK_SECRET`** as step 5
2. Press **Create webhook**.

Done. Every order placed on the website is saved in Supabase and emailed to you.
If an email doesn't arrive: **Edge Functions → notify-new-order → Logs** shows what went wrong.
