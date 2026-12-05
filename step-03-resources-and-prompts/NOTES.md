# Step 03 implementation notes

Live `/mcp` URL: pending deployment.

This step adds MCP resources and a prompt to the Step 02 notes server:

- Each note is available through `note://{id}`.
- `resources/list` and `resources/templates/list` expose note resources.
- `resources/read` returns the note title and text.
- `summarize_notes` provides an optional tag and instructs the model to use tools or attached resources.
- Resource-list change notifications are sent after note creation and deletion.

The prompt and resources remain portable to clients that support them; the notes tools stay available as a fallback.

## Reflection

What I learned: Resources expose addressable read-only context, prompts provide user-selected templates, and tools remain model-controlled actions.

What was hard and how I got past it: MCP v2 resource and prompt calls require matching `Mcp-Name` headers in protocol tests; resource reads use the requested URI.

What I will learn next on my own: How clients render resources and prompts in their own UI, and how skills replace reusable prompt procedures later in the bootcamp.
