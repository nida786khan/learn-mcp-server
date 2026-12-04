import { z } from "zod";

// Deliberately poor example for the tool-design comparison.
export const badNoteTool = {
  name: "manage",
  schema: z.object({
    input: z.unknown(),
  }),
  description: undefined,
};
