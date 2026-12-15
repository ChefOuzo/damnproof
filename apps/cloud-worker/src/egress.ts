import { isUnsafeUrl } from "@damnproof/core";

type DnsAnswer = { Answer?: Array<{ type?: number; data?: string }> };

export async function isUnsafeResolvedHost(hostname: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (isUnsafeUrl(`https://${hostname}`)) return true;
  try {
    const [a, aaaa] = await Promise.all([query(hostname, "A", fetchImpl), query(hostname, "AAAA", fetchImpl)]);
    const addresses = [...a, ...aaaa];
    return addresses.length === 0 || addresses.some((address) => isUnsafeUrl(`https://${address.includes(":") ? `[${address}]` : address}`));
  } catch {
    return true;
  }
}

async function query(hostname: string, type: "A" | "AAAA", fetchImpl: typeof fetch): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1_500);
  try {
    const response = await fetchImpl.call(globalThis, `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: controller.signal });
    if (!response.ok) throw new Error("DNS lookup failed");
    const payload = await response.json() as DnsAnswer;
    return (payload.Answer ?? []).map((answer) => answer.data).filter((value): value is string => typeof value === "string");
  } finally {
    clearTimeout(timer);
  }
}
