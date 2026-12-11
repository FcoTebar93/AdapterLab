import { ConstellationField } from '../components/ConstellationField';

export function HomePage() {
  return (
    <main className="page landing">
      <section className="landing-hero">
        <div className="landing-hero-copy">
          <p className="eyebrow">Local-first adapter lifecycle</p>
          <h1>Train adapters. Keep the weights yours.</h1>
          <p className="lede">
            AdapterLab runs LoRA and QLoRA on your machine — projects, hardware diagnostics, and
            pinned Hugging Face revisions, floating on a void built for focus.
          </p>
        </div>
        <div className="landing-hero-visual">
          <ConstellationField />
        </div>
      </section>

      <section className="landing-section">
        <div className="landing-section-stack">
          <h2>Collective wisdom, local compute.</h2>
        </div>
        <div className="landing-section-stack">
          <p className="eyebrow">Phase 1</p>
          <p className="lede">
            Create projects, probe your GPU honestly, and pin immutable model revisions — without
            downloading weights until you ask.
          </p>
        </div>
      </section>
    </main>
  );
}
