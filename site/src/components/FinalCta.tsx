import { Download, Star } from 'lucide-react';

import { REPO_URL, RELEASES_URL } from '../lib/data';
import { button } from '../lib/ui';

export function FinalCta() {
  return (
    <section className="px-6 py-28 text-center">
      <h2 className="text-4xl font-semibold tracking-[-0.02em]">Ready at your cursor.</h2>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <a href={RELEASES_URL} className={button.primary}>
          <Download className="h-4 w-4" aria-hidden />
          Download for Windows
        </a>
        <a href={REPO_URL} className={button.ghost}>
          <Star className="h-4 w-4" aria-hidden />
          Star on GitHub
        </a>
      </div>
    </section>
  );
}
