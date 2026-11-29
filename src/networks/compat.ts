import type { NetworkKind } from '@/domain/schema';
import type { WorldPort } from './types';

/** True if `port` accepts a connection of the given network (equal, or listed in compatibleWith). */
export const portAcceptsNetwork = (port: Pick<WorldPort, 'network' | 'compatibleWith'>, network: NetworkKind): boolean =>
  port.network === network || port.compatibleWith.includes(network);

/**
 * Can a route start at / attach to port `a` given the other end `b`
 * (another port, or the network kind of the route being drawn)?
 * Network check only; flow direction and diameter are reported later by checkRoute.
 */
export function canConnect(a: WorldPort, b: WorldPort | NetworkKind): boolean {
  if (typeof b === 'string') return portAcceptsNetwork(a, b);
  return portAcceptsNetwork(a, b.network) || portAcceptsNetwork(b, a.network);
}
