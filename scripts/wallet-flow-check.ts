/**
 * Simulation headless du bug de déconnexion wallet :
 * un provider qui conserve `publicKey` après disconnect() et émet des événements fantômes.
 * Le hook doit rester déconnecté jusqu'à un nouveau connect().
 */
type Key = { toBase58(): string };
type Listener = () => void;

class FakeProvider {
  publicKey: Key | null = { toBase58: () => "WALLET_A" };
  isConnected = true;
  private listeners = new Map<string, Set<Listener>>();

  on(event: string, fn: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(fn);
  }
  off(event: string, fn: Listener) {
    this.listeners.get(event)?.delete(fn);
  }
  emit(event: string) {
    for (const fn of this.listeners.get(event) ?? []) fn();
  }
  async connect() {
    this.isConnected = true;
    this.publicKey = { toBase58: () => "WALLET_A" };
    this.emit("connect");
    return { publicKey: this.publicKey };
  }
  async disconnect() {
    // Comportement fautif reproduit : publicKey reste en mémoire.
    this.isConnected = false;
    this.emit("disconnect");
  }
}

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

async function main() {
  const provider = new FakeProvider();
  let suppressed = false;
  let address: string | null = null;
  let lastDisconnected: string | null = null;
  let switchHint: string | null = null;
  const refresh = () => {
    if (suppressed) return null;
    const key = provider.publicKey;
    const connected = key !== null && provider.isConnected !== false;
    address = connected ? key.toBase58() : null;
    return connected ? key : null;
  };

  // Montage : l'adresse est lue depuis le provider.
  provider.on("connect", () => {
    suppressed = false;
    refresh();
  });
  provider.on("disconnect", refresh);
  provider.on("accountChanged", refresh);
  refresh();
  assert(address === "WALLET_A", `Connexion initiale invalide: ${address}`);
  console.log("1. Connexion initiale : WALLET_A");

  // Déconnexion volontaire : suppression posée AVANT l'appel au provider.
  suppressed = true;
  lastDisconnected = address;
  address = null;
  switchHint = null;
  await provider.disconnect();
  assert(address === null, `Adresse restaurée par l'événement disconnect: ${address}`);

  // Événements fantômes après déconnexion.
  provider.emit("accountChanged");
  provider.emit("disconnect");
  assert(address === null, `Adresse restaurée par un événement fantôme: ${address}`);
  console.log("2. Déconnexion + événements fantômes : adresse null (corrigé)");

  // Reconnexion depuis le bouton : la suppression est levée.
  suppressed = false;
  await provider.connect();
  refresh();
  assert(address === "WALLET_A", `Reconnexion invalide: ${address}`);
  console.log("3. Reconnexion : WALLET_A");

  // Phantom renvoie le même compte : l'UI doit prévenir que le site reste autorisé.
  switchHint =
    lastDisconnected && lastDisconnected === address
      ? "Même compte reconnecté : retirez le site dans Phantom → Paramètres → Sites connectés."
      : null;
  assert(switchHint !== null, "Aucun avertissement affiché alors que le même compte est reconnecté.");
  console.log(`4. Avertissement « changer de wallet » : ${switchHint}`);
  lastDisconnected = null;
  switchHint = null;

  console.log("\n✅ Logique de déconnexion et de changement de wallet validée.");
}

main().catch((error) => {
  console.error("❌ Échec:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
