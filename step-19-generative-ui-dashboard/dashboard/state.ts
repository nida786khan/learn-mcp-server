/* ============================ Types ============================ */

export type DemoMode = "demo" | "connected" | "offline";
export type User = { id: string; name: string; email: string; role: "admin" | "member"; orgId: string };
export type Org = { id: string; name: string; plan: string; createdAt: string };
export type Order = { id: string; orderNumber: string; customerId: string; customerName: string; status: string; total: number; date: string; items: number };
export type Product = { id: string; sku: string; name: string; category: string; stock: number; price: number; minStock: number; supplierId: string };
export type Customer = { id: string; name: string; email: string; phone: string; city: string; totalSpent: number; orderCount: number; segment: string };
export type Supplier = { id: string; name: string; contact: string; email: string; rating: number; status: string; category: string };
export type Invoice = { id: string; invoiceNumber: string; customerId: string; customerName: string; status: string; total: number; date: string };
export type Event = { id: string; type: string; actor: string; orgId: string; at: string; summary: string };
export type ToolDef = { name: string; description?: string; inputSchema?: any; annotations?: any; _meta?: any };
export type Resource = { name: string; uri: string; description?: string; mimeType?: string };
export type Prompt = { name: string; description?: string; arguments?: any[] };

export const DEMO_ORG: Org = { id: "org-demo-001", name: "Stockroom Demo Co.", plan: "Growth", createdAt: "2026-01-12" };
export const DEMO_USER: User = { id: "user-demo-001", name: "Alex Rivera", email: "alex@stockroom.demo", role: "admin", orgId: "org-demo-001" };
export const now = () => new Date().toISOString();

