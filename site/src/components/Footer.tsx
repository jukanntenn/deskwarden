import { ShieldCheck } from 'lucide-react';

import { REPO_URL } from '../lib/data';

export function Footer() {
  return (
    <footer className="border-hairline border-t px-6 py-10">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 sm:flex-row">
        <a href="#top" className="flex items-center gap-2.5">
          <span className="bg-teal flex h-6 w-6 items-center justify-center rounded-md">
            <ShieldCheck className="text-teal-ink h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="text-sm font-semibold tracking-tight">Deskwarden</span>
        </a>
        <nav className="text-body flex flex-wrap justify-center gap-5 text-sm">
          <a href={REPO_URL} className="hover:text-ink transition-colors">
            GitHub
          </a>
          <a href={`${REPO_URL}/releases`} className="hover:text-ink transition-colors">
            Releases
          </a>
          <a href={`${REPO_URL}/issues`} className="hover:text-ink transition-colors">
            Issues
          </a>
          <a
            href={`${REPO_URL}/tree/main/specs/deskwarden`}
            className="hover:text-ink transition-colors"
          >
            Specifications
          </a>
        </nav>
      </div>
      <div className="text-body/60 mx-auto mt-6 flex max-w-6xl flex-col gap-1 text-xs">
        <span>MIT © 2026 Deskwarden Contributors</span>
        <span>Not affiliated with Bitwarden, Inc.</span>
      </div>
    </footer>
  );
}
