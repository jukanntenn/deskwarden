import { EyeOff, Keyboard, Languages, MousePointer2, ShieldCheck, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { SectionHead } from './SectionHead';

interface Feature {
  icon: LucideIcon;
  title: string;
  body: string;
}

const FEATURES: Feature[] = [
  {
    icon: Zap,
    title: 'Sub-100ms summons',
    body: 'The vault list is cached and warm before you even reach for the hotkey.',
  },
  {
    icon: MousePointer2,
    title: 'Cursor-anchored',
    body: 'The menu appears beside your pointer — multi-monitor aware and workspace-clamped.',
  },
  {
    icon: Keyboard,
    title: 'Keyboard fills',
    body: 'Enter fills the password, Ctrl+Enter fills username and password, Alt fills the username alone.',
  },
  {
    icon: ShieldCheck,
    title: 'DPAPI-wrapped session',
    body: 'The session key is protected by Windows DPAPI and the master password is zeroized after use.',
  },
  {
    icon: EyeOff,
    title: 'No secrets in the web layer',
    body: 'Passwords live only inside short-lived bw.exe processes and are stripped from anything the UI sees.',
  },
  {
    icon: Languages,
    title: 'English + 中文',
    body: 'The whole app ships bilingual, settings included.',
  },
];

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 px-6 py-24">
      <div className="mx-auto max-w-6xl">
        <SectionHead eyebrow="Features" title="Fast where it counts, careful everywhere else." />
        <div className="feature-grid mt-12 grid gap-x-10">
          {FEATURES.map((f) => (
            <div key={f.title}>
              <f.icon className="text-body h-4 w-4" aria-hidden />
              <h3 className="mt-3 text-base font-medium">{f.title}</h3>
              <p className="text-body mt-2 text-sm leading-relaxed">{f.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
