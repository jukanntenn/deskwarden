import { Box, Scale, Star } from 'lucide-react';

import { REPO_URL } from '../lib/data';

export function OpenSource() {
  return (
    <section className="border-hairline bg-surface border-y">
      <div className="text-body mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-12 gap-y-4 px-6 py-10 text-sm">
        <a href={REPO_URL} className="hover:text-ink flex items-center gap-2 transition-colors">
          <Star className="h-4 w-4" aria-hidden />
          Star on GitHub
        </a>
        <span className="flex items-center gap-2">
          <Scale className="h-4 w-4" aria-hidden />
          MIT License
        </span>
        <span className="flex items-center gap-2">
          <Box className="h-4 w-4" aria-hidden />
          Built with Tauri 2
        </span>
      </div>
    </section>
  );
}
