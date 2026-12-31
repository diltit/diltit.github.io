# Did I Like That?

A small web app for remembering the dishes you loved — and telling a friend exactly what to order.

The site is meant to live at [https://diltit.github.io/](https://diltit.github.io/). Accounts and shared notes use [Supabase](https://supabase.com). Until those keys are added, the app runs in **Demo Mode**: a full notebook of sample restaurants, dishes, and friend recommendations, stored only in your browser.

## Try it on your computer

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. You land as Eddie, with places already filled in. The password for every sample person (`eddie@demo.local`, `maya@demo.local`, `jordan@demo.local`, `sam@demo.local`) is `demo`.

To point a local copy at your own Supabase project, copy `.env.example` to `.env.local`, paste the two values, and restart `npm run dev`.

## Put it on the internet

The live site is built by GitHub Actions and published with GitHub Pages. Do these three things in order.

### 1. Turn on GitHub Pages

1. Open this repository on GitHub.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.

Every push to `main` runs `.github/workflows/deploy.yml`, which builds the app and publishes it. If the first run fails because Pages was still turned off, turn it on and re-run the workflow from the **Actions** tab.

Refreshing a page such as a restaurant still opens the app. The build copies `index.html` to `404.html`, which is how GitHub Pages lets the app handle its own addresses.

### 2. Create the database

1. Create a free project at [supabase.com](https://supabase.com).
2. In that project, open the **SQL Editor**.
3. Start a new query, paste the whole file `supabase/schema.sql`, and run it.

That file creates the tables (`profiles`, `restaurants`, `dish_entries`, `friendships`, `recommendations`, `want_to_try`, `groups`, `group_members`, `group_recommendations`), indexes, a trigger that makes a profile when someone signs up, a public `avatars` storage bucket, site-admin dashboard functions, group guardrails, and row level security so people only see what they should.

If the database was already created from an older copy of `schema.sql`, open the SQL Editor and run the newer migration files instead of starting over:

- `supabase/migrations/002_city_state_and_groups.sql` adds city and state, groups, and the new row rules without deleting existing restaurants or the old neighborhood values.
- `supabase/migrations/003_avatars_and_discover.sql` adds profile photos, the `avatars` storage bucket and its policies, and optional restaurant latitude and longitude. It does not delete existing rows.
- `supabase/migrations/004_admin_and_group_guardrails.sql` adds site admins, group archive, a group creation cap, duplicate-name protection, and the admin dashboard functions. It does not delete existing rows. After it runs, grant the first admin in the SQL editor with `update public.profiles set is_admin = true where handle = 'your_handle';`.
- `supabase/migrations/007_group_cap_and_profile_grants.sql` raises the active-group creation cap to 10, flags admins when someone is near that limit, and revokes leftover anon privileges on `profiles` and other public tables.
- `supabase/migrations/008_friend_invites_and_suggestions.sql` adds personal invite links and a friends-of-friends suggestion list. It does not delete existing rows. After it runs, add `https://diltit.github.io/invite/*` (and your local `/invite/*` URL if you test it) under **Authentication → URL Configuration** so email confirmation can return to an invite.
- `supabase/migrations/009_ranks_rewards_and_notifications.sql` adds contribution points, food ranks, recommendation thank-yous, and in-app notifications. It backfills points from existing dishes, restaurants, and recommendations. It does not delete existing rows. Do not run it until this change is approved.
- `supabase/migrations/005_friendship_membership_and_restaurant_guards.sql` freezes friendship parties, limits membership reads to people in the group, and blocks deleting a restaurant while other people still have logs there. It does not delete existing rows.
- `supabase/migrations/006_profile_privacy_and_data_guards.sql` hides profiles from anonymous clients, keeps `is_admin` off the public column grants, treats the same restaurant name in two cities as different places, requires recommendation dish links to belong to the sender, and limits avatar URLs to this project’s storage bucket. It does not delete existing rows. If two restaurants already share a name, city, and state, the unique index is skipped.

For a friend group that wants to sign in right away: open **Authentication → Providers → Email** and turn off **Confirm email**. If you leave it on, the app replaces the sign-up form with a confirmation screen and asks people to check their inbox before they can sign in.

Password reset uses Supabase email. In **Authentication → URL Configuration**, add `https://diltit.github.io/reset-password` (and your local URL if you test it) as a redirect URL. The Sign in screen has **Forgot password?**.

### 3. Give the site the two keys, then rebuild

The site is built once per workflow run. The keys have to be present when that build happens.

1. In Supabase, open **Project Settings → API**.
2. Copy the **Project URL** and the **anon public** key. Use the anon key, never the `service_role` key.
3. In the GitHub repository, go to **Settings → Secrets and variables → Actions**.
4. Add a **variable** named `VITE_SUPABASE_URL` with the Project URL.
5. Add a **secret** named `VITE_SUPABASE_ANON_KEY` with the anon key.
   Either value can be a variable or a secret. The workflow checks both.
6. Open the **Actions** tab and re-run **Deploy to GitHub Pages**.

The anon key is designed to live in the browser. Protection comes from the row rules in `supabase/schema.sql`: you edit your own dishes, and friends can read them only after a request is accepted.

If the published site still says Demo Mode, the keys were empty when it was built. Add them and re-run the workflow.

## What you can do

- Sign up, sign in, sign out, and reset a forgotten password. Your profile has a name, a unique `@handle`, a color, and an optional photo.
- Add and edit restaurants (name, cuisine, city, state, a shared note) and search or filter them by city and state. Find Me looks up nearby spots and can save the pin. Older neighborhood notes stay in the database and still show until a city is added. You can delete a place you added only when nobody else has logged a dish, sent a recommendation, or saved a want-to-try there.
- Log a dish: category, a Loved it / Liked it / Skip it verdict, an optional 1–5 rating, “Must order again”, notes, and the date.
- Filter by restaurant, dish, cuisine, city, state, or verdict.
- Send a friend request by `@handle`, share your personal invite link or QR code, accept requests, and see each other’s dishes on the restaurant page. People you may know suggests friends of friends without making the whole user list searchable.
- Create a group, request to join one, and — as an admin — approve requests, remove members, promote another admin, archive, or delete the group. People can keep at most 10 active groups, and the create form points out similar groups so you can join instead of duplicating one. Inside a group you belong to, filter the group’s recommendations and loved dishes by city and state.
- Site admins can open `/admin` for totals, recent signups, loved dishes, and group moderation.
- Recommend a specific dish to a friend or to a group, read incoming and sent recommendations, and save one to a Want to Try list.
- Open Discover on the Recs page to browse loved dishes and recommendations from friends and groups. Filter by city and state, or use Near Me to fill those filters from your current location.
- Earn points for logging dishes, adding restaurants, and recommendations friends actually try. Ranks run from Taster to DILT Legend. A bell lists thank-yous, rank-ups, and friend news.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the local site |
| `npm run typecheck` | Check TypeScript |
| `npm run lint` | Lint the app |
| `npm test` | Run unit tests |
| `npm run build` | Typecheck and build the site into `dist/` |
| `npm run preview` | Serve the built site locally |
