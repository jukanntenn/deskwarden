import { useEffect, useState } from 'react';
import { ShieldCheck, Star } from 'lucide-react';

import { REPO_URL, RELEASES_URL } from '../lib/data';
import { cn } from '../lib/ui';

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [stars, setStars] = useState<number | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Best-effort star count; silently hides itself offline.
  useEffect(() => {
    let cancelled = false;
    fetch(`${REPO_URL.replace('https://github.com', 'https://api.github.com/repos')}`, {
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && typeof data?.stargazers_count === 'number') {
          setStars(data.stargazers_count);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <header
      className={cn(
        'fixed inset-x-0 top-0 z-40 border-b transition-colors',
        scrolled ? 'border-hairline bg-canvas/90' : 'border-transparent'
      )}
    >
      <nav className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
        <a href="#top" className="flex items-center gap-2.5">
          <span className="bg-teal flex h-7 w-7 items-center justify-center rounded-md">
            <ShieldCheck className="text-teal-ink h-4 w-4" aria-hidden />
          </span>
          <span className="text-sm font-semibold tracking-tight">Deskwarden</span>
        </a>
        <div className="text-body hidden items-center gap-6 text-sm md:flex">
          <a href="#how" className="hover:text-ink transition-colors">
            How
          </a>
          <a href="#features" className="hover:text-ink transition-colors">
            Features
          </a>
          <a href="#security" className="hover:text-ink transition-colors">
            Security
          </a>
          <a href="#faq" className="hover:text-ink transition-colors">
            FAQ
          </a>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={REPO_URL}
            className="text-body hover:text-ink flex h-8 items-center gap-1.5 rounded-md px-2 text-sm transition-colors"
          >
            <Star className="h-4 w-4" aria-hidden />
            {stars !== null && (
              <span>{new Intl.NumberFormat('en', { notation: 'compact' }).format(stars)}</span>
            )}
          </a>
          <a
            href={RELEASES_URL}
            className="bg-teal text-teal-ink flex h-8 items-center rounded-md px-3 text-sm font-medium transition-opacity hover:opacity-90"
          >
            Download
          </a>
        </div>
      </nav>
    </header>
  );
}
