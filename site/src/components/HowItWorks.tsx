import { Keycap } from './Keycap';
import { SectionHead } from './SectionHead';

export function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-20 px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHead eyebrow="How it works" title="Three keystrokes from cursor to login." />
        <div className="steps-grid mt-12 grid">
          <div>
            <p className="text-body font-mono text-xs tracking-[0.16em] uppercase">01 · Summon</p>
            <div className="mt-3 flex gap-1.5" aria-label="Control, Alt, Backslash">
              <Keycap>Ctrl</Keycap>
              <Keycap>Alt</Keycap>
              <Keycap>\</Keycap>
            </div>
            <p className="text-body mt-3 text-sm leading-relaxed">
              The menu appears wherever your cursor is — in any app, on any monitor.
            </p>
          </div>
          <div>
            <p className="text-body font-mono text-xs tracking-[0.16em] uppercase">02 · Search</p>
            <div className="mt-3 flex gap-1.5" aria-label="Type to filter">
              <Keycap>g</Keycap>
              <Keycap>i</Keycap>
              <Keycap>t</Keycap>
            </div>
            <p className="text-body mt-3 text-sm leading-relaxed">
              The whole vault filters as you type. ↑ ↓ to pick.
            </p>
          </div>
          <div>
            <p className="text-body font-mono text-xs tracking-[0.16em] uppercase">03 · Fill</p>
            <div className="mt-3 flex gap-1.5" aria-label="Enter">
              <Keycap>⏎</Keycap>
            </div>
            <p className="text-body mt-3 text-sm leading-relaxed">
              The password is typed straight into the focused field. Nothing transits the clipboard.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
