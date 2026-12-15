const STEPS = [
  "Connectez votre wallet Solana.",
  "Saisissez le nom que vous souhaitez pour votre token.",
  "Indiquez le symbole (8 caractères maximum).",
  "Sélectionnez le nombre de décimales (0 pour un token whitelist, 5 pour un token utilitaire, 9 pour un meme coin).",
  "Saisissez la description que vous souhaitez pour votre token SPL.",
  "Téléchargez l'image de votre token (PNG).",
  "Indiquez le supply de votre token.",
  "Cliquez sur Créer, validez la transaction et attendez que votre token soit prêt.",
];

const FAQ = [
  {
    question: "Qu'est-ce que Token Studio ?",
    answer:
      "Outil personnel exécuté localement pour créer des tokens SPL et copier des tokens Pump.fun sur Solana. Aucun frais de service : seuls les frais réseau sont payés, et vos données restent sur votre machine.",
  },
  { question: "Comment créer un token ?", answer: "Renseignez les informations, connectez votre wallet, puis signez la transaction proposée." },
  { question: "Y a-t-il des frais ?", answer: "Non. Seuls les frais réseau Solana (et le dépôt initial d'un pool) sont payés." },
  { question: "Où sont stockés mes tokens ?", answer: "Dans ./data/tokens.json, sur votre machine, ignoré par Git." },
];

export function GuideFaq() {
  return (
    <section id="faq" className="card-surface mt-6 grid gap-0 rounded-2xl md:grid-cols-2">
      <div className="border-b border-line p-6 md:border-b-0 md:border-r">
        <h2 className="mb-4 text-base font-bold">Guide</h2>
        <ol className="grid gap-3">
          {STEPS.map((step, index) => (
            <li key={step} className="grid grid-cols-[28px_1fr] gap-2 text-sm text-muted">
              <span className="font-mono text-xs text-accent">{String(index + 1).padStart(2, "0")}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="p-6">
        <h2 className="mb-4 text-base font-bold">FAQ</h2>
        <div className="grid gap-2">
          {FAQ.map((item) => (
            <details key={item.question} className="group border-b border-line py-2">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm">
                {item.question}
                <span className="text-muted transition group-open:rotate-45">+</span>
              </summary>
              {item.answer ? (
                <p className="mt-2 text-xs leading-relaxed text-muted">{item.answer}</p>
              ) : (
                <p className="mt-2 text-xs text-muted/70">
                  Réponse non exposée dans l&apos;artefact analysé — voir docs/analysis.md.
                </p>
              )}
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
