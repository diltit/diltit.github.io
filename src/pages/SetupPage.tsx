import { demoMode } from '../lib/config'
import { usePageTitle } from '../lib/usePageTitle'

export function SetupPage() {
  usePageTitle('Setup')
  return (
    <article className="space-y-8">
      <div>
        <h1>Connect your own accounts</h1>
        <p className="mt-3 max-w-xl text-muted">
          {demoMode
            ? 'Right now this is Demo Mode. The sample notebook lives in this browser and disappears if you clear site data. Three steps turn on real accounts that friends can share.'
            : 'Supabase is connected for this build. These are the same steps if you ever need to set it up again.'}
        </p>
      </div>
      <Step
        n="1"
        title="Turn on GitHub Pages"
        body="On GitHub, open this repository’s Settings, then Pages. Under Build and deployment, set Source to GitHub Actions. Pushes to main publish the site at https://diltit.github.io/."
      />
      <Step
        n="2"
        title="Create the database"
        body="Create a free project at supabase.com. Open the SQL Editor, start a new query, paste the entire file supabase/schema.sql, and run it. If that database already exists, run supabase/migrations/002_city_state_and_groups.sql, then supabase/migrations/003_avatars_and_discover.sql, then supabase/migrations/004_admin_and_group_guardrails.sql, then supabase/migrations/005_friendship_membership_and_restaurant_guards.sql, then supabase/migrations/006_profile_privacy_and_data_guards.sql, then supabase/migrations/007_group_cap_and_profile_grants.sql, then supabase/migrations/008_friend_invites_and_suggestions.sql, then supabase/migrations/009_ranks_rewards_and_notifications.sql so city, state, groups, profile photos, restaurant coordinates, site admins, group guardrails, friendship identity, membership visibility, shared restaurant deletes, profile privacy, restaurant uniqueness, the 10-group creation cap, tightened profile grants, invite links, friend suggestions, ranks, rewards, and notifications are added without deleting rows. After the last file, grant the first admin with update public.profiles set is_admin = true where handle = 'your_handle'. For a friend group that wants to sign in immediately, open Authentication, then Providers, then Email, and turn off Confirm email. For password reset, add https://diltit.github.io/reset-password under Authentication → URL Configuration. For invite links that survive email confirmation, also add https://diltit.github.io/invite/*."
      />
      <Step
        n="3"
        title="Give the site the two keys, then rebuild"
        body="In Supabase, open Project Settings, then API. Copy the Project URL and the anon public key — not the service_role key. In the GitHub repository, open Settings, then Secrets and variables, then Actions. Add a variable named VITE_SUPABASE_URL with the Project URL, and a secret named VITE_SUPABASE_ANON_KEY with the anon key. Then open the Actions tab and re-run Deploy to GitHub Pages. The site is built once per run, so the keys are only picked up when that workflow runs again."
      />
      <p className="text-sm leading-relaxed text-muted">
        The anon key is meant to live in the browser. What protects the data is the row rules in supabase/schema.sql: you can edit your own dishes, friends can read them after a request is accepted, and people in a group you belong to can read one another’s dishes.
      </p>
    </article>
  )
}

function Step({ n, title, body }: { n: string; title: string; body: string }) {
  return (
    <section className="card p-5">
      <p className="text-sm font-semibold text-ember">Step {n}</p>
      <h2 className="mt-1">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
    </section>
  )
}
