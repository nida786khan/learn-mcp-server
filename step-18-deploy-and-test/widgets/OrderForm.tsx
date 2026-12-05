import React from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [status, setStatus] = React.useState("");
  return <form onSubmit={(event) => { event.preventEvent?.(); event.preventDefault(); setStatus("Order prepared. Call create_order through the host."); }}><h2>Create Order</h2><label>Customer ID<input name="customerId" required /></label><label>Product ID<input name="productId" required /></label><label>Quantity<input name="quantity" type="number" min="1" defaultValue="1" /></label><button type="submit">Create order</button><p role="status">{status}</p></form>;
}
createRoot(document.getElementById("root")!).render(<App />);
