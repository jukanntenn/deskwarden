import { Minus } from 'lucide-react';

import { REPO_URL } from '../lib/data';
import { SectionHead } from './SectionHead';

function PipeNode({ title, sub, note }: { title: string; sub: string; note: string }) {
  return (
    <div className="flex w-44 flex-col items-center text-center">
      <div className="border-hairline bg-canvas w-full rounded-md border px-3 py-3">
        <div className="text-ink font-mono text-sm">{title}</div>
        <div className="text-body mt-1 text-xs">{sub}</div>
      </div>
      <span className="text-body/60 mt-2 font-mono text-xs" aria-hidden>
        │
      </span>
      <div className="text-body text-xs leading-relaxed">{note}</div>
    </div>
  );
}

const PipeArrow = () => (
  <span className="text-body/60 mx-1 self-center font-mono text-sm sm:mx-3" aria-hidden>
    ──▶
  </span>
);

const FACTS = [
  'Every Bitwarden operation spawns a fresh, short-lived bw.exe process.',
  'The session key is wrapped with Windows DPAPI; the master password is zeroized immediately after use.',
  'Fills go through Win32 SendInput — the same input path as the official client’s autotype.',
  'No localhost server, no clipboard transit, no telemetry of vault data.',
];

export function Security() {
  return (
    <section id="security" className="scroll-mt-20 px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHead eyebrow="Security" title="Your master password never touches the web layer." />
        <div className="border-hairline bg-surface mx-auto mt-12 max-w-3xl rounded-lg border p-6 sm:p-10">
          <div className="flex flex-wrap items-start justify-center gap-y-8">
            <PipeNode title="bw.exe" sub="short-lived process" note="zeroized right after use" />
            <PipeArrow />
            <PipeNode title="session key" sub="DPAPI-wrapped" note="never enters the WebView" />
            <PipeArrow />
            <PipeNode
              title="SendInput"
              sub="Win32 keystrokes"
              note="no clipboard, no localhost HTTP"
            />
          </div>
        </div>
        <ul className="mx-auto mt-8 max-w-2xl space-y-3">
          {FACTS.map((fact) => (
            <li key={fact} className="text-body flex gap-3 text-sm leading-relaxed">
              <Minus className="text-body/50 mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{fact}</span>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-center text-sm">
          <a
            href={REPO_URL}
            className="text-ink decoration-hairline hover:decoration-teal underline underline-offset-4 transition-colors"
          >
            Read the source →
          </a>
        </p>
      </div>
    </section>
  );
}
