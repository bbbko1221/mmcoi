export const DEX_LINKS = [
  { id: "raydium", label: "Raydium CPMM", url: "https://raydium.io/portfolio/?position_tab=standard" },
  { id: "meteora", label: "Meteora DLMM", url: "https://app.meteora.ag/dlmm" },
  { id: "pumpfun", label: "Pump.fun", url: "https://pump.fun/" },
] as const;

const LAMPORTS_PER_SOL = 1_000_000_000;

export type MintOption = { mint: string; label: string; isPumpfun: boolean };

export function LiquidityCreateForm(props: {
  mintA: string;
  mintOptions?: MintOption[];
  amountA: string;
  amountB: string;
  poolFeeLamports: number;
  solUsd: number | null;
  busy: boolean;
  onMint: (value: string) => void;
  onAmountA: (value: string) => void;
  onAmountB: (value: string) => void;
  onSubmit: () => void;
}) {
  const options = props.mintOptions ?? [];
  const selected = options.find((o) => o.mint === props.mintA);
  return (
    <div className="mt-5 rounded-xl border border-line bg-canvas/40 p-4">
      <h3 className="text-sm font-semibold">Nouveau pool Raydium CPMM (token / SOL)</h3>
      <p className="mt-1 text-xs text-muted">
        Aucun marché OpenBook requis. Les transactions sont construites côté serveur, simulées, signées
        dans votre wallet, puis envoyées. Seuls les frais réseau et le dépôt initial sont payés.
      </p>
      <label className="mt-4 flex flex-col gap-1" htmlFor="pool-mint-options">
        <span className="text-xs text-muted">Coin créé localement (historique `./data/tokens.json`)</span>
        <select
          id="pool-mint-options"
          className="field-base text-xs"
          value={selected ? selected.mint : ""}
          onChange={(e) => props.onMint(e.target.value)}
          disabled={options.length === 0}
        >
          <option value="">{options.length === 0 ? "Aucun coin dans l'historique local" : "— choisir un coin créé —"}</option>
          {options.map((option) => (
            <option key={option.mint} value={option.mint}>
              {option.label}
            </option>
          ))}
        </select>
        {options.length === 0 ? (
          <span className="text-[11px] text-muted">
            Créez d&apos;abord un token (« Créer un token » ou « Copier Pump.fun ») : il apparaîtra ici.
          </span>
        ) : null}
        {selected?.isPumpfun ? (
          <span className="text-[11px] leading-relaxed text-amber-200">
            Token Token-2022 (Pump.fun) : la préparation de pool actuelle refuse ces mints. Pour créer un
            pool, utilisez un token <strong>SPL classique</strong> créé via « Créer un token ».
          </span>
        ) : null}
      </label>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1" htmlFor="pool-mint-a">
          <span className="text-xs text-muted">Mint du token (mint A)</span>
          <input
            id="pool-mint-a"
            className="field-base font-mono text-xs"
            value={props.mintA}
            onChange={(e) => props.onMint(e.target.value.trim())}
            placeholder="Adresse du mint"
          />
        </label>
        <label className="flex flex-col gap-1" htmlFor="pool-amount-a">
          <span className="text-xs text-muted">Montant token (unités brutes)</span>
          <input
            id="pool-amount-a"
            className="field-base font-mono text-xs"
            inputMode="numeric"
            value={props.amountA}
            onChange={(e) => props.onAmountA(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="1000000000"
          />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2" htmlFor="pool-amount-b">
          <span className="text-xs text-muted">Montant SOL (lamports)</span>
          <input
            id="pool-amount-b"
            className="field-base font-mono text-xs"
            inputMode="numeric"
            value={props.amountB}
            onChange={(e) => props.onAmountB(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="100000000"
          />
          <span className="text-[11px] text-muted">
            = {(Number(props.amountB || 0) / LAMPORTS_PER_SOL).toFixed(4)} SOL
            {props.solUsd ? ` ≈ $${((Number(props.amountB || 0) / LAMPORTS_PER_SOL) * props.solUsd).toFixed(2)}` : ""}
          </span>
        </label>
      </div>
      <p className="mt-3 text-[11px] text-muted">
        Frais de création du pool : {(props.poolFeeLamports / LAMPORTS_PER_SOL).toFixed(4)} SOL
        {props.solUsd ? ` (≈ $${((props.poolFeeLamports / LAMPORTS_PER_SOL) * props.solUsd).toFixed(2)})` : ""} · aucun
        frais de service.
      </p>
      <button type="button" className="btn-primary mt-4 w-full" disabled={props.busy} onClick={props.onSubmit}>
        {props.busy ? "Création du pool…" : "Créer le pool"}
      </button>
    </div>
  );
}

export function LiquidityVerifyForm(props: {
  signature: string;
  busy: boolean;
  onSignature: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="mt-5 rounded-xl border border-line bg-canvas/40 p-4">
      <h3 className="text-sm font-semibold">Enregistrer un pool existant</h3>
      <p className="mt-1 text-xs text-muted">
        Le serveur vérifie le signataire, l&apos;absence d&apos;erreur et une instruction de pool connue
        avant l&apos;enregistrement.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="pool-signature">Signature de transaction</label>
        <input
          id="pool-signature"
          className="field-base font-mono text-xs"
          value={props.signature}
          onChange={(e) => props.onSignature(e.target.value)}
          placeholder="Signature de transaction Solana"
        />
        <button type="button" className="btn-primary flex-none" disabled={props.busy} onClick={props.onSubmit}>
          {props.busy ? "Vérification…" : "Vérifier"}
        </button>
      </div>
    </div>
  );
}

export function LiquidityWithdrawForm(props: {
  poolId: string;
  pools?: Array<Record<string, unknown>>;
  onSelectPool?: (poolId: string) => void;
  checkingLp?: boolean;
  lpBalance: string;
  lpAmount: string;
  slippageBps: number;
  busy: boolean;
  onPoolId: (value: string) => void;
  onLpAmount: (value: string) => void;
  onSlippage: (value: number) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="mt-5 rounded-xl border border-line bg-canvas/40 p-4">
      <h3 className="text-sm font-semibold">Retirer une liquidité Raydium CPMM</h3>
      <p className="mt-1 text-xs text-muted">
        Le solde LP est relu on-chain côté serveur. Seules les LP détenues par le wallet connecté peuvent
        être retirées. Vous signez explicitement dans Phantom ; aucun retrait n&apos;est effectué sans votre accord.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 sm:col-span-2" htmlFor="withdraw-pool-id">
          <span className="text-xs text-muted">Pool CPMM (poolId)</span>
          <input
            id="withdraw-pool-id"
            className="field-base font-mono text-xs"
            value={props.poolId}
            onChange={(e) => props.onPoolId(e.target.value.trim())}
            placeholder="Adresse du compte de pool"
          />
        </label>
        {props.pools && props.pools.length > 0 ? (
          <div className="sm:col-span-2">
            <span className="text-[11px] text-muted">Vos pools enregistrés — un clic vérifie le solde LP :</span>
            <div className="mt-1 flex flex-wrap gap-2">
              {props.pools.map((pool, i) => {
                const id = String(pool.poolId ?? pool.txId ?? "");
                if (!id) return null;
                return (
                  <button
                    key={`${id}-${i}`}
                    type="button"
                    className="btn-ghost text-[11px]"
                    onClick={() => props.onSelectPool?.(id)}
                  >
                    {String(pool.dex ?? "pool")} · {id.slice(0, 6)}…{id.slice(-4)}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <label className="flex flex-col gap-1" htmlFor="withdraw-lp-amount">
          <span className="text-xs text-muted">Montant LP (unités brutes)</span>
          <input
            id="withdraw-lp-amount"
            className="field-base font-mono text-xs"
            inputMode="numeric"
            value={props.lpAmount}
            onChange={(e) => props.onLpAmount(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder={props.lpBalance || "montant LP"}
          />
          {props.lpBalance ? (
            <span className="text-[11px] text-muted">Solde LP on-chain : {props.lpBalance} (vide = tout retirer)</span>
          ) : null}
        </label>
        <label className="flex flex-col gap-1" htmlFor="withdraw-slippage">
          <span className="text-xs text-muted">Slippage maximum (%) · 0–10</span>
          <input
            id="withdraw-slippage"
            className="field-base font-mono text-xs"
            inputMode="numeric"
            value={String(props.slippageBps / 100)}
            onChange={(e) => {
              const value = Number(e.target.value.replace(/[^0-9.]/g, ""));
              props.onSlippage(Number.isFinite(value) ? Math.min(Math.max(Math.round(value * 100), 0), 1000) : 100);
            }}
          />
        </label>
      </div>
      <button
        type="button"
        className="btn-primary mt-4 w-full"
        disabled={props.busy || props.checkingLp || !props.poolId.trim()}
        onClick={props.onSubmit}
      >
        {props.checkingLp ? "Lecture du solde LP…" : props.busy ? "Signature en cours…" : "Retirer la liquidité"}
      </button>
      <p className="mt-2 text-center text-[11px] text-muted">
        Le montant LP se remplit automatiquement après vérification du solde — inutile de le saisir.
      </p>
    </div>
  );
}

export function PoolHistory(props: {
  pools: Array<Record<string, unknown>>;
  onRemove: (txId: string) => void;
}) {
  return (
    <div className="mt-6 grid gap-3">
      {props.pools.length === 0 ? <p className="text-sm text-muted">Aucun pool enregistré.</p> : null}
      {props.pools.map((pool, index) => (
        <article key={`${String(pool.txId ?? index)}-${index}`} className="rounded-xl border border-line bg-canvas/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{String(pool.dex ?? "pool")}</p>
              <p className="mt-1 text-[11px]">
                {String(pool.lpLocked) === "true" ? (
                  <span className="rounded bg-accent/15 px-1.5 py-0.5 text-accent">LP verrouillée</span>
                ) : (
                  <span className="rounded bg-danger/15 px-1.5 py-0.5 text-danger">LP non verrouillée</span>
                )}
              </p>
              <p className="break-all font-mono text-[11px] text-muted">{String(pool.txId ?? "")}</p>
            </div>
            <div className="flex gap-2">
              <a
                href={`https://solscan.io/tx/${String(pool.txId ?? "")}`}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost text-xs"
              >
                Solscan ↗
              </a>
              <button type="button" className="btn-ghost text-xs" onClick={() => props.onRemove(String(pool.txId ?? ""))}>
                Retirer
              </button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
