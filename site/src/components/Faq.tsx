import { Plus } from 'lucide-react';

import { FAQS } from '../lib/data';
import { SectionHead } from './SectionHead';

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-20 px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHead eyebrow="FAQ" title="Frequently asked." />
        <div className="divide-hairline border-hairline mx-auto mt-10 max-w-2xl divide-y border-y">
          {FAQS.map(([q, a]) => (
            <details key={q} className="group py-4">
              <summary className="text-ink flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
                {q}
                <Plus
                  className="text-body h-4 w-4 shrink-0 transition-transform group-open:rotate-45"
                  aria-hidden
                />
              </summary>
              <p className="text-body mt-3 pr-8 text-sm leading-relaxed">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
