import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getContact, searchContacts } from "../../client/contacts.js";
import type { SynergyHttp } from "../../client/http.js";
import { pageLocally, pagingInput } from "../../util/paging.js";
import { toolResult } from "../result.js";
import { shapeContact, shapeContactDetails } from "../shapes.js";

export function registerContactTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_search_contacts",
    {
      title: "Search contacts",
      description:
        "Finds contacts whose name or email contains the text. Contacts are people known to the 12d Synergy server; some of them are users who can sign in.",
      inputSchema: {
        text: z.string().min(1).describe("Text to look for in names and email addresses."),
        users_only: z.boolean().default(false).describe("Only contacts who are 12d Synergy users."),
        ...pagingInput,
      },
      annotations: { readOnlyHint: true },
    },
    ({ text, users_only, page, page_size }) =>
      toolResult(async () => pageLocally(await searchContacts(http, text, users_only), page, page_size, shapeContact)),
  );

  server.registerTool(
    "synergy_get_contact",
    {
      title: "Get contact",
      description: "Returns a contact's details: name, email, companies and the attributes set on the contact.",
      inputSchema: { contact_id: z.string().describe("Contact ID, e.g. 40_1.") },
      annotations: { readOnlyHint: true },
    },
    ({ contact_id }) => toolResult(async () => shapeContactDetails(await getContact(http, contact_id))),
  );
}
