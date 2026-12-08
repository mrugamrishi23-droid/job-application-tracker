'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '../../lib/api';
export default function RegisterPage() {
  const [name,setName]=useState(''); const [email,setEmail]=useState(''); const [password,setPassword]=useState('');
  const [error,setError]=useState(''); const router=useRouter();
  async function submit(e:React.FormEvent){e.preventDefault();setError('');try{await api('/auth/register',{method:'POST',body:JSON.stringify({name,email,password})});await api('/auth/login',{method:'POST',body:JSON.stringify({email,password})});router.push('/dashboard');}catch(err){setError(err instanceof Error?err.message:'Registration failed');}}
  return <main className="min-h-screen grid place-items-center p-6"><form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white p-8 shadow-soft"><p className="text-sm font-bold text-brand">APPLYFLOW</p><h1 className="my-2 text-3xl font-bold">Create your account</h1><label className="text-sm">Name</label><input className="my-2 w-full rounded-xl border p-3" value={name} onChange={e=>setName(e.target.value)} required/><label className="text-sm">Email</label><input className="my-2 w-full rounded-xl border p-3" type="email" value={email} onChange={e=>setEmail(e.target.value)} required/><label className="text-sm">Password (8+ characters)</label><input className="my-2 w-full rounded-xl border p-3" type="password" minLength={8} value={password} onChange={e=>setPassword(e.target.value)} required/>{error&&<p className="text-sm text-red-600">{error}</p>}<button className="mt-3 w-full rounded-xl bg-brand p-3 font-semibold text-white">Create account</button><p className="mt-5 text-center text-sm">Already registered? <Link className="text-brand" href="/login">Sign in</Link></p></form></main>;
}
