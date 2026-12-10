/** A 12d Synergy ID as the API expects it in request bodies. */
export interface EntityIdBody {
  _id: number;
  _server_id: number;
  _server_guid?: string;
  IDString: string;
}

/** Turns an ID string such as "100_1" into the object form some routes require. */
export function toEntityId(idString: string): EntityIdBody {
  const match = /^(\d+)_(\d+)$/.exec(idString.trim());
  if (!match) throw new Error(`"${idString}" is not a valid 12d Synergy ID. IDs look like 100_1.`);
  return { _id: Number(match[1]), _server_id: Number(match[2]), IDString: `${match[1]}_${match[2]}` };
}
