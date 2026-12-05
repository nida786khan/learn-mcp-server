# Step 14 SDK limitation

The pinned `@modelcontextprotocol/server` 2.4.0 package does not export MCP Tasks extension APIs. This step therefore exposes ordinary `start_task`, `get_task_status`, and `cancel_task` tools backed by Cloudflare Workflow instances and the existing tenant-scoped Neon report records. It does not claim that protocol Tasks are active.

The fallback `TaskStatus` vocabulary is `working`, `input_required`, `completed`, `failed`, and `cancelled`. A Workflow waiting for manager approval is reported as `input_required`; the other values map to the Workflow instance's persisted status. When a compatible SDK and client support the Tasks extension, the same durable run can be adapted to protocol Task operations without changing the tenant ownership rules.
