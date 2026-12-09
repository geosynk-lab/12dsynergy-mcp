import type { SynergyHttp } from "./http.js";
import type { ContactDetailsDto } from "./types.js";

/** Every contact matching the text, in one reply; the server does not page this route. */
export function searchContacts(http: SynergyHttp, term: string, usersOnly: boolean): Promise<ContactDetailsDto[]> {
  return http.get<ContactDetailsDto[]>("/api/v1/Contacts/simpleSearch", { term, users_only: usersOnly });
}

/** A contact with its attributes and companies. */
export function getContact(http: SynergyHttp, contactId: string): Promise<ContactDetailsDto> {
  return http.get<ContactDetailsDto>(`/api/v1/Contacts/${encodeURIComponent(contactId)}`, {
    retrieve_attributes: true,
    retrieve_companies: true,
  });
}
