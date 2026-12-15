/** URL absolue du proxy RPC (web3.js refuse les URL relatives). */
export function rpcEndpoint(): string {
  if (typeof window === "undefined") return "/api/rpc";
  return new URL("/api/rpc", window.location.origin).toString();
}
