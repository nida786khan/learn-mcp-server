import React from "react";
import { createRoot } from "react-dom/client";
import { connectWidget } from "./hostBridge";

function ReorderForm() {
  const app = React.useRef<ReturnType<typeof connectWidget>>();
  const [status, setStatus] = React.useState("");
  React.useEffect(() => {
    app.current = connectWidget("ReorderForm", () => undefined, setStatus);
  }, []);
  return <main><h2>Prepare a reorder request</h2><form onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sku = String(form.get("sku") ?? "").trim();
    const quantity = Number(form.get("quantity"));
    if (!app.current?.sendMessage) {
      setStatus("The MCP Apps host cannot receive this request.");
      return;
    }
    await app.current.sendMessage({
      role: "user",
      content: [{ type: "text", text: `Please help prepare a draft purchase order for SKU ${sku}, quantity ${quantity}. Ask for a supplier if needed. Do not send the order.` }],
    });
    setStatus("Request sent to the assistant. No purchase order has been created or sent by this widget.");
  }}><label>SKU<input name="sku" required maxLength={64} /></label>
    <label>Quantity<input name="quantity" type="number" min="1" max="10000" required /></label>
    <p>Submitting shares this request with the assistant for review; the widget does not create or send an order.</p>
    <button type="submit">Ask assistant to prepare</button><p role="status">{status}</p></form></main>;
}
createRoot(document.getElementById("root")!).render(<ReorderForm />);
