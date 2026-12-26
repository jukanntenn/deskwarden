import { Download } from 'lucide-react';

import { REPO_URL, RELEASES_URL } from '../lib/data';
import { button } from '../lib/ui';
import { DemoScene } from './DemoScene';
import { GithubMark } from './icons';

export function Hero() {
  return (
    <section className="px-6 pt-32 pb-24 sm:pt-36">
      <div className="mx-auto max-w-3xl text-center">
        <h1 className="text-5xl leading-[1.08] font-semibold tracking-[-0.02em] text-balance sm:text-6xl">
          Summon your vault.
          <br />
          Anywhere.
        </h1>
        <p className="text-body mx-auto mt-6 max-w-xl text-lg leading-relaxed text-pretty">
          A quick-fill menu for Bitwarden that appears at your cursor. Search, press Enter, done.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <a href={RELEASES_URL} className={button.primary}>
            <Download className="h-4 w-4" aria-hidden />
            Download for Windows
          </a>
          <a href={REPO_URL} className={button.ghost}>
            <GithubMark className="h-4 w-4" />
            View source
          </a>
        </div>
        <p className="text-body/70 mt-4 text-[13px]">
          MIT open source · Windows 10/11 · Needs the Bitwarden CLI
        </p>
      </div>
      <DemoScene />
    </section>
  );
}
