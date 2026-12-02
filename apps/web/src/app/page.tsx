import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Landing } from '@/components/views/landing';

// Home — the marketing landing page (orbital postflare port, verbatim from
// the Vite app) for anonymous visitors; authenticated users skip straight
// to the dashboard. Mirrors the Vite app's `/` → Landing for the public,
// plus a convenience redirect for already-logged-in users.
export default async function Home() {
  const cookieStore = await cookies();
  const token = cookieStore.get('netamplify_token')?.value;
  if (token) {
    redirect('/dashboard');
  }
  return <Landing />;
}
