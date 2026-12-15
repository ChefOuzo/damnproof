export type SquareEvent = { event_id: string; type: string; data: { object?: Record<string, unknown> } };

export async function verifySquareSignature(rawBody: string, header: string | null, signatureKey: string, notificationUrl: string): Promise<boolean> {
  if (!header || !signatureKey || !notificationUrl) return false;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(signatureKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${notificationUrl}${rawBody}`)));
    const expected = Uint8Array.from(atob(header), (character) => character.charCodeAt(0));
    if (digest.length !== expected.length) return false;
    let difference = 0;
    for (let index = 0; index < digest.length; index += 1) difference |= digest[index] ^ expected[index];
    return difference === 0;
  } catch {
    return false;
  }
}

export function parseSquareEvent(rawBody: string): SquareEvent | undefined {
  try {
    const value = JSON.parse(rawBody) as SquareEvent;
    if (!value || typeof value.event_id !== "string" || !value.event_id || typeof value.type !== "string" || !value.data || typeof value.data !== "object") return undefined;
    return value;
  } catch {
    return undefined;
  }
}

export type SquareCheckoutOptions = {
  accessToken: string;
  locationId: string;
  planVariationId: string;
  amountCents: number;
  plan: string;
  tenantId: string;
  successUrl: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
};

export class SquareClient {
  constructor(private readonly fetchImpl: typeof fetch = fetch, private readonly endpoint = "https://connect.squareup.com/v2", private readonly squareVersion = "2026-11-18") {}

  async createPaymentLink(options: SquareCheckoutOptions): Promise<{ id: string; url?: string }> {
    if (!options.accessToken || !options.locationId || !options.planVariationId || !Number.isSafeInteger(options.amountCents) || options.amountCents <= 0) throw new Error("CONFIGURATION_REQUIRED: Square checkout settings");
    const body = {
      idempotency_key: globalThis.crypto.randomUUID(),
      order: {
        location_id: options.locationId,
        reference_id: options.tenantId.slice(0, 40),
        metadata: { damnproof_tenant_id: options.tenantId, damnproof_plan: options.plan },
        line_items: [{ name: `DamnProof ${options.plan}`, quantity: "1", base_price_money: { amount: options.amountCents, currency: "USD" } }]
      },
      checkout_options: { subscription_plan_id: options.planVariationId, redirect_url: options.successUrl },
      description: `DamnProof ${options.plan} subscription`
    };
    const fetchImpl = options.fetchImpl ?? this.fetchImpl;
    const response = await fetchImpl.call(globalThis, `${options.endpoint ?? this.endpoint}/online-checkout/payment-links`, { method: "POST", headers: { authorization: `Bearer ${options.accessToken}`, "content-type": "application/json", "square-version": this.squareVersion }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`Square Checkout HTTP ${response.status}`);
    const value = await response.json() as { payment_link?: { id?: string; url?: string } };
    if (!value.payment_link?.id) throw new Error("Square Checkout response missing payment link ID");
    return { id: value.payment_link.id, url: value.payment_link.url };
  }
}
