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
          <p className="eyebrow">Phase 5</p>
          <p className="lede">
            Projects, datasets, job orchestration, and real LoRA / QLoRA SFT — hardware-aware
            presets, live progress, and adapter artifacts with full experiment lineage.
          </p>
        </div>
      </section>
    </main>
  );
}
