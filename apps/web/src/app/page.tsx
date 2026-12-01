import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

// Home — redirect to /dashboard if authenticated, else /login.
export default async function Home() {
  const cookieStore = await cookies();
  const token = cookieStore.get('netamplify_token')?.value;
  redirect(token ? '/dashboard' : '/login');
}
