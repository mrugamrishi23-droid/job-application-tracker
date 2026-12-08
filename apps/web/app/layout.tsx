import './globals.css';
import type { Metadata } from 'next';
import { ServiceWorker } from '../components/ServiceWorker';
export const metadata: Metadata = { title: 'ApplyFlow | Job Application Tracker', description: 'Your job search, organized.', manifest: '/manifest.webmanifest' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><ServiceWorker />{children}</body></html>;
}
