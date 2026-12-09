import type { SynergyHttp } from "./http.js";
import { toEntityId, type EntityIdBody } from "./ids.js";

export const MINIMUM_MAJOR_VERSION = 5;

export interface ServerInfo {
  version: string;
  majorVersion: number;
}

export async function getServerInfo(http: SynergyHttp): Promise<ServerInfo> {
  const version = await http.get<string>("/api/server/getVersion");
  return { version, majorVersion: Number.parseInt(String(version).split(".")[0] ?? "", 10) };
}

/** Throws a plain-language error when the server is too old for this MCP server. */
export function assertSupportedVersion(info: ServerInfo): void {
  if (!Number.isFinite(info.majorVersion) || info.majorVersion < MINIMUM_MAJOR_VERSION) {
    throw new Error(
      `12d Synergy server version ${info.version} is not supported. Version ${MINIMUM_MAJOR_VERSION} or later is required.`,
    );
  }
}

interface ServerIdentity {
  id: number;
  guid: string;
}

const identities = new WeakMap<SynergyHttp, Promise<ServerIdentity>>();

function getServerIdentity(http: SynergyHttp): Promise<ServerIdentity> {
  let identity = identities.get(http);
  if (!identity) {
    identity = http.get<ServerIdentity>("/api/server/getServerId");
    identities.set(http, identity);
    identity.catch(() => identities.delete(http));
  }
  return identity;
}

/**
 * An ID in the form the routes that change data require: with the GUID of the server it belongs to.
 * Without the GUID the server answers that the item "has been synchronized from another server".
 * Only this server's GUID is known, so an ID from another server goes without one and is refused, which is right.
 */
export async function toWritableEntityId(http: SynergyHttp, idString: string): Promise<EntityIdBody> {
  const entityId = toEntityId(idString);
  const identity = await getServerIdentity(http);
  return entityId._server_id === identity.id ? { ...entityId, _server_guid: identity.guid } : entityId;
}
