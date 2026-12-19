import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { identify } from '../../lib/identity';
import Console from './Console';

export const metadata = { title: 'Control Center · dawnproof', robots: { index: false, follow: false } };
export default async function Workspace() {
  const cookie = (await headers()).get('cookie') ?? '';
  const identity = await identify(cookie).catch(() => null);
  if (!identity) redirect('/login');
  return <Console />;
}
