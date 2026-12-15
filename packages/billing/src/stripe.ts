export type StripeEvent = { id: string; type: string; data: { object: Record<string, unknown> } };

export async function verifyStripeSignature(rawBody: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = 300): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((part) => part.split("=", 2))) as Record<string, string>;
  const timestamp = Number(parts.t);
  if (!Number.isInteger(timestamp) || Math.abs(nowSeconds - timestamp) > toleranceSeconds || !/^[a-f0-9]{64}$/i.test(parts.v1 ?? "")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${rawBody}`)));
  const expected = new Uint8Array((parts.v1.match(/.{2}/g) ?? []).map((byte) => Number.parseInt(byte, 16)));
  if (digest.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < digest.length; index += 1) difference |= digest[index] ^ expected[index];
  return difference === 0;
}

export function parseStripeEvent(rawBody: string): StripeEvent | undefined {
  try {
    const value = JSON.parse(rawBody) as StripeEvent;
    if (!value || typeof value.id !== "string" || typeof value.type !== "string" || !value.data || typeof value.data.object !== "object") return undefined;
    return value;
  } catch { return undefined; }
}

export type StripeCheckoutOptions = { secretKey: string; priceId: string; tenantId: string; successUrl: string; cancelUrl: string; customerId?: string; fetchImpl?: typeof fetch };

export class StripeClient {
  constructor(private readonly fetchImpl: typeof fetch = fetch, private readonly endpoint = "https://api.stripe.com/v1") {}

  async createCheckoutSession(options: StripeCheckoutOptions): Promise<{ id: string; url?: string }> {
    if (!options.secretKey || !options.priceId) throw new Error("CONFIGURATION_REQUIRED: Stripe secret or price ID");
    const form = new URLSearchParams({ mode: "subscription", "line_items[0][price]": options.priceId, "line_items[0][quantity]": "1", success_url: options.successUrl, cancel_url: options.cancelUrl, "metadata[tenant_id]": options.tenantId });
    if (options.customerId) form.set("customer", options.customerId);
    const response = await this.fetchImpl(`${this.endpoint}/checkout/sessions`, { method: "POST", headers: { authorization: `Bearer ${options.secretKey}`, "content-type": "application/x-www-form-urlencoded" }, body: form.toString() });
    if (!response.ok) throw new Error(`Stripe Checkout HTTP ${response.status}`);
    const value = await response.json() as { id?: string; url?: string };
    if (!value.id) throw new Error("Stripe Checkout response missing session ID");
    return { id: value.id, url: value.url };
  }
}
