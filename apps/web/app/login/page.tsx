'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';

export default function LoginPage() {
  const [email, setEmail] = useState('demo@example.com');
  const [password, setPassword] = useState('Demo12345!');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }); router.push('/dashboard'); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to sign in'); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen grid place-items-center p-6"><form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white p-8 shadow-soft">
    <div className="mb-7"><p className="text-sm font-bold text-brand">APPLYFLOW</p><h1 className="mt-2 text-3xl font-bold">Welcome back</h1><p className="mt-2 text-slate-500">Sign in to organize your next opportunity.</p></div>
    <label className="text-sm font-semibold">Email</label><input className="mt-2 mb-4 w-full rounded-xl border p-3" type="email" value={email} onChange={e=>setEmail(e.target.value)} required />
    <label className="text-sm font-semibold">Password</label><input className="mt-2 mb-4 w-full rounded-xl border p-3" type="password" value={password} onChange={e=>setPassword(e.target.value)} required />
    {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
    <button disabled={busy} className="w-full rounded-xl bg-brand p-3 font-semibold text-white disabled:opacity-50">{busy?'Signing in…':'Sign in'}</button>
    <p className="mt-5 text-center text-sm text-slate-500">New here? <Link className="font-semibold text-brand" href="/register">Create an account</Link></p>
  </form></main>;
}
