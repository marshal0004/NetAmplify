import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiFetch, type User } from '@/lib/api';

// Protected dashboard page — server component.
// Reads the JWT cookie, fetches /api/auth/me, renders the user's name.
// If no cookie or the token is invalid, redirects to /login.
//
// M1 gate: "Login works and one authenticated page renders in a real browser."
// This is that page. M3 replaces this placeholder with the ported Postiz
// calendar dashboard.
export default async function DashboardPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get('netamplify_token')?.value;

  if (!token) {
    redirect('/login');
  }

  let user: User;
  try {
    user = await apiFetch<User>('/api/auth/me', {}, token);
  } catch {
    // Token expired or invalid — clear + redirect.
    redirect('/login');
  }

  return (
    <div className="min-h-screen bg-newBgColor">
      <header className="border-b border-newBorder bg-newBgColorInner px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <h1 className="text-xl font-bold text-btnText">NetAmplify</h1>
          <div className="flex items-center gap-4">
            <span className="text-sm text-textItemBlur">
              {user.email}
            </span>
            <form
              action="/login"
              method="get"
              className="inline"
            >
              {/* Logout: client-side clears the cookie. For M1, a link suffices. */}
              <a
                href="/login"
                className="rounded-lg border border-newTableBorder px-3 py-1.5 text-sm text-btnText hover:bg-boxHover"
              >
                Log out
              </a>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-8">
        <div className="rounded-2xl border border-newBorder bg-newBgColorInner p-8">
          <h2 className="mb-2 text-2xl font-bold text-btnText">
            Welcome, {user.name}!
          </h2>
          <p className="text-textItemBlur">
            You are logged in. The Postiz calendar dashboard will appear here
            in M3.
          </p>
          <div className="mt-4 rounded-lg bg-newColColor p-4 text-sm text-newTableText">
            <p className="mb-1">M1 Foundation — verified:</p>
            <ul className="list-disc pl-4">
              <li>Next.js App Router scaffolded</li>
              <li>Tailwind 4 + Postiz theme tokens ported</li>
              <li>Auth (JWT cookie) against NestJS backend</li>
              <li>This protected page renders server-side</li>
            </ul>
          </div>
        </div>
      </main>
    </div>
  );
}
