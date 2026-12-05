import React from "react";
import { createRoot } from "react-dom/client";
import { connectWidget } from "./hostBridge";

function App() {
  const [status, setStatus] = React.useState("");
  const app = React.useRef<ReturnType<typeof connectWidget>>();
  React.useEffect(() => {
    app.current = connectWidget("OrderForm", () => undefined, setStatus);
  }, []);
  return <form onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const customerId = String(form.get("customerId") ?? "").trim();
    const productId = String(form.get("productId") ?? "").trim();
    const quantity = Number(form.get("quantity"));
    if (!app.current?.sendMessage) {
      setStatus("The MCP Apps host cannot receive this request.");
      return;
    }
    await app.current.sendMessage({
      role: "user",
      content: [{ type: "text", text: `Please add ${quantity} of product ${productId} to a draft order for customer ${customerId}. Do not submit or send the order.` }],
    });
    setStatus("Request sent to the assistant. No order has been created or submitted by this widget.");
  }}><h2>Request a draft order</h2><label>Customer ID<input name="customerId" required maxLength={128} /></label><label>Product SKU<input name="productId" required maxLength={64} /></label><label>Quantity<input name="quantity" type="number" min="1" max="1000" defaultValue="1" required /></label><button type="submit">Ask assistant to prepare</button><p role="status">{status}</p></form>;
}
createRoot(document.getElementById("root")!).render(<App />);
