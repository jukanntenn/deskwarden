import { Faq } from './components/Faq';
import { Features } from './components/Features';
import { FinalCta } from './components/FinalCta';
import { Footer } from './components/Footer';
import { Hero } from './components/Hero';
import { HowItWorks } from './components/HowItWorks';
import { Nav } from './components/Nav';
import { OpenSource } from './components/OpenSource';
import { Reveal } from './components/Reveal';
import { Security } from './components/Security';

export default function App() {
  return (
    <>
      <Nav />
      <main id="top">
        <Hero />
        <Reveal>
          <HowItWorks />
        </Reveal>
        <Reveal>
          <Features />
        </Reveal>
        <Reveal>
          <Security />
        </Reveal>
        <OpenSource />
        <Reveal>
          <Faq />
        </Reveal>
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
