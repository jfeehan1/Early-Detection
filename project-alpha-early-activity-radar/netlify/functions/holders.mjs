const RPC = (apiKey) => `https://mainnet.helius-rpc.com/?api-key=${apiKey}`;

async function rpcCall(apiKey, body) {
  const response = await fetch(RPC(apiKey), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error?.message || `Helius returned ${response.status}`);
  return data.result;
}

export default async (request) => {
  const mint = new URL(request.url).searchParams.get("mint");
  if (!mint || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return Response.json({ error: "A valid Solana mint is required." }, { status: 400 });
  const apiKey = process.env.HELIUS_API_KEY;
  if (!apiKey) return Response.json({ error: "HELIUS_API_KEY is not configured." }, { status: 503 });
  try {
    const [largest, supply] = await Promise.all([
      rpcCall(apiKey, { jsonrpc: "2.0", id: "largest", method: "getTokenLargestAccounts", params: [mint] }),
      rpcCall(apiKey, { jsonrpc: "2.0", id: "supply", method: "getTokenSupply", params: [mint] })
    ]);
    const accounts = largest.value || [];
    const resolved = await rpcCall(apiKey, { jsonrpc: "2.0", id: "owners", method: "getMultipleAccounts", params: [accounts.map((entry) => entry.address), { encoding: "jsonParsed" }] });
    const total = BigInt(supply.value.amount);
    const grouped = new Map();
    accounts.forEach((account, index) => {
      const owner = resolved.value[index]?.data?.parsed?.info?.owner || account.address;
      grouped.set(owner, (grouped.get(owner) || 0n) + BigInt(account.amount));
    });
    const holders = [...grouped.entries()].map(([owner, amount]) => ({ owner, amount, percent: total ? Number(amount * 10000n / total) / 100 : 0 })).sort((a, b) => b.percent - a.percent).slice(0, 10);
    const top1Percent = holders[0]?.percent || 0, top10Percent = holders.reduce((sum, holder) => sum + holder.percent, 0);
    const risk = top10Percent >= 50 || top1Percent >= 20 ? "High" : top10Percent >= 30 || top1Percent >= 10 ? "Medium" : "Lower";
    return Response.json({ holders, top1Percent, top10Percent, risk }, { headers: { "cache-control": "public, max-age=45" } });
  } catch (error) { return Response.json({ error: error.message || "Holder lookup failed." }, { status: 502 }); }
};
